import React, { useState, useEffect } from "react";
import { Purchase } from "../types";
import { Supplier } from "../types/supplier";
import { fetchSuppliers } from "../services/supplierService";
import { updatePurchaseDetails } from "../services/purchaseService";

interface EditPurchaseModalProps {
  purchase: Purchase | null;
  onClose: () => void;
  onSaveSuccess: () => void;
}

function toDateInputValue(rawDate?: string | null): string {
  const trimmed = (rawDate || "").trim();
  if (!trimmed) return new Date().toISOString().split("T")[0];
  const ymdMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymdMatch) return ymdMatch[1];
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().split("T")[0];
  }
  return new Date().toISOString().split("T")[0];
}

export const EditPurchaseModal: React.FC<EditPurchaseModalProps> = ({
  purchase,
  onClose,
  onSaveSuccess,
}) => {
  const [savedSuppliers, setSavedSuppliers] = useState<Supplier[]>([]);
  const [supplierName, setSupplierName] = useState("");
  const [showSupplierDropdown, setShowSupplierDropdown] = useState(false);
  const [selectedSupplierIndex, setSelectedSupplierIndex] = useState(0);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [gstNo, setGstNo] = useState("");
  const [contactNo, setContactNo] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (purchase) {
      setSupplierName(purchase.supplier_name || "");
      setInvoiceNo(purchase.invoice_no || "");
      setPurchaseDate(toDateInputValue(purchase.purchase_date || purchase.created_at));
      setGstNo(purchase.gst_no || "");
      setContactNo(purchase.contact_no || "");
      setErrorMsg("");
      setShowSupplierDropdown(false);

      fetchSuppliers()
        .then(setSavedSuppliers)
        .catch(console.error);
    }
  }, [purchase]);

  if (!purchase) return null;

  const matchedSuppliers = supplierName.trim()
    ? savedSuppliers
        .filter(
          (s) =>
            s.name.toLowerCase().includes(supplierName.toLowerCase()) ||
            (s.company_name &&
              s.company_name.toLowerCase().includes(supplierName.toLowerCase())) ||
            (s.gst_no && s.gst_no.toLowerCase().includes(supplierName.toLowerCase()))
        )
        .slice(0, 6)
    : [];

  function handleSelectSavedSupplier(s: Supplier) {
    setSupplierName(s.name);
    if (s.gst_no) setGstNo(s.gst_no);
    if (s.contact_no) setContactNo(s.contact_no);
    setShowSupplierDropdown(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!purchase) return;
    setErrorMsg("");

    if (!supplierName.trim()) {
      setErrorMsg("Supplier name is required.");
      return;
    }
    if (!invoiceNo.trim()) {
      setErrorMsg("Invoice number is required.");
      return;
    }
    if (!purchaseDate.trim()) {
      setErrorMsg("Invoice date is required.");
      return;
    }

    setIsSubmitting(true);
    try {
      await updatePurchaseDetails(purchase.id, {
        supplier_name: supplierName,
        invoice_no: invoiceNo,
        purchase_date: purchaseDate,
        gst_no: gstNo,
        contact_no: contactNo,
      });
      onSaveSuccess();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update purchase details.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-content card"
        style={{ maxWidth: "560px", width: "94%" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>Edit Purchase Details (#{purchase.id})</h2>
          <button className="close-btn" onClick={onClose} type="button">
            X
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "16px" }}>
          {errorMsg && (
            <div className="error-banner" style={{ marginBottom: "12px" }}>
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg("")}>
                X
              </button>
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "12px",
            }}
          >
            <div
              className="form-group"
              style={{ gridColumn: "1 / -1", position: "relative" }}
            >
              <label>Supplier Name *</label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => {
                  setSupplierName(e.target.value);
                  setShowSupplierDropdown(true);
                  setSelectedSupplierIndex(0);
                }}
                onFocus={() => setShowSupplierDropdown(true)}
                onBlur={() => {
                  setTimeout(() => setShowSupplierDropdown(false), 150);
                }}
                onKeyDown={(e) => {
                  if (showSupplierDropdown && matchedSuppliers.length > 0) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setSelectedSupplierIndex((prev) =>
                        prev < matchedSuppliers.length - 1 ? prev + 1 : 0
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setSelectedSupplierIndex((prev) =>
                        prev > 0 ? prev - 1 : matchedSuppliers.length - 1
                      );
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      handleSelectSavedSupplier(
                        matchedSuppliers[selectedSupplierIndex]
                      );
                    } else if (e.key === "Escape") {
                      setShowSupplierDropdown(false);
                    }
                  }
                }}
                placeholder="Enter or search supplier name"
                required
              />

              {showSupplierDropdown && matchedSuppliers.length > 0 && (
                <div className="search-dropdown">
                  {matchedSuppliers.map((s, idx) => (
                    <div
                      key={s.id}
                      className={`search-dropdown-item ${
                        idx === selectedSupplierIndex ? "active" : ""
                      }`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectSavedSupplier(s);
                      }}
                    >
                      <div style={{ fontWeight: 600 }}>{s.name}</div>
                      <div style={{ fontSize: "0.78rem", color: "#475569" }}>
                        {s.gst_no ? `GST: ${s.gst_no}` : "No GST"}
                        {s.contact_no ? ` • ${s.contact_no}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="form-group">
              <label>Invoice No *</label>
              <input
                type="text"
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                placeholder="e.g. SUP-INV-001"
                required
              />
            </div>

            <div className="form-group">
              <label>Invoice Date *</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>GST No</label>
              <input
                type="text"
                value={gstNo}
                onChange={(e) => setGstNo(e.target.value)}
                placeholder="Supplier GSTIN"
              />
            </div>

            <div className="form-group">
              <label>Contact No</label>
              <input
                type="text"
                value={contactNo}
                onChange={(e) => setContactNo(e.target.value)}
                placeholder="Supplier phone number"
              />
            </div>
          </div>

          <div
            className="form-actions"
            style={{ marginTop: "16px", justifyContent: "flex-end", gap: "8px" }}
          >
            <button
              type="button"
              className="btn secondary-btn"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn primary-btn"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
