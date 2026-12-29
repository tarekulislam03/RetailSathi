# Retail Sathi v0.4.1 - Equal CGST/SGST Rounding & Full Billing Search Results

### 🚀 Key Fixes
- **Equal CGST & SGST Amounts in GST Reports**:
  - Fixed per-line-item rounding in `gstTallyService` (`computeLineTax`) and `gstReportService` (`splitInclusiveGst`) where odd-paisa total GST amounts previously assigned the extra `₹0.01` to CGST (`sgst = totalGst - cgst`), causing CGST and SGST totals to diverge across GST reports, GSTR-1/3B, CA Pack, Excel, and PDF exports.
  - CGST and SGST now always receive the exact same rounded half-tax amount when sharing the same tax rate.
- **Full Product Search Results on Billing Page**:
  - Removed the 8-item cap in `BarcodeSearch` so all matching products appear in the billing search dropdown (scrollable within the dropdown container).

---

# Retail Sathi v0.3.11 - Chronological Invoice Repair, Date Sorting & Duplicate Cleanup

### 🚀 Key Fixes
- **Chronological Invoice Serial Repair**:
  - Added `repairSerialInvoicesChronologically` so any out-of-order or gapped FY serial invoice numbers (e.g., older bills migrated after newer bills) are automatically re-sequenced `1..N` in chronological order across local SQLite and Supabase.
- **Prevented Local Duplicate Migration Loops**:
  - Updated `migrateLegacySalesInvoices` to remove local legacy duplicates that already match an existing serial `INV-AB-*` sale instead of re-numbering them and queuing `UPDATE` jobs.
  - Updated `reconcileStaleLocalSales` and `pullSales()` so full cloud reconciliation runs reliably whenever local counts exceed cloud counts.
- **Date-Based Sales History Sorting**:
  - Updated `fetchSalesWithItems` and `fetchSales` to sort newest-first by parsed sale date (`parseSaleDate`) instead of local SQLite `id DESC`, preventing older synced bills from jumping to the top.

---

# Retail Sathi v0.3.10 - Multi-Counter Sales Sync Deduplication Fix

### 🚀 Key Fixes
- **Fixed Doubled Sales Reports on Synced Counters**:
  - Added cloud `invoice_no` reconciliation in `pullSales()` so stale or legacy `INV-YYYYMMDD-*` local `sales` rows that were migrated on another machine are automatically cleaned up instead of persisting alongside the new `INV-AB-*` rows.
  - Added count-mismatch and renamed-invoice detection so affected machines self-heal on the next sync cycle without losing any pending offline sales in `sync_jobs`.

---

# Retail Sathi v0.3.9 - FY Serial Invoice Numbers & Purchase Details Add/Edit

### 🚀 Key Features & Enhancements
- **Financial-Year Serial Sales Invoice Numbers**:
  - Updated sales invoice numbering to `INV-AB-YYZZ-000-000-001` (Indian Financial Year starting April 1 and resetting to `1` each new financial year).
  - Updated EAN-13 receipt barcode encoding and barcode-scan return lookup for the new format, while preserving legacy barcode lookup.
  - Added automatic chronological migration of existing `sales` and `sale_items` invoice numbers on startup and cloud sync.
- **Add More Products & Edit Purchase from Purchase Details**:
  - Added **+ Add More Products** and **Edit Purchase** buttons inside the Purchase Details modal, with inventory product search, barcode generation, staging list, and automatic stock/total recalculation.
  - Enlarged the Purchase Details modal so all item columns and controls display comfortably.

---

# Retail Sathi v0.3.8 - Purchase Supplier/Date Edit & 3-Sheet GST Excel Export

### 🚀 Key Features & Enhancements
- **Edit Purchase Supplier & Invoice Details**:
  - Added an **Edit** button on each purchase record in the Purchases page so users can update supplier details (Supplier Name, Invoice No, Invoice Date, GST No, and Contact No) without modifying line items or inventory stock.
  - Updated Purchases table and details modal to display the invoice date (`purchase_date`).
- **3-Sheet GST Excel Export**:
  - Added an **Export Excel** button on the GST Reports page to download a 3-sheet `.xlsx` workbook containing **Sales Records**, **HSN Wise Sales**, and **Purchase Report** for the selected period and counter.

---

# Retail Sathi v0.3.7 - Manual Lucky Draw Active Points Deduction

