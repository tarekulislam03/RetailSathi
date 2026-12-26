import { getDb } from "../../../services/database";
import {
  Purchase,
  PurchaseItem,
  PurchaseItemDraft,
  CreatePurchaseInput,
  UpdatePurchaseDetailsInput,
  UpdatePurchaseItemInput,
  PurchaseStatsData,
} from "../types";
import { Product } from "../../inventory/types";
import { getRealTime } from "../../../services/realTimeService";

export async function getAllPurchases(): Promise<Purchase[]> {
  const db = await getDb();
  return await db.select<Purchase[]>(
    "SELECT * FROM purchases ORDER BY id DESC"
  );
}

export async function getPurchaseWithItems(purchaseId: number): Promise<{
  purchase: Purchase | null;
  items: PurchaseItem[];
}> {
  const db = await getDb();
  const purchases = await db.select<Purchase[]>(
    "SELECT * FROM purchases WHERE id = $1",
    [purchaseId]
  );
  if (!purchases || purchases.length === 0) {
    return { purchase: null, items: [] };
  }

  const items = await db.select<PurchaseItem[]>(
    "SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY id ASC",
    [purchaseId]
  );

  return { purchase: purchases[0], items };
}

export async function createPurchase(
  input: CreatePurchaseInput
): Promise<number> {
  if (!input.items || input.items.length === 0) {
    throw new Error("Cannot create purchase without any items");
  }

  const db = await getDb();

  const totalAmount = input.items.reduce(
    (acc, item) => acc + (item.subtotal || item.purchase_price * item.quantity),
    0
  );

  const now = getRealTime();
  const formattedDate = now.toISOString();

  const insertRes = await db.execute(
    `INSERT INTO purchases (supplier_name, invoice_no, purchase_date, gst_no, contact_no, total_amount, item_count, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.supplier_name.trim(),
      input.invoice_no.trim(),
      input.purchase_date.trim(),
      input.gst_no.trim(),
      input.contact_no.trim(),
      totalAmount,
      input.items.length,
      formattedDate,
    ]
  );

  const purchaseId = insertRes.lastInsertId;
  if (!purchaseId) {
    throw new Error("Failed to record purchase entry in database");
  }

  for (const item of input.items) {
    await insertPurchaseItemAndSyncStock(db, purchaseId, item, formattedDate);
  }

  return purchaseId;
}

/**
 * Append one or more products to an existing purchase, sync inventory stock/prices,
 * and recalculate the purchase's total_amount and item_count.
 */
export async function addItemsToPurchase(
  purchaseId: number,
  items: PurchaseItemDraft[]
): Promise<void> {
  if (!items || items.length === 0) {
    throw new Error("Please add at least one product.");
  }

  const db = await getDb();
  const existing = await db.select<Purchase[]>(
    "SELECT id FROM purchases WHERE id = $1 LIMIT 1",
    [purchaseId]
  );
  if (!existing || existing.length === 0) {
    throw new Error("Purchase record not found");
  }

  const formattedDate = getRealTime().toISOString();
  for (const item of items) {
    await insertPurchaseItemAndSyncStock(db, purchaseId, item, formattedDate);
  }

  await recalculatePurchaseTotals(db, purchaseId);
}

async function insertPurchaseItemAndSyncStock(
  db: Awaited<ReturnType<typeof getDb>>,
  purchaseId: number,
  item: PurchaseItemDraft,
  formattedDate: string
): Promise<void> {
  const subtotal = item.subtotal || item.purchase_price * item.quantity;
  const itemBarcode = (item.barcode || "").trim();
  const itemName = item.product_name.trim();
  const itemBatch = (item.batch_no || "").trim();
  const itemHsn = item.hsn_code ? item.hsn_code.trim() : "";
  const itemCategory = (item.category || "").trim() || "General";

  await db.execute(
    `INSERT INTO purchase_items (purchase_id, product_id, product_name, barcode, batch_no, hsn_code, category, purchase_price, mrp, selling_price, gst_rate, quantity, subtotal)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      purchaseId,
      item.product_id || null,
      itemName,
      itemBarcode,
      itemBatch,
      itemHsn,
      itemCategory,
      item.purchase_price,
      item.mrp || 0,
      item.selling_price,
      item.gst_rate || 0,
      item.quantity,
      subtotal,
    ]
  );

  const existingProd = await findMatchingProduct(
    db,
    {
      product_id: item.product_id,
      barcode: itemBarcode,
      product_name: itemName,
      batch_no: itemBatch,
    },
    false
  );

  if (existingProd) {
    await db.execute(
      `UPDATE products 
       SET stock = stock + $1, 
           price = $2, 
           cost_price = $3,
           mrp = $4,
           batch_no = COALESCE(NULLIF($5, ''), batch_no),
           hsn_code = COALESCE(NULLIF($6, ''), hsn_code),
           gst_rate = $7,
           category = COALESCE(NULLIF($8, ''), category)
       WHERE id = $9`,
      [
        item.quantity,
        item.selling_price,
        item.purchase_price,
        item.mrp || 0,
        itemBatch,
        itemHsn,
        item.gst_rate || 0,
        itemCategory,
        existingProd.id,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO products (barcode, name, batch_no, hsn_code, mrp, price, cost_price, stock, gst_rate, category, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        itemBarcode,
        itemName,
        itemBatch,
        itemHsn,
        item.mrp || 0,
        item.selling_price,
        item.purchase_price,
        item.quantity,
        item.gst_rate || 0,
        itemCategory,
        formattedDate,
      ]
    );
  }
}

