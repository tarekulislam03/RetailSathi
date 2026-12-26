import Database, { QueryResult } from "@tauri-apps/plugin-sql";
import { triggerSync } from "./syncProcessor";
import { parseSaleDate } from "../utils/dateUtils";
import {
  formatSerialInvoiceNo,
  getFinancialYearCode,
  parseSerialInvoiceNo,
} from "../utils/invoiceUtils";

let dbInstance: Database | null = null;
let dbInitPromise: Promise<Database> | null = null;
let rawExecuteFn: ((query: string, bindValues?: unknown[]) => Promise<QueryResult>) | null = null;

const SYNC_TABLES = new Set([
  "stores",
  "settings",
  "users",
  "products",
  "sales",
  "sale_items",
  "purchases",
  "purchase_items",
  "suppliers",
  "customers",
  "marketing",
]);

function formatSqlValue(val: unknown): string {
  if (val === null || val === undefined) {
    return "NULL";
  }
  if (typeof val === "number") {
    if (isNaN(val) || !isFinite(val)) return "NULL";
    return val.toString();
  }
  if (typeof val === "boolean") {
    return val ? "TRUE" : "FALSE";
  }
  if (val instanceof Date) {
    return `'${val.toISOString()}'`;
  }
  if (typeof val === "string") {
    return `'${val.replace(/'/g, "''")}'`;
  }
  return `'${JSON.stringify(val).replace(/'/g, "''")}'`;
}

function substituteParams(sql: string, bindValues?: unknown[]): string {
  if (!bindValues || bindValues.length === 0) {
    return sql;
  }
  // Substitute $1, $2, etc.
  if (/\$\d+/.test(sql)) {
    return sql.replace(/\$(\d+)/g, (match, indexStr) => {
      const index = parseInt(indexStr, 10) - 1;
      if (index >= 0 && index < bindValues.length) {
        return formatSqlValue(bindValues[index]);
      }
      return match;
    });
  }
  // Substitute ? placeholders if present
  let paramIdx = 0;
  return sql.replace(/\?/g, () => {
    if (paramIdx < bindValues.length) {
      return formatSqlValue(bindValues[paramIdx++]);
    }
    return "?";
  });
}

function getSyncTable(sql: string): string | null {
  const trimmed = sql.trim();
  const insertMatch = trimmed.match(/^INSERT\s+INTO\s+([a-zA-Z0-9_]+)/i);
  if (insertMatch && SYNC_TABLES.has(insertMatch[1].toLowerCase())) {
    return insertMatch[1].toLowerCase();
  }
  const updateMatch = trimmed.match(/^UPDATE\s+([a-zA-Z0-9_]+)/i);
  if (updateMatch && SYNC_TABLES.has(updateMatch[1].toLowerCase())) {
    return updateMatch[1].toLowerCase();
  }
  const deleteMatch = trimmed.match(/^DELETE\s+FROM\s+([a-zA-Z0-9_]+)/i);
  if (deleteMatch && SYNC_TABLES.has(deleteMatch[1].toLowerCase())) {
    return deleteMatch[1].toLowerCase();
  }
  return null;
}