### 🚀 Key Changes & Fixes
- **Manual Lucky Draw Active Points Deduction**:
  - Active loyalty points are no longer automatically reset/deducted whenever lifetime points exceed multiples of 10.
  - Active points now remain intact (`lifetime_points - lucky_draw_used * 10`) and are only deducted by 10 points when the user manually increases **Lucky Draw Used** on the Customers page.
  - Updated checkout previews, saved receipts, thermal ESC/POS receipts, and customer search dropdowns to reflect `lucky_draw_used` consistently.

---

# Retail Sathi v0.3.6 - Active Loyalty Points on Receipts, Billing Total Units & AI Bill Import Verification

### 🚀 Key Features & Enhancements
- **Active Loyalty Points on Receipts & Invoice Previews**:
  - Updated thermal ESC/POS receipts, saved-invoice receipt modals, and checkout invoice previews to display the customer's **Active Loyalty Points** (modulo 10, including the current sale) instead of lifetime points, alongside points earned on the bill.
- **Total Units Counter in Billing**:
  - Added a live **Total Units** badge in the POS cart header and a **Total Units** summary row in the checkout panel.
- **AI Bill Imports Verification Workflow**:
  - Added an **AI Bill Imports (Pending Review)** section on the Purchases page (shown automatically whenever pending scanned bills exist).
  - Added a **Review** modal with barcode scanning to verify purchased items: unchanged barcodes import cleanly as new batches, while changed company barcodes let you search the existing product by name, scan/save the new barcode, and import as a new batch.

---

# Retail Sathi v0.3.5 - GST Reports Suite, 13-Page CA Audit Pack & POS Validation

### 🚀 Key Features & Enhancements
- **Complete GST Reports Suite**:
  - Added GST Reports Gateway with drill-down navigation and breadcrumbs across **GSTR-1** (Summary & Section views: B2B, B2C Large/Small, Nil/Exempt, Credit Notes, HSN Table 12, Documents Issued Table 13), **GSTR-3B** (Tables 3.1, 3.2, 4, 5, 6.1), **HSN Summary** (Sales & Purchases), **Tax Rate-wise Summary** (`0%, 0.25%, 3%, 5%, 12%, 18%, 28%`), **Input vs Output Tax**, **Voucher Register**, and **Invoice View**.
  - Added **13-Page CA GST Audit Pack** (offline SQLite, Indian digit grouping, A4 PDF, multi-sheet Excel `.xlsx`, and CSV export) including Cover Sheet with Books vs Return reconciliation & sync status, Rate-wise B2B/B2C split, B2B/Purchase registers, Credit/Debit notes, HSN Summary, Documents Issued, Exempt sales, Ineligible ITC, Cancelled/Draft bills, Counter-wise Day-End Cash/UPI/Card summary, and GSTR-3B working sheet.
- **GST Report Accuracy & POS Input Guards**:
  - Fixed duplicate row joins in GST report queries when multiple product batches share a barcode.
  - Added POS validation in `createSale` to prevent barcode scans in Quantity/Price fields.

---

# Retail Sathi v0.3.4 - Accurate Customer Loyalty Points & Temporary POS Price Overrides

### 🚀 Key Fixes & Enhancements
- **Strict Purchase-Based Loyalty Points Calculation**:
  - Customer loyalty points (`1 pt per ₹100`) are now strictly calculated from the total purchase amount (`grand_total`) saved under the customer's name/profile in `sales`.
  - Deleting a mistaken or duplicate bill immediately reduces the customer's loyalty points to match their remaining saved purchases (or `0` if no purchases remain).
  - Editing a sale or processing a return recalculates loyalty points accurately without re-adding points or dues a second time.
  - Viewing or printing a saved receipt later always resolves the customer's accurate loyalty points from their saved purchase history.
  - Added a direct **Receipt** button in Customer Purchase History to view/print saved invoices without opening the Edit modal.
- **Temporary POS Cart MRP & Selling Rate Overrides**:
  - Editing MRP or Selling Price in the POS billing cart now applies only to that specific customer's bill and no longer overwrites the product's stored MRP or selling price in the inventory database.

---

# Retail Sathi v0.3.3 - Eliminate 3-Second Background `exec_sql` RPC Spam

