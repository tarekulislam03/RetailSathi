import React, { useState, useEffect } from "react";
import { Purchase } from "../types";
import { Pagination } from "../../../components/common/Pagination";
import { formatPurchaseDate } from "../../../utils/dateUtils";

interface PurchaseListTableProps {
  purchases: Purchase[];
  searchTerm?: string;
  onViewDetails: (purchaseId: number) => void;
  onEditPurchase: (purchase: Purchase) => void;
  onDeletePurchase: (purchase: Purchase) => void;
}

export const PurchaseListTable: React.FC<PurchaseListTableProps> = ({
  purchases,
  searchTerm,
  onViewDetails,
  onEditPurchase,
  onDeletePurchase,
}) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  const totalItems = purchases.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(Math.max(1, totalPages));
    }
  }, [currentPage, totalPages]);

  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedPurchases = purchases.slice(startIndex, startIndex + pageSize);

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setCurrentPage(1);
  };

  return (
    <>
      <div className="table-responsive">
        <table className="product-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Invoice No</th>
              <th>Date</th>
              <th>Supplier Name</th>
              <th>GST No</th>
              <th>Contact No</th>
              <th>Items</th>
              <th>Total Expenditure</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {paginatedPurchases.map((p) => (
              <tr key={p.id}>
                <td>#{p.id}</td>
                <td className="font-semibold">{p.invoice_no}</td>
                <td>{formatPurchaseDate(p.purchase_date, p.created_at)}</td>
                <td>{p.supplier_name}</td>
                <td>{p.gst_no || "-"}</td>
                <td>{p.contact_no || "-"}</td>
                <td>{p.item_count} items</td>
                <td className="price-tag">₹{p.total_amount.toFixed(2)}</td>
                <td>
                  <div className="action-buttons" style={{ justifyContent: "center" }}>
                    <button
                      type="button"
                      className="btn secondary-btn"
                      style={{ padding: "3px 8px", fontSize: "0.82rem" }}
                      onClick={() => onViewDetails(p.id)}
                    >
                      View Items
                    </button>
                    <button
                      type="button"
                      className="btn-icon edit-btn"
                      style={{
                        padding: "3px 8px",
                        fontSize: "0.82rem",
                        background: "linear-gradient(to bottom, #ffffff 0%, #dbeafd 100%)",
                        borderColor: "#3b82f6",
                        color: "#1d4ed8",
                      }}
                      onClick={() => onEditPurchase(p)}
                      title="Edit Supplier & Invoice Details"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn-icon delete-btn"
                      style={{
                        padding: "3px 8px",
                        fontSize: "0.82rem",
                      }}
                      onClick={() => onDeletePurchase(p)}
                      title="Delete Purchase Entry"
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pagination
        currentPage={safePage}
        totalPages={totalPages}
        pageSize={pageSize}
        totalItems={totalItems}
        onPageChange={setCurrentPage}
        onPageSizeChange={handlePageSizeChange}
      />
    </>
  );
};
