import * as XLSX from "xlsx";
import { saveAndDownloadFile } from "./gstReportService";
import { GstTallyReportBundle, GstVoucher } from "../types/gstTallyTypes";

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatPlaceOfSupply(v: GstVoucher): string {
  if (v.placeOfSupplyCode && v.placeOfSupplyName) {
    return `${v.placeOfSupplyCode} - ${v.placeOfSupplyName}`;
  }
  return v.placeOfSupplyName || v.placeOfSupplyCode || "";
}

function buildVoucherSheet(
  bundle: GstTallyReportBundle,
  title: string,
  partyHeader: string,
  invoiceHeader: string,
  vouchers: GstVoucher[],
  includeCounter: boolean
): XLSX.WorkSheet {
  const headerRows: (string | number)[][] = [
    [title],
    [
      `Store: ${bundle.store.name}`,
      `GSTIN: ${bundle.store.gstin || "Not Set"}`,
      `Period: ${bundle.periodLabel}`,
    ],
    [],
  ];

  const columns = [
    "Date",
    invoiceHeader,
    "Voucher Type",
    partyHeader,
    "GSTIN",
    "Place of Supply",
    ...(includeCounter ? ["Counter"] : []),
    "Taxable Value",
    "CGST",
    "SGST",
    "IGST",
    "Cess",
    "Total Tax",
    "Total Amount",
  ];

  const dataRows = vouchers.map((v) => [
    v.date,
    v.voucherNo,
    v.voucherType,
    v.partyName || "Walk-in Customer",
    v.partyGstin || "",
    formatPlaceOfSupply(v),
    ...(includeCounter ? [v.counter || ""] : []),
    round2(v.taxableValue),
    round2(v.cgst),
    round2(v.sgst),
    round2(v.igst),
    round2(v.cess),
    round2(v.totalTax),
    round2(v.totalAmount),
  ]);

  const totals = vouchers.reduce(
    (acc, v) => {
      acc.taxable += v.taxableValue;
      acc.cgst += v.cgst;
      acc.sgst += v.sgst;
      acc.igst += v.igst;
      acc.cess += v.cess;
      acc.totalTax += v.totalTax;
      acc.totalAmount += v.totalAmount;
      return acc;
    },
    { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, totalTax: 0, totalAmount: 0 }
  );

  const totalRow: (string | number)[] = [
    "TOTAL",
    `${vouchers.length} Records`,
    "",
    "",
    "",
    "",
    ...(includeCounter ? [""] : []),
    round2(totals.taxable),
    round2(totals.cgst),
    round2(totals.sgst),
    round2(totals.igst),
    round2(totals.cess),
    round2(totals.totalTax),
    round2(totals.totalAmount),
  ];

  const ws = XLSX.utils.aoa_to_sheet([
    ...headerRows,
    columns,
    ...dataRows,
    totalRow,
  ]);

  ws["!cols"] = [
    { wch: 12 },
    { wch: 22 },
    { wch: 14 },
    { wch: 26 },
    { wch: 18 },
    { wch: 22 },
    ...(includeCounter ? [{ wch: 14 }] : []),
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 15 },
  ];

  return ws;
}

function buildHsnSheet(bundle: GstTallyReportBundle): XLSX.WorkSheet {
  const rows = bundle.hsnSummary;
  const headerRows: (string | number)[][] = [
    ["HSN-WISE SALES REPORT"],
    [
      `Store: ${bundle.store.name}`,
      `GSTIN: ${bundle.store.gstin || "Not Set"}`,
      `Period: ${bundle.periodLabel}`,
    ],
    [],
  ];

  const columns = [
    "HSN Code",
    "Description",
    "UQC",
    "Total Qty",
    "Taxable Value",
    "CGST",
    "SGST",
    "IGST",
    "Cess",
    "Total Value",
  ];

  const dataRows = rows.map((h) => [
    h.hsnCode,
    h.description,
    h.uqc,
    round2(h.totalQty),
    round2(h.taxableValue),
    round2(h.cgst),
    round2(h.sgst),
    round2(h.igst),
    round2(h.cess),
    round2(h.totalValue),
  ]);

  const totals = rows.reduce(
    (acc, h) => {
      acc.qty += h.totalQty;
      acc.taxable += h.taxableValue;
      acc.cgst += h.cgst;
      acc.sgst += h.sgst;
      acc.igst += h.igst;
      acc.cess += h.cess;
      acc.total += h.totalValue;
      return acc;
    },
    { qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, total: 0 }
  );

  const totalRow: (string | number)[] = [
    "TOTAL",
    `${rows.length} HSN Codes`,
    "",
    round2(totals.qty),
    round2(totals.taxable),
    round2(totals.cgst),
    round2(totals.sgst),
    round2(totals.igst),
    round2(totals.cess),
    round2(totals.total),
  ];

  const ws = XLSX.utils.aoa_to_sheet([
    ...headerRows,
    columns,
    ...dataRows,
    totalRow,
  ]);

  ws["!cols"] = [
    { wch: 14 },
    { wch: 28 },
    { wch: 10 },
    { wch: 12 },
    { wch: 15 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 15 },
  ];

  return ws;
}

/**
 * Generates a 3-sheet Excel (.xlsx) GST workbook:
 * 1. Sales Records
 * 2. HSN Wise Sales
 * 3. Purchase Report
 */
export function buildGstSummaryWorkbook(
  bundle: GstTallyReportBundle
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const salesSheet = buildVoucherSheet(
    bundle,
    "ALL SALES RECORDS",
    "Customer / Party Name",
    "Invoice No",
    bundle.outwardVouchers,
    true
  );
  XLSX.utils.book_append_sheet(wb, salesSheet, "Sales Records");

  const hsnSheet = buildHsnSheet(bundle);
  XLSX.utils.book_append_sheet(wb, hsnSheet, "HSN Wise Sales");

  const purchaseSheet = buildVoucherSheet(
    bundle,
    "PURCHASE REPORT",
    "Supplier Name",
    "Invoice No",
    bundle.inwardVouchers,
    false
  );
  XLSX.utils.book_append_sheet(wb, purchaseSheet, "Purchase Report");

  return wb;
}

export async function exportGstSummaryExcel(
  bundle: GstTallyReportBundle,
  customFilename?: string
): Promise<{ success: boolean; filePath?: string }> {
  const wb = buildGstSummaryWorkbook(bundle);
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const bytes = new Uint8Array(out);
  const safePeriod = bundle.periodLabel.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const filename =
    customFilename ||
    `GST_Report_${safePeriod}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  return saveAndDownloadFile(
    filename,
    bytes,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
}
