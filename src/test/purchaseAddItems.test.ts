import { describe, it, expect, beforeEach } from "vitest";
import { createMockDatabase } from "./mockDb";
import { getDb } from "../services/database";
import {
  addItemsToPurchase,
  createPurchase,
  getPurchaseWithItems,
} from "../features/purchases/services/purchaseService";

describe("Add More Products to Existing Purchase", () => {
  beforeEach(() => {
    createMockDatabase();
  });

  it("appends items, updates inventory stock, and recalculates purchase totals", async () => {
    const purchaseId = await createPurchase({
      supplier_name: "ABC Distributors",
      invoice_no: "SUP-2026-01",
      purchase_date: "2026-12-26",
      gst_no: "19ABCDE1234F1Z5",
      contact_no: "9876543210",
      items: [
        {
          product_name: "Sugar 1kg",
          barcode: "8901000000011",
          batch_no: "B1",
          hsn_code: "1701",
          category: "Grocery",
          purchase_price: 40,
          mrp: 50,
          selling_price: 46,
          gst_rate: 5,
          quantity: 10,
          subtotal: 400,
        },
      ],
    });

    await addItemsToPurchase(purchaseId, [
      {
        product_name: "Sugar 1kg",
        barcode: "8901000000011",
        batch_no: "B1",
        hsn_code: "1701",
        category: "Grocery",
        purchase_price: 42,
        mrp: 52,
        selling_price: 48,
        gst_rate: 5,
        quantity: 5,
        subtotal: 210,
      },
      {
        product_name: "Salt 1kg",
        barcode: "8901000000028",
        batch_no: "S1",
        hsn_code: "2501",
        category: "Grocery",
        purchase_price: 18,
        mrp: 25,
        selling_price: 22,
        gst_rate: 0,
        quantity: 20,
        subtotal: 360,
      },
    ]);

    const { purchase, items } = await getPurchaseWithItems(purchaseId);
    expect(items).toHaveLength(3);
    expect(purchase?.item_count).toBe(3);
    expect(purchase?.total_amount).toBe(970);

    const db = await getDb();
    const sugarRows = await db.select<{ stock: number; price: number }[]>(
      "SELECT stock, price FROM products WHERE barcode = '8901000000011' AND batch_no = 'B1'"
    );
    expect(sugarRows[0].stock).toBe(15);
    expect(sugarRows[0].price).toBe(48);

    const saltRows = await db.select<{ stock: number }[]>(
      "SELECT stock FROM products WHERE barcode = '8901000000028' AND batch_no = 'S1'"
    );
    expect(saltRows[0].stock).toBe(20);
  });
});