async function findMatchingProduct(
  db: Awaited<ReturnType<typeof getDb>>,
  item: {
    product_id?: number | null;
    barcode?: string | null;
    product_name: string;
    batch_no?: string | null;
  },
  allowIdFallback = true
): Promise<Product | null> {
  const itemBarcode = (item.barcode || "").trim();
  const itemName = item.product_name.trim();
  const itemBatch = (item.batch_no || "").trim();

  if (itemBatch) {
    if (itemBarcode) {
      const prods = await db.select<Product[]>(
        "SELECT * FROM products WHERE barcode = $1 AND batch_no = $2 LIMIT 1",
        [itemBarcode, itemBatch]
      );
      if (prods && prods.length > 0) return prods[0];
    }
    if (itemName) {
      const prods = await db.select<Product[]>(
        "SELECT * FROM products WHERE LOWER(name) = LOWER($1) AND batch_no = $2 LIMIT 1",
        [itemName, itemBatch]
      );
      if (prods && prods.length > 0) return prods[0];
    }
  } else {
    if (itemBarcode) {
      const prods = await db.select<Product[]>(
        "SELECT * FROM products WHERE barcode = $1 AND (batch_no IS NULL OR batch_no = '') LIMIT 1",
        [itemBarcode]
      );
      if (prods && prods.length > 0) return prods[0];
    }
    if (itemName) {
      const prods = await db.select<Product[]>(
        "SELECT * FROM products WHERE LOWER(name) = LOWER($1) AND (batch_no IS NULL OR batch_no = '') LIMIT 1",
        [itemName]
      );
      if (prods && prods.length > 0) return prods[0];
    }
  }

  if (allowIdFallback && item.product_id) {
    const prods = await db.select<Product[]>(
      "SELECT * FROM products WHERE id = $1 LIMIT 1",
      [item.product_id]
    );
    if (prods && prods.length > 0) return prods[0];
  }

  return null;
}

async function recalculatePurchaseTotals(
  db: Awaited<ReturnType<typeof getDb>>,
  purchaseId: number
): Promise<void> {
  const rows = await db.select<{ total_amount: number; item_count: number }[]>(
    `SELECT COALESCE(SUM(subtotal), 0) as total_amount, COUNT(*) as item_count
     FROM purchase_items
     WHERE purchase_id = $1`,
    [purchaseId]
  );
  const totalAmount = rows?.[0]?.total_amount ?? 0;
  const itemCount = rows?.[0]?.item_count ?? 0;

  await db.execute(
    `UPDATE purchases
     SET total_amount = $1,
         item_count = $2
     WHERE id = $3`,
    [totalAmount, itemCount, purchaseId]
  );
}

/**
 * Update a single purchase item, adjust inventory stock/metadata, and recalculate purchase totals.
 */
