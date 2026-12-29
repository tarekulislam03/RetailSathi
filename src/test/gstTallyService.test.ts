import { describe, it, expect, beforeEach } from "vitest";
import { createMockDatabase } from "./mockDb";
import { createProduct, fetchProducts } from "../features/inventory/services/inventoryService";
import { createPurchase } from "../features/purchases/services/purchaseService";
import { createSale } from "../features/billing/services/billingService";
import {
  fetchGstTallyReportBundle,
  getStateFromGstin,
  isValidGstin,
} from "../features/reports/services/gstTallyService";
import { exportGstTallyPdf } from "../features/reports/services/gstTallyPdfService";
import { buildGstSummaryWorkbook } from "../features/reports/services/gstSummaryExcelService";
import * as XLSX from "xlsx";
import { GstPageId } from "../features/reports/types/gstTallyTypes";

describe("GST Reports & PDF Suite", () => {
  beforeEach(() => {
    createMockDatabase();
  });

  it("validates Indian GSTIN and extracts state codes", () => {
    expect(isValidGstin("19AABCU9603R1ZM")).toBe(true);
    expect(isValidGstin("INVALID123")).toBe(false);
    expect(getStateFromGstin("19AABCU9603R1ZM")).toEqual({ code: "19", name: "West Bengal" });
    expect(getStateFromGstin("27AABCA1234F1Z5")).toEqual({ code: "27", name: "Maharashtra" });
  });

  it("computes GSTR-1, GSTR-3B, HSN, Rate-wise, Input vs Output, and Reconciliation", async () => {
    // Purchase with 5% GST
    await createPurchase({
      supplier_name: "Metro Traders",
      invoice_no: "PUR-001",
      purchase_date: "2026-10-05",
      gst_no: "19AABCA1234F1Z5",
      contact_no: "9876543210",
      items: [
        {
          product_name: "Sunflower Oil 1L",
          barcode: "8901001",
          batch_no: "B1",
          hsn_code: "1512",
          category: "Grocery",
          purchase_price: 105,
          selling_price: 120,
          gst_rate: 5,
          quantity: 10,
          subtotal: 1050, // taxable 1000, GST 50
        },
      ],
    });

    // Product with HSN (included in GSTR-1) and product without HSN (incomplete)
    await createProduct({
      name: "Tea Gold 500g",
      barcode: "8901002",
      price: 224,
      cost_price: 180,
      stock: 20,
      hsn_code: "0902",
      gst_rate: 12,
    });
    await createProduct({
      name: "No HSN Snack",
      barcode: "8901003",
      price: 105,
      cost_price: 80,
      stock: 20,
      hsn_code: "",
      gst_rate: 5,
    });

    const prods = await fetchProducts();
    const tea = prods.find((p) => p.barcode === "8901002")!;
    const snack = prods.find((p) => p.barcode === "8901003")!;

    await createSale({
      customer_name: "Customer One",
      total_mrp: 224,
      payment_mode: "Cash",
      items: [
        {
          product_id: tea.id,
          product_name: tea.name,
          barcode: tea.barcode,
          price: tea.price,
          quantity: 1,
          gst_rate: tea.gst_rate,
        },
      ],
    });

    await createSale({
      customer_name: "Customer Two",
      total_mrp: 105,
      payment_mode: "UPI",
      items: [
        {
          product_id: snack.id,
          product_name: snack.name,
          barcode: snack.barcode,
          price: snack.price,
          quantity: 1,
          gst_rate: snack.gst_rate,
        },
      ],
    });

    const bundle = await fetchGstTallyReportBundle();

    // Outward vouchers: 2 total
    expect(bundle.gstr1.totalVouchers).toBe(2);
    // Notice: if store has no GSTIN/state, both might be incomplete ("Missing Place of Supply") or snack has "Missing HSN"
    expect(bundle.gstr1.incompleteCount).toBeGreaterThanOrEqual(1);
    expect(bundle.gstr1.incompleteVouchers.some((v) => v.mismatchReasons.includes("Missing HSN"))).toBe(true);

    // Rate-wise summary must contain all 7 standard slabs
    expect(bundle.rateSummary.map((r) => r.gstRate)).toEqual([0, 0.25, 3, 5, 12, 18, 28]);
    const slab12 = bundle.rateSummary.find((r) => r.gstRate === 12)!;
    expect(slab12.taxableValue).toBeCloseTo(200, 1);
    expect(slab12.totalAmount).toBeCloseTo(224, 1);

    // HSN Summary (Sales & Purchases)
    expect(bundle.hsnSummary.some((h) => h.hsnCode === "0902")).toBe(true);
    expect(bundle.purchaseHsnSummary.some((h) => h.hsnCode === "1512")).toBe(true);

    // Input vs Output
    const totalIo = bundle.inputVsOutput.find((r) => r.taxHead === "Total")!;
    expect(totalIo.inputTax).toBeCloseTo(50, 1);
    expect(totalIo.outputTax).toBeCloseTo(29, 1); // 24 (12% on 200) + 5 (5% on 100)

    // GSTR-3B Tables
    expect(bundle.gstr3b.table31.length).toBe(5);
    expect(bundle.gstr3b.table4.length).toBe(4);
    expect(bundle.gstr3b.table5.length).toBe(2);
    expect(bundle.gstr3b.table61.length).toBe(4);

    // Reconciliation: booksTotal > returnTotal when incomplete vouchers exist
    expect(bundle.reconciliation.outward.booksTotal).toBeCloseTo(329, 1);
    expect(bundle.reconciliation.outward.diffTotal).toBeGreaterThan(0);
  });

  it("exports PDFs for all 9 GST report pages without errors", async () => {
    const bundle = await fetchGstTallyReportBundle();
    const pages: GstPageId[] = [
      "home",
      "gstr1_summary",
      "gstr1_section",
      "voucher_register",
      "invoice_view",
      "gstr3b",
      "hsn_summary",
      "rate_summary",
      "input_output",
    ];

    for (const page of pages) {
      await expect(
        exportGstTallyPdf(bundle, {
          page,
          counter: "ALL",
          sectionId: page === "gstr1_section" ? "b2cs" : undefined,
        })
      ).resolves.toEqual({ success: true });
    }
  });

  it("builds a 3-sheet GST Excel workbook (Sales Records, HSN Wise Sales, Purchase Report)", async () => {
    await createPurchase({
      supplier_name: "Supplier One",
      invoice_no: "PUR-100",
      purchase_date: "2026-10-05",
      gst_no: "19AABCU9603R1ZM",
      contact_no: "9999999999",
      items: [
        {
          product_name: "Oil 1L",
          barcode: "OIL01",
          batch_no: "B1",
          hsn_code: "1512",
          category: "Grocery",
          purchase_price: 100,
          mrp: 150,
          selling_price: 130,
          gst_rate: 5,
          quantity: 10,
          subtotal: 1000,
        },
      ],
    });

    const prods = await fetchProducts();
    const oil = prods.find((p) => p.barcode === "OIL01")!;

    await createSale({
      customer_name: "Walk-in Buyer",
      total_mrp: 150,
      payment_mode: "Cash",
      items: [
        {
          product_id: oil.id,
          product_name: oil.name,
          barcode: oil.barcode,
          price: oil.price,
          quantity: 2,
          gst_rate: oil.gst_rate,
        },
      ],
    });

    const bundle = await fetchGstTallyReportBundle();
    const wb = buildGstSummaryWorkbook(bundle);

    expect(wb.SheetNames).toEqual([
      "Sales Records",
      "HSN Wise Sales",
      "Purchase Report",
    ]);

    const salesRows = XLSX.utils.sheet_to_json(wb.Sheets["Sales Records"], { header: 1 }) as any[][];
    const hsnRows = XLSX.utils.sheet_to_json(wb.Sheets["HSN Wise Sales"], { header: 1 }) as any[][];
    const purchaseRows = XLSX.utils.sheet_to_json(wb.Sheets["Purchase Report"], { header: 1 }) as any[][];

    expect(salesRows.some((r) => r.includes("Walk-in Buyer"))).toBe(true);
    expect(hsnRows.some((r) => r.includes("1512"))).toBe(true);
    expect(purchaseRows.some((r) => r.includes("Supplier One"))).toBe(true);
  });

  it("keeps CGST and SGST equal even when total line tax has odd paise", async () => {
    await createPurchase({
      supplier_name: "Odd Paise Supplier",
      invoice_no: "ODD-P-1",
      purchase_date: "2026-10-01",
      gst_no: "27AABCU9603R1ZM",
      contact_no: "9876543210",
      items: [
        {
          product_name: "Odd Paise Item",
          barcode: "8901234999",
          batch_no: "B-ODD",
          hsn_code: "1512",
          purchase_price: 20.0,
          selling_price: 20.0,
          gst_rate: 5,
          quantity: 1,
          subtotal: 20.0, // taxable = 19.05, totalTax = 0.95 (odd paise)
        },
      ],
    });

    const prods = await fetchProducts();
    const item = prods.find((p) => p.barcode === "8901234999")!;

    await createSale({
      customer_name: "Odd Paise Buyer",
      customer_phone: "9999999999",
      total_mrp: 20.0,
      discount: 0,
      tax_amount: 0.95,
      payment_mode: "CASH",
      items: [
        {
          product_id: item.id,
          product_name: item.name,
          barcode: item.barcode,
          price: 20.0,
          quantity: 1,
          gst_rate: 5,
        },
      ],
    });

    const bundle = await fetchGstTallyReportBundle();
    const outVoucher = bundle.outwardVouchers[0];
    const inVoucher = bundle.inwardVouchers[0];

    expect(outVoucher.cgst).toBe(outVoucher.sgst);
    expect(outVoucher.totalTax).toBeCloseTo(outVoucher.cgst + outVoucher.sgst, 2);
    expect(inVoucher.cgst).toBe(inVoucher.sgst);
    expect(inVoucher.totalTax).toBeCloseTo(inVoucher.cgst + inVoucher.sgst, 2);
  });
});
