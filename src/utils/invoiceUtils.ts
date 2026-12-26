/**
 * Serial Invoice Number Utilities (Indian Financial Year: April 1 - March 31)
 * Format: INV-AB-YYZZ-000-000-001 (e.g., INV-AB-2627-000-000-001)
 */

export const SERIAL_INVOICE_REGEX = /^INV-AB-(\d{4})-(\d{3})-(\d{3})-(\d{3})$/i;

/**
 * Computes the 4-digit Indian Financial Year code (e.g. "2627" for Apr 1 2026 - Mar 31 2027)
 * in Asia/Kolkata timezone.
 */
export function getFinancialYearCode(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);

  const fyStartYear = month >= 4 ? year : year - 1;
  const fyEndYear = fyStartYear + 1;

  return `${String(fyStartYear).slice(-2)}${String(fyEndYear).slice(-2)}`;
}

/**
 * Formats a financial year code and 1-based serial number into INV-AB-YYZZ-000-000-001.
 */
export function formatSerialInvoiceNo(fyCode: string, serial: number): string {
  const safeSerial = Math.max(1, Math.floor(serial));
  const padded = String(safeSerial).padStart(9, "0");
  const g1 = padded.slice(0, 3);
  const g2 = padded.slice(3, 6);
  const g3 = padded.slice(6, 9);
  return `INV-AB-${fyCode}-${g1}-${g2}-${g3}`;
}

/**
 * Parses an INV-AB-YYZZ-000-000-001 string into its financial year code and numeric serial.
 */
export function parseSerialInvoiceNo(
  invoiceNo?: string | null
): { fyCode: string; serial: number } | null {
  if (!invoiceNo) return null;
  const match = invoiceNo.trim().match(SERIAL_INVOICE_REGEX);
  if (!match) return null;
  const [, fyCode, g1, g2, g3] = match;
  return {
    fyCode,
    serial: parseInt(`${g1}${g2}${g3}`, 10),
  };
}

/**
 * Returns true if the invoice number already follows the INV-AB-YYZZ-000-000-001 format.
 */
export function isSerialInvoiceNo(invoiceNo?: string | null): boolean {
  return parseSerialInvoiceNo(invoiceNo) !== null;
}

/**
 * Queries the sales table for the highest serial in the given date's financial year
 * and returns the next formatted invoice number (starting at 1 each April 1).
 */
export async function generateNextSerialInvoiceNo(
  db: { select: <T>(query: string, bindValues?: unknown[]) => Promise<T> },
  date: Date = new Date()
): Promise<string> {
  const fyCode = getFinancialYearCode(date);
  const prefix = `INV-AB-${fyCode}-`;

  const rows = await db.select<{ invoice_no: string }[]>(
    "SELECT invoice_no FROM sales WHERE invoice_no LIKE $1",
    [`${prefix}%`]
  );

  let maxSerial = 0;
  for (const row of rows) {
    const parsed = parseSerialInvoiceNo(row.invoice_no);
    if (parsed && parsed.fyCode === fyCode && parsed.serial > maxSerial) {
      maxSerial = parsed.serial;
    }
  }

  return formatSerialInvoiceNo(fyCode, maxSerial + 1);
}
