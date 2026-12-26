import { describe, it, expect, beforeEach } from "vitest";
import {
  formatSerialInvoiceNo,
  generateNextSerialInvoiceNo,
  getFinancialYearCode,
  isSerialInvoiceNo,
  parseSerialInvoiceNo,
} from "../utils/invoiceUtils";
import { invoiceToEan13 } from "../utils/ean13";
import { createSale, fetchSaleByInvoice } from "../features/billing/services/billingService";
import { createMockDatabase } from "./mockDb";
import { getDb } from "../services/database";

describe("Serial Invoice Numbering (April 1 FY)", () => {
  beforeEach(() => {
    createMockDatabase();
  });

  it("computes Indian financial year code starting April 1", () => {
    // March 31, 2026 -> FY 25-26
    expect(getFinancialYearCode(new Date("2026-03-31T18:00:00+05:30"))).toBe("2526");
    // April 1, 2026 -> FY 26-27
    expect(getFinancialYearCode(new Date("2026-04-01T00:05:00+05:30"))).toBe("2627");
    // Dec 26, 2026 -> FY 26-27
    expect(getFinancialYearCode(new Date("2026-12-26T10:00:00+05:30"))).toBe("2627");
    // Jan 15, 2027 -> FY 26-27
    expect(getFinancialYearCode(new Date("2027-01-15T10:00:00+05:30"))).toBe("2627");
    // April 1, 2027 -> FY 27-28
    expect(getFinancialYearCode(new Date("2027-04-01T09:00:00+05:30"))).toBe("2728");
  });

  it("formats and parses INV-AB-YYZZ-000-000-001", () => {
    expect(formatSerialInvoiceNo("2627", 1)).toBe("INV-AB-2627-000-000-001");
    expect(formatSerialInvoiceNo("2627", 42)).toBe("INV-AB-2627-000-000-042");
    expect(formatSerialInvoiceNo("2627", 123456)).toBe("INV-AB-2627-000-123-456");

    expect(parseSerialInvoiceNo("INV-AB-2627-000-000-042")).toEqual({
      fyCode: "2627",
      serial: 42,
    });
    expect(isSerialInvoiceNo("INV-AB-2627-000-000-001")).toBe(true);
    expect(isSerialInvoiceNo("INV-20261014-232139-704")).toBe(false);
  });

  it("increments serially within an FY and resets to 1 on April 1", async () => {
    const db = await getDb();

    // Seed FY 25-26 invoices
    await db.execute(
      `INSERT INTO sales (invoice_no, total_amount, grand_total, payment_mode) VALUES ($1, 100, 100, 'Cash')`,
      ["INV-AB-2526-000-000-001"]
    );
    await db.execute(
      `INSERT INTO sales (invoice_no, total_amount, grand_total, payment_mode) VALUES ($1, 100, 100, 'Cash')`,
      ["INV-AB-2526-000-000-002"]
    );

    // Next in FY 25-26 (March 31) should be 3
    const mar31 = new Date("2026-03-31T15:00:00+05:30");
    expect(await generateNextSerialInvoiceNo(db, mar31)).toBe("INV-AB-2526-000-000-003");

    // Next in FY 26-27 (April 1) resets to 1
    const apr1 = new Date("2026-04-01T09:00:00+05:30");
    expect(await generateNextSerialInvoiceNo(db, apr1)).toBe("INV-AB-2627-000-000-001");
  });

  it("encodes to EAN-13 and resolves back via fetchSaleByInvoice", async () => {
    const db = await getDb();
    await db.execute(
      `INSERT INTO products (id, name, price, mrp, stock, gst_rate) VALUES (1, 'Rice', 50, 60, 100, 5)`
    );

    const sale1 = await createSale({
      items: [{ product_id: 1, product_name: "Rice", price: 50, quantity: 2, mrp: 60, gst_rate: 5 }],
      payment_mode: "Cash",
    });
    const sale2 = await createSale({
      items: [{ product_id: 1, product_name: "Rice", price: 50, quantity: 1, mrp: 60, gst_rate: 5 }],
      payment_mode: "Cash",
    });

    const parsed1 = parseSerialInvoiceNo(sale1.invoice_no);
    const parsed2 = parseSerialInvoiceNo(sale2.invoice_no);
    expect(parsed1?.serial).toBe(1);
    expect(parsed2?.serial).toBe(2);
    expect(parsed1?.fyCode).toBe(parsed2?.fyCode);

    const ean = invoiceToEan13(sale2.invoice_no);
    expect(ean).toHaveLength(13);
    const fetched = await fetchSaleByInvoice(ean);
    expect(fetched?.invoice_no).toBe(sale2.invoice_no);
  });
});
