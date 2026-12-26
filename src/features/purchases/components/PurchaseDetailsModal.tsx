import React, { useCallback, useEffect, useState } from "react";
import { Purchase, PurchaseItem, PurchaseItemDraft } from "../types";
import {
  addItemsToPurchase,
  deletePurchaseItem,
  getPurchaseWithItems,
  updatePurchaseItem,
} from "../services/purchaseService";
import { Product } from "../../inventory/types";
import { fetchProducts } from "../../inventory/services/inventoryService";
import { generateUniqueBarcode } from "../../../utils/barcodeGenerator";
import { Pagination } from "../../../components/common/Pagination";
import { formatPurchaseDate } from "../../../utils/dateUtils";

interface PurchaseDetailsModalProps {
  purchaseId: number | null;
  refreshKey?: number;
  onClose: () => void;
  onEditPurchase?: (purchase: Purchase) => void;
  onPurchaseUpdated?: (message?: string) => void;
}

interface EditItemFormState {
  product_name: string;
  barcode: string;
  batch_no: string;
  hsn_code: string;
  category: string;
  purchase_price: string;
  mrp: string;
  selling_price: string;
  gst_rate: string;
  quantity: string;
}

export const PurchaseDetailsModal: React.FC<PurchaseDetailsModalProps> = ({
  purchaseId,
  refreshKey = 0,
  onClose,
  onEditPurchase,
  onPurchaseUpdated,
}) => {
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [deletingItemId, setDeletingItemId] = useState<number | null>(null);

  // Edit item modal state
  const [editingItem, setEditingItem] = useState<PurchaseItem | null>(null);
  const [editForm, setEditForm] = useState<EditItemFormState>({
    product_name: "",
    barcode: "",
    batch_no: "",
    hsn_code: "",
    category: "General",
    purchase_price: "0",
    mrp: "0",
    selling_price: "0",
    gst_rate: "0",
    quantity: "1",
  });
  const [editError, setEditError] = useState("");
  const [isSavingItem, setIsSavingItem] = useState(false);

  // Add more products modal state
  const [isAddProductsOpen, setIsAddProductsOpen] = useState(false);
  const [existingProducts, setExistingProducts] = useState<Product[]>([]);
  const [searchProdTerm, setSearchProdTerm] = useState("");
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [addForm, setAddForm] = useState<EditItemFormState>({
    product_name: "",
    barcode: "",
    batch_no: "",
    hsn_code: "",
    category: "General",
    purchase_price: "",
    mrp: "",
    selling_price: "",
    gst_rate: "0",
    quantity: "1",
  });
  const [selectedProdId, setSelectedProdId] = useState<number | null>(null);
  const [pendingAddItems, setPendingAddItems] = useState<PurchaseItemDraft[]>([]);
  const [addError, setAddError] = useState("");
  const [isSavingAdd, setIsSavingAdd] = useState(false);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const loadDetails = useCallback(async () => {
    if (!purchaseId) return;
    setLoading(true);
    setActionError("");
    try {
      const { purchase, items } = await getPurchaseWithItems(purchaseId);
      setPurchase(purchase);
      setItems(items);
    } catch (err) {
      console.error(err);
      setActionError("Failed to load purchase details.");
    } finally {
      setLoading(false);
    }
  }, [purchaseId]);

  useEffect(() => {
    if (purchaseId) {
      setCurrentPage(1);
      setEditingItem(null);
      setIsAddProductsOpen(false);
      loadDetails();
    }
  }, [purchaseId, refreshKey, loadDetails]);

  if (!purchaseId) return null;

  const totalItems = items.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedItems = items.slice(startIndex, startIndex + pageSize);

  function openEditItem(item: PurchaseItem) {
    setEditingItem(item);
    setEditError("");
    setEditForm({
      product_name: item.product_name || "",
      barcode: item.barcode || "",
      batch_no: item.batch_no || "",
      hsn_code: item.hsn_code || "",
      category: item.category || "General",
      purchase_price: String(item.purchase_price ?? 0),
      mrp: String(item.mrp ?? 0),
      selling_price: String(item.selling_price ?? 0),
      gst_rate: String(item.gst_rate ?? 0),
      quantity: String(item.quantity ?? 1),
    });
  }

  async function handleDeleteItem(item: PurchaseItem) {
    if (
      !window.confirm(
        `Are you sure you want to delete "${item.product_name}" from this purchase? Inventory stock will also be adjusted.`
      )
    ) {
      return;
    }

    setActionError("");
    setDeletingItemId(item.id);
    try {
      await deletePurchaseItem(item.id);
      await loadDetails();
      onPurchaseUpdated?.(`Deleted "${item.product_name}" from purchase.`);
    } catch (err: any) {
      setActionError(err?.message || "Failed to delete purchase item.");
    } finally {
      setDeletingItemId(null);
    }
  }

  async function handleSaveEditItem(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem) return;
    setEditError("");

    const productName = editForm.product_name.trim();
    const purchasePrice = parseFloat(editForm.purchase_price);
    const mrp = parseFloat(editForm.mrp) || 0;
    const sellingPrice = parseFloat(editForm.selling_price);
    const gstRate = parseFloat(editForm.gst_rate) || 0;
    const quantity = parseInt(editForm.quantity, 10);

    if (!productName) {
      setEditError("Product name is required.");
      return;
    }
    if (isNaN(purchasePrice) || purchasePrice < 0) {
      setEditError("Cost price must be 0 or greater.");
      return;
    }
    if (isNaN(sellingPrice) || sellingPrice < 0) {
      setEditError("Selling price must be 0 or greater.");
      return;
    }
    if (isNaN(quantity) || quantity <= 0) {
      setEditError("Quantity must be at least 1.");
      return;
    }

    setIsSavingItem(true);
    try {
      await updatePurchaseItem(editingItem.id, {
        product_name: productName,
        barcode: editForm.barcode,
        batch_no: editForm.batch_no,
        hsn_code: editForm.hsn_code,
        category: editForm.category || "General",
        purchase_price: purchasePrice,
        mrp,
        selling_price: sellingPrice,
        gst_rate: gstRate,
        quantity,
      });
      setEditingItem(null);
      await loadDetails();
      onPurchaseUpdated?.("Purchase item updated successfully!");
    } catch (err: any) {
      setEditError(err?.message || "Failed to update purchase item.");
    } finally {
      setIsSavingItem(false);
    }
  }

  const editSubtotalPreview =
    (parseFloat(editForm.purchase_price) || 0) *
    (parseInt(editForm.quantity, 10) || 0);

  function resetAddForm() {
    setSelectedProdId(null);
    setSearchProdTerm("");
    setShowSearchDropdown(false);
    setAddForm({
      product_name: "",
      barcode: "",
      batch_no: "",
      hsn_code: "",
      category: "General",
      purchase_price: "",
      mrp: "",
      selling_price: "",
      gst_rate: "0",
      quantity: "1",
    });
  }

  function openAddProductsModal() {
    resetAddForm();
    setPendingAddItems([]);
    setAddError("");
    setIsAddProductsOpen(true);
    fetchProducts()
      .then(setExistingProducts)
      .catch((err) => console.error("Failed to fetch inventory products:", err));
  }

  function handleSelectExistingProduct(prod: Product) {
    setSelectedProdId(prod.id);
    setAddForm({
      product_name: prod.name || "",
      barcode: prod.barcode || "",
      batch_no: prod.batch_no || "",
      hsn_code: prod.hsn_code || "",
      category: prod.category || "General",
      purchase_price: String(prod.cost_price ?? 0),
      mrp: String(prod.mrp ?? 0),
      selling_price: String(prod.price ?? 0),
      gst_rate: String(prod.gst_rate ?? 0),
      quantity: "1",
    });
    setSearchProdTerm("");
    setShowSearchDropdown(false);
  }

  function buildDraftFromAddForm(): PurchaseItemDraft | null {
    const productName = addForm.product_name.trim();
    const purchasePrice = parseFloat(addForm.purchase_price);
    const mrpVal = parseFloat(addForm.mrp) || 0;
    const sellingPrice = parseFloat(addForm.selling_price);
    const gstRate = parseFloat(addForm.gst_rate) || 0;
    const qty = parseInt(addForm.quantity, 10);

    if (!productName) {
      setAddError("Product name is required.");
      return null;
    }
    if (isNaN(purchasePrice) || purchasePrice < 0) {
      setAddError("Cost price must be 0 or greater.");
      return null;
    }
    if (isNaN(sellingPrice) || sellingPrice < 0) {
      setAddError("Selling price must be 0 or greater.");
      return null;
    }
    if (isNaN(qty) || qty <= 0) {
      setAddError("Quantity must be at least 1.");
      return null;
    }

    return {
      product_id: selectedProdId,
      product_name: productName,
      barcode: addForm.barcode.trim(),
      batch_no: addForm.batch_no.trim(),
      hsn_code: addForm.hsn_code.trim(),
      category: addForm.category.trim() || "General",
      purchase_price: purchasePrice,
      mrp: mrpVal,
      selling_price: sellingPrice,
      gst_rate: gstRate,
      quantity: qty,
      subtotal: purchasePrice * qty,
    };
  }

  function handleStageAddItem() {
    setAddError("");
    const draft = buildDraftFromAddForm();
    if (!draft) return;
    setPendingAddItems((prev) => [...prev, draft]);
    resetAddForm();
  }

  async function handleSaveAddedProducts(e: React.FormEvent) {
    e.preventDefault();
    if (!purchase) return;
    setAddError("");

    let itemsToSave = [...pendingAddItems];
    if (addForm.product_name.trim()) {
      const currentDraft = buildDraftFromAddForm();
      if (!currentDraft) return;
      itemsToSave.push(currentDraft);
    }

    if (itemsToSave.length === 0) {
      setAddError("Please enter or stage at least one product to add.");
      return;
    }

    setIsSavingAdd(true);
    try {
      await addItemsToPurchase(purchase.id, itemsToSave);
      setIsAddProductsOpen(false);
      await loadDetails();
      onPurchaseUpdated?.(`Added ${itemsToSave.length} product(s) to purchase!`);
    } catch (err: any) {
      setAddError(err?.message || "Failed to add products to purchase.");
    } finally {
      setIsSavingAdd(false);
    }
  }

  const matchedExistingProducts = searchProdTerm.trim()
    ? existingProducts
        .filter((p) => {
          const q = searchProdTerm.toLowerCase();
          return (
            p.name.toLowerCase().includes(q) ||
            (p.barcode && p.barcode.toLowerCase().includes(q)) ||
            (p.batch_no && p.batch_no.toLowerCase().includes(q))
          );
        })
        .slice(0, 10)
    : [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-content card"
        style={{
          maxWidth: "1320px",
          width: "97%",
          maxHeight: "92vh",
          display: "flex",
          flexDirection: "column",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>Purchase Details (Invoice #{purchase?.invoice_no || purchaseId})</h2>
          <button className="close-btn" onClick={onClose}>
            X
          </button>
        </div>

        <div style={{ padding: "16px", overflowY: "auto", flex: 1 }}>
          {actionError && (
            <div className="error-banner" style={{ marginBottom: "12px" }}>
              <span>{actionError}</span>
              <button type="button" onClick={() => setActionError("")}>
                X
              </button>
            </div>
          )}

          {loading ? (
            <div className="empty-state">Loading purchase details...</div>
          ) : !purchase ? (
            <div className="empty-state">Purchase record not found.</div>
          ) : (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "8px 16px",
                  padding: "10px 14px",
                  background: "#edf4fc",
                  border: "1px solid #7092be",
                  marginBottom: "14px",
                  fontSize: "0.88rem",
                }}
              >
                <div>
                  <strong>Supplier Name:</strong> {purchase.supplier_name}
                </div>
                <div>
                  <strong>Invoice No:</strong> {purchase.invoice_no}
                </div>
                <div>
                  <strong>Invoice Date:</strong> {formatPurchaseDate(purchase.purchase_date, purchase.created_at)}
                </div>
                <div>
                  <strong>Contact No:</strong> {purchase.contact_no || "N/A"}
                </div>
                <div>
                  <strong>GST No:</strong> {purchase.gst_no || "N/A"}
                </div>
                <div>
                  <strong>Total Amount:</strong> ₹{purchase.total_amount.toFixed(2)}
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "8px",
                  gap: "10px",
                  flexWrap: "wrap",
                }}
              >
                <h3
                  style={{
                    fontSize: "0.95rem",
                    color: "#103c6b",
                    margin: 0,
                    fontWeight: 700,
                  }}
                >
                  Items in Purchase ({items.length})
                </h3>
                <div style={{ display: "flex", gap: "8px" }}>
                  {onEditPurchase && (
                    <button
                      type="button"
                      className="btn secondary-btn"
                      onClick={() => onEditPurchase(purchase)}
                    >
                      Edit Purchase
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn primary-btn"
                    onClick={openAddProductsModal}
                  >
                    + Add More Products
                  </button>
                </div>
              </div>
              <div className="table-responsive" style={{ maxHeight: "52vh" }}>
                <table className="product-table">
                  <thead>
                    <tr>
                      <th>Product Name</th>
                      <th>Barcode</th>
                      <th>Batch No</th>
                      <th>HSN</th>
                      <th>Category</th>
                      <th>Cost Price</th>
                      <th>MRP</th>
                      <th>Sell Price</th>
                      <th>GST %</th>
                      <th>Qty</th>
                      <th>Subtotal</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedItems.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="empty-state" style={{ padding: "18px" }}>
                          No items remaining in this purchase.
                        </td>
                      </tr>
                    ) : (
                      paginatedItems.map((item) => (
                        <tr key={item.id}>
                          <td className="font-semibold">{item.product_name}</td>
                          <td>
                            <code className="barcode-tag">{item.barcode || "-"}</code>
                          </td>
                          <td>{item.batch_no || "-"}</td>
                          <td>{item.hsn_code || "-"}</td>
                          <td>{item.category}</td>
                          <td>₹{item.purchase_price.toFixed(2)}</td>
                          <td>₹{(item.mrp || 0).toFixed(2)}</td>
                          <td>₹{item.selling_price.toFixed(2)}</td>
                          <td>{item.gst_rate || 0}%</td>
                          <td>{item.quantity}</td>
                          <td className="price-tag">₹{item.subtotal.toFixed(2)}</td>
                          <td>
                            <div className="action-buttons" style={{ justifyContent: "center" }}>
                              <button
                                type="button"
                                className="btn-icon edit-btn"
                                onClick={() => openEditItem(item)}
                                title="Edit Purchase Item"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn-icon delete-btn"
                                disabled={deletingItemId === item.id}
                                onClick={() => handleDeleteItem(item)}
                                title="Delete Purchase Item"
                              >
                                {deletingItemId === item.id ? "..." : "Delete"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination
                currentPage={safePage}
                totalPages={totalPages}
                pageSize={pageSize}
                totalItems={totalItems}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                pageSizeOptions={[50, 100, 200, 500]}
              />
            </>
          )}

          <div
            className="form-actions"
            style={{ marginTop: "14px", justifyContent: "flex-end" }}
          >
            <button className="btn secondary-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>

      {editingItem && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1100 }}
          onClick={() => setEditingItem(null)}
        >
          <div
            className="modal-content card"
            style={{ maxWidth: "560px", width: "94%" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>Edit Purchase Item</h2>
              <button
                type="button"
                className="close-btn"
                onClick={() => setEditingItem(null)}
              >
                X
              </button>
            </div>

            <form onSubmit={handleSaveEditItem} style={{ padding: "16px" }}>
              {editError && (
                <div className="error-banner" style={{ marginBottom: "12px" }}>
                  <span>{editError}</span>
                  <button type="button" onClick={() => setEditError("")}>
                    X
                  </button>
                </div>
              )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px 12px",
                }}
              >
                <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                  <label>Product Name *</label>
                  <input
                    type="text"
                    value={editForm.product_name}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, product_name: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Barcode</label>
                  <input
                    type="text"
                    value={editForm.barcode}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, barcode: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Batch No</label>
                  <input
                    type="text"
                    value={editForm.batch_no}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, batch_no: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>HSN Code</label>
                  <input
                    type="text"
                    value={editForm.hsn_code}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, hsn_code: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Category</label>
                  <input
                    type="text"
                    value={editForm.category}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, category: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Cost Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editForm.purchase_price}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, purchase_price: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label>MRP (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editForm.mrp}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, mrp: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Selling Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editForm.selling_price}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, selling_price: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label>GST Rate (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editForm.gst_rate}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, gst_rate: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Quantity *</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={editForm.quantity}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, quantity: e.target.value }))
                    }
                    required
                  />
                </div>

                <div
                  className="form-group"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "flex-end",
                  }}
                >
                  <label>Subtotal</label>
                  <div
                    className="price-tag"
                    style={{
                      padding: "6px 10px",
                      background: "#edf4fc",
                      border: "1px solid #b5cce5",
                      borderRadius: "2px",
                      fontSize: "0.95rem",
                    }}
                  >
                    ₹{editSubtotalPreview.toFixed(2)}
                  </div>
                </div>
              </div>

              <div
                className="form-actions"
                style={{ marginTop: "16px", justifyContent: "flex-end", gap: "8px" }}
              >
                <button
                  type="button"
                  className="btn secondary-btn"
                  onClick={() => setEditingItem(null)}
                  disabled={isSavingItem}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn primary-btn"
                  disabled={isSavingItem}
                >
                  {isSavingItem ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isAddProductsOpen && purchase && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1100 }}
          onClick={() => setIsAddProductsOpen(false)}
        >
          <div
            className="modal-content card"
            style={{ maxWidth: "700px", width: "95%", maxHeight: "90vh", overflowY: "auto" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>Add More Products (Invoice #{purchase.invoice_no})</h2>
              <button
                type="button"
                className="close-btn"
                onClick={() => setIsAddProductsOpen(false)}
              >
                X
              </button>
            </div>

            <form onSubmit={handleSaveAddedProducts} style={{ padding: "16px" }}>
              {addError && (
                <div className="error-banner" style={{ marginBottom: "12px" }}>
                  <span>{addError}</span>
                  <button type="button" onClick={() => setAddError("")}>
                    X
                  </button>
                </div>
              )}

              <div className="form-group" style={{ position: "relative", marginBottom: "12px" }}>
                <label>Search Existing Inventory Product (optional)</label>
                <input
                  type="text"
                  placeholder="Search by product name, barcode, or batch..."
                  value={searchProdTerm}
                  onChange={(e) => {
                    setSearchProdTerm(e.target.value);
                    setShowSearchDropdown(true);
                  }}
                  onFocus={() => setShowSearchDropdown(true)}
                />
                {showSearchDropdown && matchedExistingProducts.length > 0 && (
                  <div
                    style={{
                      position: "absolute",
                      top: "100%",
                      left: 0,
                      right: 0,
                      background: "#ffffff",
                      border: "1px solid #7092be",
                      maxHeight: "180px",
                      overflowY: "auto",
                      zIndex: 20,
                      boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
                    }}
                  >
                    {matchedExistingProducts.map((prod) => (
                      <div
                        key={prod.id}
                        style={{
                          padding: "6px 10px",
                          cursor: "pointer",
                          borderBottom: "1px solid #e2e8f0",
                          fontSize: "0.85rem",
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                        onClick={() => handleSelectExistingProduct(prod)}
                      >
                        <span>
                          <strong>{prod.name}</strong>
                          {prod.batch_no ? ` (Batch: ${prod.batch_no})` : ""}
                        </span>
                        <span style={{ color: "#475569" }}>
                          Stock: {prod.stock} | Sell: ₹{prod.price}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px 12px",
                }}
              >
                <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                  <label>Product Name *</label>
                  <input
                    type="text"
                    value={addForm.product_name}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, product_name: e.target.value }))
                    }
                    placeholder="Enter product name"
                  />
                </div>

                <div className="form-group">
                  <label>Barcode</label>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <input
                      type="text"
                      value={addForm.barcode}
                      onChange={(e) =>
                        setAddForm((prev) => ({ ...prev, barcode: e.target.value }))
                      }
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn secondary-btn"
                      onClick={() =>
                        setAddForm((prev) => ({
                          ...prev,
                          barcode: generateUniqueBarcode(),
                        }))
                      }
                    >
                      Generate
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label>Batch No</label>
                  <input
                    type="text"
                    value={addForm.batch_no}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, batch_no: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>HSN Code</label>
                  <input
                    type="text"
                    value={addForm.hsn_code}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, hsn_code: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Category</label>
                  <input
                    type="text"
                    value={addForm.category}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, category: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Cost Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={addForm.purchase_price}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, purchase_price: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>MRP (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={addForm.mrp}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, mrp: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Selling Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={addForm.selling_price}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, selling_price: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>GST Rate (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={addForm.gst_rate}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, gst_rate: e.target.value }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Quantity *</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={addForm.quantity}
                    onChange={(e) =>
                      setAddForm((prev) => ({ ...prev, quantity: e.target.value }))
                    }
                  />
                </div>

                <div
                  className="form-group"
                  style={{ display: "flex", alignItems: "flex-end" }}
                >
                  <button
                    type="button"
                    className="btn secondary-btn"
                    onClick={handleStageAddItem}
                  >
                    + Add to Staging List
                  </button>
                </div>
              </div>

              {pendingAddItems.length > 0 && (
                <div style={{ marginTop: "14px" }}>
                  <strong style={{ fontSize: "0.88rem", color: "#103c6b" }}>
                    Products Ready to Add ({pendingAddItems.length})
                  </strong>
                  <div className="table-responsive" style={{ maxHeight: "160px", marginTop: "6px" }}>
                    <table className="product-table" style={{ fontSize: "0.82rem" }}>
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th>Cost</th>
                          <th>Sell</th>
                          <th>Qty</th>
                          <th>Subtotal</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingAddItems.map((it, idx) => (
                          <tr key={`${it.product_name}-${idx}`}>
                            <td>{it.product_name}</td>
                            <td>₹{it.purchase_price.toFixed(2)}</td>
                            <td>₹{it.selling_price.toFixed(2)}</td>
                            <td>{it.quantity}</td>
                            <td>₹{it.subtotal.toFixed(2)}</td>
                            <td>
                              <button
                                type="button"
                                className="btn-icon delete-btn"
                                onClick={() =>
                                  setPendingAddItems((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div
                className="form-actions"
                style={{ marginTop: "16px", justifyContent: "flex-end", gap: "8px" }}
              >
                <button
                  type="button"
                  className="btn secondary-btn"
                  onClick={() => setIsAddProductsOpen(false)}
                  disabled={isSavingAdd}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn primary-btn"
                  disabled={isSavingAdd}
                >
                  {isSavingAdd ? "Adding..." : "Save & Add to Purchase"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