function prepareSyncQuery(
  sql: string,
  bindValues: unknown[] | undefined,
  lastInsertId?: number
): string {
  let formatted = substituteParams(sql, bindValues);

  // Replace scalar MAX(0, ... with GREATEST(0, ... for Postgres compatibility
  formatted = formatted.replace(/\bMAX\s*\(\s*0\s*,/gi, "GREATEST(0,");

  const trimmed = formatted.trim().replace(/;+$/, "");

  // Check if it is an INSERT statement
  const insertMatch = trimmed.match(
    /^INSERT\s+INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]+)\)$/i
  );

  if (insertMatch) {
    const tableName = insertMatch[1].toLowerCase();
    const cols = insertMatch[2];
    let vals = insertMatch[3];

    // For sale_items: DO NOT force SQLite autoincrement ID on Supabase.
    // Resolve sale_id dynamically by invoice_no in Supabase so items always connect to the right sale!
    if (tableName === "sale_items") {
      const invMatch = `VALUES (${vals})`.match(
        /VALUES\s*\(\s*(\d+)\s*,\s*('(?:INV-[^']+|[^']+)')/i
      );
      if (invMatch) {
        const localSaleId = invMatch[1];
        const invoiceNoVal = invMatch[2];
        const escapedInv = invoiceNoVal.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
        vals = vals.replace(
          new RegExp(`^\\s*${localSaleId}\\s*,\\s*${escapedInv}`),
          `COALESCE((SELECT id FROM sales WHERE invoice_no = ${invoiceNoVal}), ${localSaleId}), ${invoiceNoVal}`
        );
      }
      return `INSERT INTO sale_items (${cols}) VALUES (${vals});`;
    }

    if (lastInsertId && lastInsertId > 0) {
      const colNames = cols.split(",").map((c) => c.trim().toLowerCase());
      if (!colNames.includes("id")) {
        return `INSERT INTO ${tableName} (id, ${cols}) VALUES (${lastInsertId}, ${vals});`;
      }
    }
  }

  return trimmed.endsWith(";") ? trimmed : trimmed + ";";
}

export async function rawExecute(
  query: string,
  bindValues?: unknown[]
): Promise<QueryResult> {
  if (!rawExecuteFn) {
    const db = await getDb();
    return db.execute(query, bindValues);
  }
  return rawExecuteFn(query, bindValues);
}

function setupSyncInterceptor(db: Database) {
  const originalExecute = db.execute.bind(db);
  rawExecuteFn = originalExecute;

  db.execute = async (
    query: string,
    bindValues?: unknown[]
  ): Promise<QueryResult> => {
    // 1. Run query locally in SQLite first
    const result = await originalExecute(query, bindValues);

    // 2. Check if this query affects a syncable business table
    const table = getSyncTable(query);
    if (table) {
      const isUpdate = /^\s*UPDATE\s+/i.test(query);
      if (isUpdate && result.rowsAffected === 0) {
        return result;
      }
      try {
        const syncQuery = prepareSyncQuery(
          query,
          bindValues,
          result.lastInsertId
        );
        // Save query into sync_jobs
        await originalExecute(
          "INSERT INTO sync_jobs (query) VALUES ($1)",
          [syncQuery]
        );
        // Trigger background sync to send query to cloud DB
        triggerSync();
      } catch (syncErr) {
        console.error("[SyncQueue] Failed to enqueue sync job:", syncErr);
      }
    }

    return result;
  };
}

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      const rawDb = await Database.load("sqlite:retail_sathi.db");
      await initTables(rawDb);
      setupSyncInterceptor(rawDb);
      dbInstance = rawDb;
      await migrateLegacySalesInvoices(rawDb);
      // Trigger initial background sync for any pending offline jobs
      triggerSync(500);
      return rawDb;
    })().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

/**
 * Converts any legacy sales invoice_no values (e.g. INV-YYYYMMDD-...) into
 * financial-year-scoped serial numbers (INV-AB-YYZZ-000-000-001) in chronological order.
 * Runs via the sync-intercepted db so Supabase cloud records are updated as well.
 */