export async function updatePurchaseItem(
  itemId: number,
  input: UpdatePurchaseItemInput
): Promise<void> {
  const productName = input.product_name.trim();
  if (!productName) {
    throw new Error("Product name is required");
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error("Quantity must be greater than 0");
  }
  if (!Number.isFinite(input.purchase_price) || input.purchase_price < 0) {
    throw new Error("Cost price cannot be negative");
  }
  if (!Number.isFinite(input.selling_price) || input.selling_price < 0) {
    throw new Error("Selling price cannot be negative");
  }

  const db = await getDb();
  const existingRows = await db.select<PurchaseItem[]>(
    "SELECT * FROM purchase_items WHERE id = $1 LIMIT 1",
    [itemId]
  );
  if (!existingRows || existingRows.length === 0) {
    throw new Error("Purchase item not found");
  }

  const existingItem = existingRows[0];
  const barcode = input.barcode.trim();
  const batchNo = input.batch_no.trim();
  const hsnCode = input.hsn_code.trim();
  const category = input.category.trim() || "General";
  const mrp = Number.isFinite(input.mrp) ? Math.max(0, input.mrp) : 0;
  const gstRate = Number.isFinite(input.gst_rate) ? Math.max(0, input.gst_rate) : 0;
  const subtotal = input.purchase_price * input.quantity;

  const oldProduct = await findMatchingProduct(db, existingItem);
  const newProduct = await findMatchingProduct(db, {
    barcode,
    product_name: productName,
    batch_no: batchNo,
  });

  if (oldProduct && newProduct && oldProduct.id === newProduct.id) {
    const qtyDiff = input.quantity - existingItem.quantity;
    await db.execute(
      `UPDATE products
       SET stock = MAX(0, stock + $1),
           name = $2,
           barcode = $3,
           batch_no = $4,
           hsn_code = COALESCE(NULLIF($5, ''), hsn_code),
           category = $6,
           cost_price = $7,
           mrp = $8,
           price = $9,
           gst_rate = $10
       WHERE id = $11`,
      [
        qtyDiff,
        productName,
        barcode,
        batchNo,
        hsnCode,
        category,
        input.purchase_price,
        mrp,
        input.selling_price,
        gstRate,
        oldProduct.id,
      ]
    );
  } else {
    if (oldProduct) {
      await db.execute(
        "UPDATE products SET stock = MAX(0, stock - $1) WHERE id = $2",
        [existingItem.quantity, oldProduct.id]
      );
    }
    if (newProduct) {
      await db.execute(
        `UPDATE products
         SET stock = stock + $1,
             price = $2,
             cost_price = $3,
             mrp = $4,
             batch_no = COALESCE(NULLIF($5, ''), batch_no),
             hsn_code = COALESCE(NULLIF($6, ''), hsn_code),
             gst_rate = $7,
             category = COALESCE(NULLIF($8, ''), category)
         WHERE id = $9`,
        [
          input.quantity,
          input.selling_price,
          input.purchase_price,
          mrp,
          batchNo,
          hsnCode,
          gstRate,
          category,
          newProduct.id,
        ]
      );
    } else {
      await db.execute(
        `INSERT INTO products (barcode, name, batch_no, hsn_code, mrp, price, cost_price, stock, gst_rate, category, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          barcode,
          productName,
          batchNo,
          hsnCode,
          mrp,
          input.selling_price,
          input.purchase_price,
          input.quantity,
          gstRate,
          category,
          getRealTime().toISOString(),
        ]
      );
    }
  }

  await db.execute(
    `UPDATE purchase_items
     SET product_name = $1,
         barcode = $2,
         batch_no = $3,
         hsn_code = $4,
         category = $5,
         purchase_price = $6,
         mrp = $7,
         selling_price = $8,
         gst_rate = $9,
         quantity = $10,
         subtotal = $11
     WHERE id = $12`,
    [
      productName,
      barcode,
      batchNo,
      hsnCode,
      category,
      input.purchase_price,
      mrp,
      input.selling_price,
      gstRate,
      input.quantity,
      subtotal,
      itemId,
    ]
  );

  await recalculatePurchaseTotals(db, existingItem.purchase_id);
}

/**
 * Delete a single purchase item, revert its inventory stock, and recalculate purchase totals.
 */
export async function deletePurchaseItem(itemId: number): Promise<void> {
  const db = await getDb();
  const existingRows = await db.select<PurchaseItem[]>(
    "SELECT * FROM purchase_items WHERE id = $1 LIMIT 1",
    [itemId]
  );
  if (!existingRows || existingRows.length === 0) {
    throw new Error("Purchase item not found");
  }

  const existingItem = existingRows[0];
  const matchedProduct = await findMatchingProduct(db, existingItem);
  if (matchedProduct) {
    await db.execute(
      "UPDATE products SET stock = MAX(0, stock - $1) WHERE id = $2",
      [existingItem.quantity, matchedProduct.id]
    );
  }

  await db.execute("DELETE FROM purchase_items WHERE id = $1", [itemId]);
  await recalculatePurchaseTotals(db, existingItem.purchase_id);
}

/**
 * Delete an entire purchase entry, revert inventory stock for all its items, and remove its purchase_items.
 */
export async function deletePurchase(purchaseId: number): Promise<void> {
  const db = await getDb();
  const purchases = await db.select<Purchase[]>(
    "SELECT * FROM purchases WHERE id = $1 LIMIT 1",
    [purchaseId]
  );
  if (!purchases || purchases.length === 0) {
    throw new Error("Purchase record not found");
  }

  const items = await db.select<PurchaseItem[]>(
    "SELECT * FROM purchase_items WHERE purchase_id = $1",
    [purchaseId]
  );

  for (const item of items) {
    const matchedProduct = await findMatchingProduct(db, item);
    if (matchedProduct) {
      await db.execute(
        "UPDATE products SET stock = MAX(0, stock - $1) WHERE id = $2",
        [item.quantity, matchedProduct.id]
      );
    }
  }

  await db.execute("DELETE FROM purchase_items WHERE purchase_id = $1", [
    purchaseId,
  ]);
  await db.execute("DELETE FROM purchases WHERE id = $1", [purchaseId]);
}

/**
 * Update only supplier and invoice header details for an existing purchase record.
 */
export async function updatePurchaseDetails(
  purchaseId: number,
  input: UpdatePurchaseDetailsInput
): Promise<void> {
  const supplierName = input.supplier_name.trim();
  const invoiceNo = input.invoice_no.trim();
  const purchaseDate = input.purchase_date.trim();

  if (!supplierName) {
    throw new Error("Supplier name is required");
  }
  if (!invoiceNo) {
    throw new Error("Invoice number is required");
  }
  if (!purchaseDate) {
    throw new Error("Invoice date is required");
  }

  const db = await getDb();
  await db.execute(
    `UPDATE purchases
     SET supplier_name = $1,
         invoice_no = $2,
         purchase_date = $3,
         gst_no = $4,
         contact_no = $5
     WHERE id = $6`,
    [
      supplierName,
      invoiceNo,
      purchaseDate,
      input.gst_no.trim(),
      input.contact_no.trim(),
      purchaseId,
    ]
  );
}

export async function getPurchaseStats(): Promise<PurchaseStatsData> {
  const db = await getDb();
  const purchases = await db.select<Purchase[]>("SELECT * FROM purchases");

  const now = new Date();
  const todayStr = now.toISOString().split("T")[0]; // YYYY-MM-DD
  const currentMonthStr = `${now.getFullYear()}-${String(
    now.getMonth() + 1
  ).padStart(2, "0")}`;

  let totalSpend = 0;
  let todaySpend = 0;
  let monthlySpend = 0;

  for (const p of purchases) {
    totalSpend += p.total_amount || 0;
    if (p.purchase_date && p.purchase_date.startsWith(todayStr)) {
      todaySpend += p.total_amount || 0;
    }
    if (p.purchase_date && p.purchase_date.startsWith(currentMonthStr)) {
      monthlySpend += p.total_amount || 0;
    }
  }

  return {
    totalPurchasesCount: purchases.length,
    totalSpend,
    todaySpend,
    monthlySpend,
  };
}