### 🚀 Key Fixes
- **Stopped 3-Second `exec_sql` Loop During Billing/Customer Refresh**: Fixed an issue in `fetchCustomers()` where `db.execute("UPDATE customers SET name = UPPER(name) ...")` was called on every 2.5s–3s background UI refresh (`useDbRefresh`), enqueuing a no-op cloud `sync_job` and calling `POST /rest/v1/rpc/exec_sql` every 3 seconds even when the counter was idle.
- **No-Op Update Guard in Sync Interceptor**: `db.execute` now ignores `UPDATE` statements that affect `0` rows locally so redundant updates are never queued for Supabase.

---

# Retail Sathi v0.3.2 - New Supabase Cloud Migration & Low-Egress Sync Optimization

### 🚀 Key Enhancements & Fixes
- **Migrated to New Supabase Cloud Instance**: Updated cloud endpoint and credentials to the new Supabase project (`icrlnkszpdeuwbqnkcwu.supabase.co`) across background sync and real-time clock calibration.
- **95%+ Reduction in Cloud Egress & Logs**:
  - Added incremental sync using `updated_at` probes and row-count checks so idle polls download zero rows unless remote data actually changed.
  - Batched outgoing `sync_jobs` (up to 25 SQL statements per `exec_sql` RPC call) and discarded unrecoverable SQL errors immediately to eliminate retry storms.
  - Scoped recurring `sales` and `sale_items` cloud pulls to a 60-day rolling window after initial sync, preserving full historical data in local SQLite.
  - Switched cloud polling interval from 4 seconds to 3 minutes while keeping local write queue flushes fast (15s / immediate on edit).
- **Reliable Online/Offline Detection**: Replaced local gateway pings with external internet endpoints (`1.1.1.1` / `google.com`) so Wi-Fi routers without internet access accurately report offline status.

---

# Retail Sathi v0.3.1 - Accurate Monthly Sales & GST Date Grouping

### 🚀 Key Fixes
- **Monthly Sales & Profit Date Boundary Fix**: Fixed an issue where late-evening sales at the end of a month (after 6:30 PM IST) were grouped into the next month's sales total due to UTC-tagged timestamps. Monthly sales, profit reports, and GST reports now extract the true IST transaction date directly from the invoice number (`parseSaleDate`), matching daily sales calculations.

---

# Retail Sathi v0.3.0 - Multi-Device Sync Fixes & Correct Version Display

### 🚀 Key Fixes
- **Complete Cloud Pulls (1000-row limit)**: Products, sales, sale items, customers, purchases and suppliers are now pulled in pages, so every record syncs to other devices (previously only the first 1000 rows of a table were pulled).
- **Correct App Version Display**: The sidebar/login footer showed a stale hard-coded version (v0.2.7) even after updating. It now shows the real installed version.

---

# Retail Sathi v0.2.9 - Multi-Batch Barcode Support & Dedicated POS Batch Selector

### 🚀 Key Features & Enhancements
- **Same Barcode Multi-Batch Support in Inventory**:
  - Products sharing the same barcode with the same product name can now coexist with distinct batch numbers (`batch_no`), MRPs, cost prices, selling rates, and stock levels.
  - Strict batch uniqueness validation: duplicate batches for the same barcode or conflicting product names sharing a barcode are automatically validated and prevented.
  - Smart Inventory Entry: Entering or scanning an existing barcode in the product modal automatically pre-fills the product name, category, HSN code, and GST rate, and displays active batches.
- **Dedicated POS Multi-Batch Selection Dialog**:
  - When scanning a barcode that exists across multiple batches with different MRPs or selling rates, Retail Sathi immediately opens a dedicated Batch Selection dialog.
  - Eliminates auto-selecting the first item and prevents interference from standard product search dropdowns.
  - Built-in hardware scanner bounce protection: shields against trailing carriage-return/auto-enter pulses sent by barcode scanners.
  - Shows complete batch details: Batch No, MRP, Selling Rate, Available Stock, and FIFO Stock Status (`New Stock` vs `Old Stock`).
  - Fast keyboard shortcuts: Cashiers can press `1`, `2`, `3` to instantly pick and add a batch to the cart, or use arrow keys and `Enter`.
- **Cart & Sale Batch Visibility**:
  - The cart table now displays the selected batch tag directly beneath the item name.
  - Stored batch numbers in `sale_items` ensure exact inventory deductions and accurate receipt records.

---