export async function migrateLegacySalesInvoices(db: Database): Promise<void> {
  try {
    const allSales = await db.select<
      {
        id: number;
        invoice_no: string;
        created_at?: string;
        total_amount?: number;
        grand_total?: number;
        payment_mode?: string;
      }[]
    >("SELECT id, invoice_no, created_at, total_amount, grand_total, payment_mode FROM sales ORDER BY id ASC");

    if (allSales.length === 0) return;

    const legacySales = allSales.filter((s) => !parseSerialInvoiceNo(s.invoice_no));
    if (legacySales.length === 0) return;

    const makeSig = (s: {
      created_at?: string;
      total_amount?: number;
      grand_total?: number;
      payment_mode?: string;
    }) =>
      `${s.created_at || ""}|${Number(s.total_amount) || 0}|${Number(s.grand_total) || 0}|${s.payment_mode || ""}`;

    const maxSerialByFy = new Map<string, number>();
    const serialSignatures = new Set<string>();
    for (const s of allSales) {
      const parsed = parseSerialInvoiceNo(s.invoice_no);
      if (parsed) {
        const prev = maxSerialByFy.get(parsed.fyCode) || 0;
        if (parsed.serial > prev) {
          maxSerialByFy.set(parsed.fyCode, parsed.serial);
        }
        serialSignatures.add(makeSig(s));
      }
    }

    const withDates = legacySales.map((s) => {
      const d = parseSaleDate(s.created_at, s.invoice_no) || new Date();
      return { ...s, timeMs: d.getTime(), date: d };
    });

    withDates.sort((a, b) => a.timeMs - b.timeMs || a.id - b.id);

    const execLocal = rawExecuteFn ?? db.execute.bind(db);
    let converted = 0;
    let deduped = 0;

    for (const s of withDates) {
      const sig = makeSig(s);
      if (serialSignatures.has(sig)) {
        // Local duplicate of an already-migrated serial sale; remove locally without syncing DELETE to cloud
        await execLocal(
          "DELETE FROM sale_items WHERE sale_id = $1 OR invoice_no = $2",
          [s.id, s.invoice_no]
        );
        await execLocal("DELETE FROM sales WHERE id = $1", [s.id]);
        deduped++;
        continue;
      }

      const fyCode = getFinancialYearCode(s.date);
      const nextSerial = (maxSerialByFy.get(fyCode) || 0) + 1;
      maxSerialByFy.set(fyCode, nextSerial);
      const newInv = formatSerialInvoiceNo(fyCode, nextSerial);

      await db.execute(
        "UPDATE sales SET invoice_no = $1 WHERE invoice_no = $2",
        [newInv, s.invoice_no]
      );
      await db.execute(
        "UPDATE sale_items SET invoice_no = $1 WHERE invoice_no = $2",
        [newInv, s.invoice_no]
      );
      serialSignatures.add(sig);
      converted++;
    }
    if (converted > 0 || deduped > 0) {
      console.log(
        `[Migration] Converted ${converted} legacy sales invoice(s) and removed ${deduped} local duplicate(s).`
      );
    }

    await repairSerialInvoicesChronologically(db);
  } catch (migErr) {
    console.warn("Could not migrate legacy sales invoice numbers:", migErr);
  }
}

/**
 * Ensures all serial invoices (INV-AB-YYZZ-000-000-001) within each financial year
 * are strictly sequential (1..N) in chronological order without gaps or out-of-order jumps
 * (e.g., if an older bill was migrated after newer bills already had serials).
 */
