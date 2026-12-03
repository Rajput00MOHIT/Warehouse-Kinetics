# 11 — Multi-Employee Workflow Examples (Real Warehouse Teamwork)

Is WMS mein alag-alag employees ek hi warehouse par ek saath kaise kaam karte hain, yeh 7 real scenarios mein samjhein:

---

### Scenario 1: Receiving & Putaway by Different Employees
- **Employee A (`manager@ops.local`):** Web `/inbound` par `PO-TRN-1001` create & release karta hai, truck check-in karta hai, aur receiving session (`RCV-DOCK-01`) start karta hai.
- **Employee B (`receiver@ops.local`):** Mobile Scan `/receiving` par jaakar barcode `8901234567890` scan karke 50 units count karta hai.
- **Employee C (`supervisor@ops.local`):** Web par GRN complete karta hai -> `/putaway` par `Materialize Task` karta hai -> `picker@ops.local` ko assign karta hai.
- **Employee D (`picker@ops.local`):** Mobile Scan `/putaway` par task claim/start karke `STG-RACK-01` mein place karta hai.
- **Shared Data & Concurrency:** Agar do operators ek hi pending putaway task par `Claim` dabayein, toh pehla jeetega aur doosre ko `400/409` error milega (duplicate execution prevented).

---

### Scenario 2: Stock Discrepancy Handled by Inventory Controller & Supervisor
- **Employee A (`inventory@ops.local`):** Web `/inventory` -> `Cycle Counts` tab -> `New Cycle Count` (Blind count ON) create karke `Start Session` karta hai.
- **Employee B (`inventory@ops.local` ya doosra counter):** Mobile Scan `/cycle-counts` par physical count `48` enter karta hai (jabki system balance `50` tha).
- **Employee C (`supervisor@ops.local`):** Web `/inventory/cycle-counts/:sessionId` par variance `-2` dekhkar **`Approve Variance`** dabata hai. *(System rule: Jisne count submit kiya wo khud variance approve nahi kar sakta — non-self enforcement!)*
- **Result:** `WH-06` ledger mein `-2` adjustment post hota hai.

---

### Scenario 3: Multiple Pickers Working Simultaneously (Wave / Multiple Tasks)
- **Supervisor (`supervisor@ops.local`):** Web `/picking` -> `Picking Waves` tab par 2 orders ki Cluster Wave banata hai, ya 2 alag-alag Pick Tasks materialize karke Picker A aur Picker B ko `/work` se assign karta hai.
- **Concurrency:** Har pick task apni specific `order_allocations` aur `pick_task_lines` par kaam karta hai, isliye multiple pickers bina conflict ke alag-alag aisles/bins mein ek saath pick kar sakte hain.

---

### Scenario 4: Picker Handing Work to Packer
- **Picker (`picker@ops.local`):** Mobile Scan `/picking` par `SO-TRN-2001` ke 10 units pick karke task complete karta hai.
- **Supervisor (`supervisor@ops.local`):** Web `/packing` par **`Materialize Pack Task`** dabata hai (ya `/work` par `pick -> pack` dependency unblock hoti hai).
- **Packer (`picker@ops.local` or second packing operator):** Mobile Scan `/packing` par carton create karke items pack & seal karta hai.

---

### Scenario 5: Packer Handing Shipment to Dispatch
- **Packer:** Carton seal karke LPN generate karta hai.
- **Supervisor (`supervisor@ops.local`):** Web `/dispatch` par Shipment create karke sealed package attach karta hai.
- **Dispatch Operator (`picker@ops.local`):** Web `/dispatch/shipments/:shipmentId` (ya Mobile Scan `/dispatch`) par LPN verify karke **`Confirm Dispatch`** dabata hai.

---

### Scenario 6: Supervisor Reassigning a Blocked Task (`/work`)
- **Employee A (`picker@ops.local`):** Pick karte waqt bin short milne par exception report karta hai, ya shift end ho jaati hai.
- **Supervisor (`supervisor@ops.local`):** Web `/work` kholkar **`Sync Operational Tasks`** dabata hai -> `Employee Workload` tab par capacity/shift dekhkar **`Assign` / `Reassign`** se task Employee B ko transfer karta hai. `work_assignment_history` mein audit log save hota hai.

---

### Scenario 7: Finance Team Processing Billing After Operations
- **Warehouse Team:** Receiving, Putaway, Picking, Packing, Dispatch complete karti hai (har step `billable_events` mein log hota hai).
- **Finance Manager (`finance@ops.local`):** `/billing` par EOD Storage Snapshot capture karke `Prepare Billing Run` chalata hai (`pending_review`).
- **Warehouse Owner (`owner@ops.local`):** Non-self approver ke roop mein Billing Run **`Approve`** aur **`Finalize`** karta hai -> `client@trn.local` ko `/portal` par PDF invoice mil jaata hai.