# Retail Sathi v0.2.8 - Receipt Customer ID & Loyalty Points, Exact Customer Search

### 🚀 Key Features & Enhancements
- **Updated Post-Sale Loyalty Points on Receipt**:
  - Automatically calculates and prints the customer's updated total loyalty points on bills and receipts.
  - Existing customers with previous points (e.g. 45 points) receiving extra points on a new purchase (e.g. 8 points) now print the updated total (e.g. 53 points) on both physical thermal receipts and digital invoices.
  - New customers enrolled at checkout receive and print their current earned loyalty points on their receipt.
  - Thermal ESC/POS receipts and review modals display itemized points earned (+X pts) and the updated total balance.
- **Customer ID on Receipts & Invoices**:
  - Automatically prints `Customer ID: #<id>` on thermal ESC/POS receipts, invoice previews, and checkout review modals.
  - Seamlessly links customer ID to sales history and historical invoice re-prints.
- **Exact Customer Search by Customer ID & Searchable Phone**:
  - In POS billing, Customer Name search supports exact Customer ID matching (e.g. typing `78` or `#78` matches only Customer #78, preventing false positives from partial phone digits).
  - Searchable Customer Phone field with auto-complete dropdown, allowing cashiers to search by phone prefix, customer name, or customer ID and auto-fill customer information in one click.

---

# Retail Sathi v0.2.7 - Customer Loyalty Points, Lucky Draw Tracker & Uppercase Normalization

### 🚀 Key Features & Enhancements
- **Updated Loyalty Points Formula (1 pt per ₹100)**:
  - Adjusted loyalty point accrual to **1 point for every ₹100 spent** across all sales.
  - Automatically recalculates and updates existing customer points retroactively based on their purchase history.
- **Active Points & Lifetime Points Architecture**:
  - Re-labeled total cumulative points as **Lifetime Points**.
  - Added **Active Points** tracking (`points % 10`) that resets every 10 points.
- **Interactive Lucky Draw Management**:
  - Added **Eligible Lucky Draw** counter granting 1 draw entry every time 10 points are accumulated.
  - Added interactive **Lucky Draw Used** controls in the Customer Directory with real-time `+` / `-` adjustments.
  - Automatically reconciles remaining eligible draws as `floor(Lifetime Points / 10) - Used Draws`.
- **Customer Name Uppercase Normalization**:
  - All customer names are now permanently normalized to **UPPERCASE** upon creation, editing, and POS billing.
  - Added startup migration to automatically convert all legacy customer records to uppercase.

---

# Retail Sathi v0.2.6 - Inventory Reorder Sheet & Sales Payment KPIs

### 🚀 Key Features & Enhancements
- **Low Stock Reorder List & POS Thermal Printing**:
  - Upgraded the "Manage Low Stock" feature in Inventory to an interactive **Reorder List** modal (`ReorderListModal`).
  - Cashiers and inventory managers can select low-stock or out-of-stock products, view stock levels and reorder thresholds, and customize order quantities.
  - Direct raw ESC/POS thermal printing with automatic roll width optimization (**80mm Standard** and **58mm Compact**) and device autodetect.
  - Preserves exact user selection order ("first selected, printed first") and formats items with prominent product descriptions and clear order quantities.
- **Sales Report Payment Breakdown KPIs (Cash & UPI)**:
  - Added dedicated KPI cards to the Sales History & Analytics dashboard to track **Cash Received** and **UPI Received** separately.
  - Accurate payment parsing across single-mode cash/UPI payments, split payments (`Cash: ₹...`, `UPI: ₹...`), credit/due sales, and direct payments.
  - Dynamic filter synchronization: applying date presets (Today, Yesterday, This Month) or search filters immediately updates the Cash and UPI receipt cards and status banner.

---

# Retail Sathi v0.2.5 - Checkout Review Modal & Local Device Printer Isolation

### 🚀 Key Features & Enhancements
- **Interactive "Checkout" Review Workflow**:
  - Replaced immediate bill finalization with an intuitive **"Checkout"** review modal (`CheckoutInvoiceModal`).
  - Cashiers can inspect complete customer details, item breakdowns, MRP/rates, savings, taxes, and payment splits prior to saving.
  - Added dedicated **"Save Only"** (record transaction without physical printout) and **"Print Bill"** (record transaction and print thermal receipt) actions.
  - Safe exit protection: Closing the modal with `✕` or `Cancel` keeps all cart items, quantities, and customer details completely intact without resetting or clearing data.
- **Hardware Printer Isolation (Device-Specific Local Storage)**:
  - POS thermal receipt printer, roll paper width (58mm/80mm), and barcode label printer settings are now stored strictly in each computer's local SQLite database (`device_settings`) and `localStorage`.
  - Printer hardware settings are completely isolated and excluded from cloud synchronization with Supabase, preventing multi-terminal stores from overwriting differing hardware setups across machines.
  - Robust printer fallback: Automatically detects available devices on the machine and falls back to system defaults if a previously configured printer is unplugged or offline, preventing print failures.

---

# Retail Sathi v0.2.4 - Billing Caret Lock, Cart Auto-Scroll & Last Item Highlight

### 🚀 Key Features & Enhancements
- **Billing Caret Lock & Continuous Scanner Readiness**: Ensured caret focus is continuously locked on the product search bar for zero-delay barcode scanning.
  - Cart item removals (via row "Remove" button or "Clear Cart") automatically restore caret focus to product search.
  - Quantity `+` and `-` stepper buttons prevent button focus theft on click (`onMouseDown` default suppression) and immediately refocus product search.
  - Direct quantity editing allows natural backspacing without accidentally deleting the item mid-typing.
  - Decimal rates and MRP modifications are preserved cleanly without cursor jumps, and pressing `Enter`, `Tab`, or blurring immediately returns the caret to product search.
- **Auto-Scrolling Cart List**: When cart items grow beyond the visible cart window, the container automatically and smoothly scrolls to the bottom so newly scanned and added items are always in full view.
- **Last Cart Item Highlight**: Added a subtle, clean sky-blue background highlight (`#e0f2fe`) for the entire row of the last added cart item so cashiers can instantly spot the most recently added item.

---

# Retail Sathi v0.2.3 - Day-Wise Sales & Profit Reports, Real Profit Sync & Label MRP Refinements

### 🚀 Key Features & Enhancements
- **Day-Wise Sales & Profitability Ledger**: Added a dedicated Day-Wise view in the Manage Sales & Profit Reports modal. Cashiers and store owners can now toggle between Monthly and Day-Wise views, view sales, costs, discounts, and margins for each day, or drill into any month with one-click "Days ➔".
- **Real Monthly Profit Synchronization**: Realigned dashboard "Monthly Profit" calculation with the Manage Sales & Profit ledger to ensure numbers always match identically.
- **Sale Items Deduplication & Cost Protection**: Added multi-layer safeguards in the sync engine and sales service to prevent duplicated line items from inflating cost calculations.
- **Product Label MRP Font Optimization**: Increased MRP font size and weight on product labels and print templates for improved scan readability and clarity.

---

# Retail Sathi v0.2.2 - Hold & Resume Bills, Scannable EAN-13 Barcodes & Checkout Click Protection

### 🚀 Key Features & Enhancements
- **Hold & Resume Bill (Cart Parking)**: Cashiers can park in-progress bills with `F6` or the "Hold Bill" button to quickly serve other customers. Parked carts persist across page changes, reloads, and sessions. Access the parked bills manager anytime with `F7` or the "Held Bills" badge button with one-click Resume, item inspection, and Discard actions.
- **Scannable EAN-13 Invoice Barcodes**: Upgraded receipt invoice barcodes to ISO/IEC 15420 compliant EAN-13 on 80mm & 58mm thermal rolls and on-screen invoice summaries. Eliminates thermal ink bleed and ensures instant 100% first-pass reads on standard retail laser and image scanners.
- **Strict Double-Click & Rapid-Scan Protection**: Hardened the Complete Sale button with synchronous locks, click-suppression, and disabled pointer-events to strictly accept a single click and prevent duplicate sales. Barcode scanner rapid newline bounces are also throttled.
- **Print Bill & Invoice Summary Modal Backdrop Lock**: Disabled background clicks on the Print Bill / Invoice Summary modal to prevent accidental dismissals. The modal can now only be closed via the explicit `✕` cross button or `Close` button.
- **Windows 7 Aero Return Modal**: Aligned the Sales Return modal (`F4`) with the signature Windows 7 Aero glass UI styling, including smooth translucency, refined borders, and consistent typography.

---
*Retail Sathi Automatic Online Update System*