export async function repairSerialInvoicesChronologically(db: Database): Promise<void> {
  const rows = await db.select<
    { id: number; invoice_no: string; created_at?: string }[]
  >("SELECT id, invoice_no, created_at FROM sales ORDER BY id ASC");

  const byFy = new Map<
    string,
    { id: number; invoice_no: string; timeMs: number; serial: number }[]
  >();

  for (const r of rows) {
    const parsed = parseSerialInvoiceNo(r.invoice_no);
    if (!parsed) continue;
    const d = parseSaleDate(r.created_at, r.invoice_no);
    const timeMs = d ? d.getTime() : 0;
    if (!byFy.has(parsed.fyCode)) {
      byFy.set(parsed.fyCode, []);
    }
    byFy.get(parsed.fyCode)!.push({
      id: r.id,
      invoice_no: r.invoice_no,
      timeMs,
      serial: parsed.serial,
    });
  }

  for (const [fyCode, list] of byFy.entries()) {
    list.sort((a, b) => a.timeMs - b.timeMs || a.id - b.id);

    const changes: { id: number; oldInv: string; tmpInv: string; targetInv: string }[] = [];
    for (let i = 0; i < list.length; i++) {
      const targetInv = formatSerialInvoiceNo(fyCode, i + 1);
      if (list[i].invoice_no !== targetInv) {
        changes.push({
          id: list[i].id,
          oldInv: list[i].invoice_no,
          tmpInv: `__TMP_INV_${fyCode}_${list[i].id}__`,
          targetInv,
        });
      }
    }

    if (changes.length === 0) continue;

    console.log(
      `[Migration] Re-sequencing ${changes.length} out-of-order/gapped invoice(s) in FY ${fyCode}...`
    );

    // Pass 1: move changed invoices to temporary placeholders to avoid UNIQUE(invoice_no) collisions
    for (const ch of changes) {
      await db.execute("UPDATE sales SET invoice_no = $1 WHERE invoice_no = $2", [
        ch.tmpInv,
        ch.oldInv,
      ]);
      await db.execute("UPDATE sale_items SET invoice_no = $1 WHERE invoice_no = $2", [
        ch.tmpInv,
        ch.oldInv,
      ]);
    }

    // Pass 2: assign final chronological serial numbers
    for (const ch of changes) {
      await db.execute("UPDATE sales SET invoice_no = $1 WHERE invoice_no = $2", [
        ch.targetInv,
        ch.tmpInv,
      ]);
      await db.execute("UPDATE sale_items SET invoice_no = $1 WHERE invoice_no = $2", [
        ch.targetInv,
        ch.tmpInv,
      ]);
    }
  }
}

async function initTables(db: Database) {
  // Sync jobs table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS sync_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Stores table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS stores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT UNIQUE,
      address TEXT,
      phone TEXT,
      email TEXT,
      setup_cost REAL DEFAULT 0,
      amc REAL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Settings table (per-store key/value; synced to cloud, source of truth for receipts)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS settings (
      store_id INTEGER NOT NULL,
      key TEXT NOT NULL,
      value TEXT,
      updated_ms INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (store_id, key)
    );
  `);

  // Device-specific settings table (LOCAL to this device only, never synced to Supabase)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Users table (offline auth credentials & role management)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'cashier',
      phone TEXT,
      store_id INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE SET NULL
    );
  `);

  // Products table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barcode TEXT,
      name TEXT NOT NULL,
      batch_no TEXT,
      mrp REAL DEFAULT 0,
      price REAL NOT NULL,
      stock INTEGER NOT NULL,
      hsn_code TEXT,
      reorder_threshold INTEGER DEFAULT 0,
      gst_rate REAL DEFAULT 0,
      category TEXT DEFAULT 'General',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Sales table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT UNIQUE NOT NULL,
      customer_name TEXT,
      customer_phone TEXT,
      total_amount REAL NOT NULL,
      discount REAL DEFAULT 0,
      tax_amount REAL DEFAULT 0,
      grand_total REAL NOT NULL,
      payment_mode TEXT NOT NULL,
      marketing_person_id INTEGER,
      customer_id INTEGER,
      loyalty_points REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (marketing_person_id) REFERENCES marketing(id) ON DELETE SET NULL
    );
  `);

  // Sale items table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      barcode TEXT,
      batch_no TEXT,
      price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      total_price REAL NOT NULL,
      mrp REAL DEFAULT 0,
      invoice_no TEXT,
      FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
    );
  `);

  // Purchases table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_name TEXT NOT NULL,
      invoice_no TEXT NOT NULL,
      purchase_date TEXT NOT NULL,
      gst_no TEXT,
      contact_no TEXT,
      total_amount REAL NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Purchase items table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      barcode TEXT,
      batch_no TEXT,
      hsn_code TEXT,
      category TEXT DEFAULT 'General',
      purchase_price REAL NOT NULL,
      mrp REAL DEFAULT 0,
      selling_price REAL NOT NULL,
      gst_rate REAL DEFAULT 0,
      quantity INTEGER NOT NULL,
      subtotal REAL NOT NULL,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE
    );
  `);

  // AI Bill Imports table (pending review before importing to purchases & inventory)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS ai_bill_imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_name TEXT NOT NULL,
      invoice_no TEXT NOT NULL,
      purchase_date TEXT NOT NULL,
      gst_no TEXT,
      contact_no TEXT,
      total_amount REAL NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      source_note TEXT,
      purchase_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      verified_at DATETIME
    );
  `);

  // Suppliers table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      company_name TEXT,
      gst_no TEXT,
      contact_no TEXT,
      email TEXT,
      address TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Customers table
  await db.execute(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      address TEXT,
      purchase_item_id INTEGER,
      loyalty_points REAL DEFAULT 0,
      lucky_draw_used INTEGER DEFAULT 0,
      dues REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (purchase_item_id) REFERENCES products(id) ON DELETE SET NULL
    );
  `);

  // Marketing table (store marketing & delivery personnel)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS marketing (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      area TEXT,
      sales REAL DEFAULT 0,
      commission REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Schema migrations for existing tables
  const alterQueries = [
    "ALTER TABLE products ADD COLUMN barcode TEXT",
    "ALTER TABLE products ADD COLUMN batch_no TEXT",
    "ALTER TABLE products ADD COLUMN mrp REAL DEFAULT 0",
    "ALTER TABLE products ADD COLUMN hsn_code TEXT",
    "ALTER TABLE products ADD COLUMN reorder_threshold INTEGER DEFAULT 0",
    "ALTER TABLE products ADD COLUMN gst_rate REAL DEFAULT 0",
    "ALTER TABLE products ADD COLUMN cost_price REAL DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN marketing_person_id INTEGER",
    "ALTER TABLE sales ADD COLUMN loyalty_points REAL DEFAULT 0",
    "ALTER TABLE sales ADD COLUMN customer_id INTEGER",
    "ALTER TABLE sale_items ADD COLUMN mrp REAL DEFAULT 0",
    "ALTER TABLE sale_items ADD COLUMN invoice_no TEXT",
    "ALTER TABLE sale_items ADD COLUMN batch_no TEXT",
    "ALTER TABLE purchase_items ADD COLUMN batch_no TEXT",
    "ALTER TABLE purchase_items ADD COLUMN mrp REAL DEFAULT 0",
    "ALTER TABLE purchase_items ADD COLUMN gst_rate REAL DEFAULT 0",
    "ALTER TABLE purchase_items ADD COLUMN hsn_code TEXT",
    "ALTER TABLE customers ADD COLUMN purchase_item_id INTEGER",
    "ALTER TABLE customers ADD COLUMN loyalty_points REAL DEFAULT 0",
    "ALTER TABLE customers ADD COLUMN lucky_draw_used INTEGER DEFAULT 0",
    "ALTER TABLE customers ADD COLUMN dues REAL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN store_id INTEGER",
    "ALTER TABLE stores ADD COLUMN setup_cost REAL DEFAULT 0",
    "ALTER TABLE stores ADD COLUMN amc REAL DEFAULT 0",
    "ALTER TABLE stores ADD COLUMN upi_id TEXT",
    "ALTER TABLE stores ADD COLUMN upi_name TEXT",
    "ALTER TABLE stores ADD COLUMN gstin TEXT",
    "ALTER TABLE stores ADD COLUMN receipt_footer TEXT",
    "ALTER TABLE stores ADD COLUMN paper_width INTEGER DEFAULT 80",
    "ALTER TABLE stores ADD COLUMN default_printer TEXT",
    "ALTER TABLE stores ADD COLUMN show_barcode INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN show_upi_qr INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN tagline TEXT",
    "ALTER TABLE stores ADD COLUMN promo_text TEXT",
    "ALTER TABLE stores ADD COLUMN fssai TEXT",
    "ALTER TABLE stores ADD COLUMN logo_url TEXT",
    "ALTER TABLE stores ADD COLUMN return_policy TEXT",
    "ALTER TABLE stores ADD COLUMN show_header INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN show_customer INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN show_savings INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN show_tax INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN show_return_policy INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN mandatory_bill_note INTEGER DEFAULT 1",
    "ALTER TABLE stores ADD COLUMN barcode_printer TEXT",
    "ALTER TABLE stores ADD COLUMN label_width_mm REAL DEFAULT 50",
    "ALTER TABLE stores ADD COLUMN label_height_mm REAL DEFAULT 30",
    "ALTER TABLE stores ADD COLUMN label_gap_mm REAL DEFAULT 3",
  ];

  for (const query of alterQueries) {
    try {
      await db.execute(query);
    } catch {
      // Column exists, ignore
    }
  }

  // Auto-backfill invoice_no for any legacy sale_items rows
  try {
    await db.execute(`
      UPDATE sale_items 
      SET invoice_no = (SELECT invoice_no FROM sales WHERE sales.id = sale_items.sale_id) 
      WHERE invoice_no IS NULL OR invoice_no = ''
    `);
  } catch {
    // Column or matching sales might not be available yet
  }

  // Ensure all existing customer names are uppercase
  try {
    await db.execute("UPDATE customers SET name = UPPER(name) WHERE name IS NOT NULL");
  } catch {
    // ignore
  }

  // Drop extra tables created previously
  const dropExtraTables = [
    "DROP TABLE IF EXISTS sessions",
    "DROP TABLE IF EXISTS sync_queue",
    "DROP TABLE IF EXISTS sync_cursor",
    "DROP TABLE IF EXISTS id_map",
  ];

  for (const dropQuery of dropExtraTables) {
    try {
      await db.execute(dropQuery);
    } catch {
      // ignore
    }
  }

  // Migrate legacy sale_items table if it still has the restrictive FOREIGN KEY (product_id) REFERENCES products(id)
  try {
    const tableInfo = await db.select<{ sql: string }[]>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sale_items'"
    );
    if (
      tableInfo.length > 0 &&
      tableInfo[0]?.sql &&
      tableInfo[0].sql.includes("REFERENCES products")
    ) {
      await db.execute("PRAGMA foreign_keys = OFF");
      await db.execute(`
        CREATE TABLE IF NOT EXISTS sale_items_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sale_id INTEGER NOT NULL,
          product_id INTEGER,
          product_name TEXT NOT NULL,
          barcode TEXT,
          price REAL NOT NULL,
          quantity INTEGER NOT NULL,
          total_price REAL NOT NULL,
          FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
        );
      `);
      await db.execute(
        "INSERT INTO sale_items_new (id, sale_id, product_id, product_name, barcode, price, quantity, total_price) SELECT id, sale_id, product_id, product_name, barcode, price, quantity, total_price FROM sale_items"
      );
      await db.execute("DROP TABLE sale_items");
      await db.execute("ALTER TABLE sale_items_new RENAME TO sale_items");
      await db.execute("PRAGMA foreign_keys = ON");
    }
  } catch (migErr) {
    console.warn("Could not migrate legacy sale_items foreign key constraint:", migErr);
  }

  // Deduplicate legacy duplicate sale_items if any exist from earlier sync anomalies
  try {
    await db.execute(`
      DELETE FROM sale_items
      WHERE id NOT IN (
        SELECT min(id)
        FROM sale_items
        WHERE id IS NOT NULL
        GROUP BY invoice_no, product_id, quantity, price
      )
    `);
  } catch (cleanErr) {
    console.warn("Could not clean up duplicate sale_items:", cleanErr);
  }
}
