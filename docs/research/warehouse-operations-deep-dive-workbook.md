# WAREHOUSE OPERATIONS DEEP-DIVE WORKBOOK
## R&D v1.0 — Operational Discovery & Process Validation

**Product:** Warehouse & Logistics Operations Platform  
**Document status:** Research in Progress  
**Linked document:** Master PRD & R&D Kit v0.1  
**Purpose:** Discover, validate, and document the real operational behaviour of warehouses before finalising product requirements.

---

# 1. HOW TO USE THIS WORKBOOK

This workbook is not a feature checklist.

It is a structured investigation of how warehouses actually operate, how their systems record work, where failures occur, and where meaningful business value can be created.

For every process:

1. Understand the physical operation.
2. Identify the people involved.
3. Document the current system or manual method.
4. Map the normal workflow.
5. Identify alternative workflows.
6. Record exceptions and recovery.
7. Understand inventory and financial consequences.
8. Identify system dependencies.
9. Validate the process with real operators.
10. Convert validated findings into product requirements.

## Research evidence labels

Use these labels throughout the workbook:

- **SOURCE VERIFIED:** Supported by a credible published source.
- **FIELD VERIFIED:** Confirmed through a warehouse visit, interview, or operational demonstration.
- **OBSERVED:** Seen directly but not yet independently validated.
- **HYPOTHESIS:** Proposed explanation or potential opportunity.
- **OPEN QUESTION:** Requires further investigation.
- **DECISION:** Approved product or architecture decision.

Never mark a hypothesis as a verified requirement.

---

# 2. WAREHOUSE PROFILE WORKSHEET

Before investigating workflows, understand the type of warehouse being studied.

## Warehouse Profile

| Field | Research Entry |
|---|---|
| Warehouse name / reference | |
| Warehouse type | |
| Industry | |
| Country and region | |
| Operating model | |
| Number of warehouses | |
| Approximate floor area | |
| Storage capacity | |
| Number of active SKUs | |
| Number of clients | |
| Average daily inbound | |
| Average daily outbound | |
| Peak daily volume | |
| Number of workers per shift | |
| Operating hours | |
| Inventory ownership model | |
| Existing WMS / ERP | |
| Other operational tools | |
| Barcode / RFID usage | |
| Hardware and equipment | |
| Connectivity conditions | |
| Research contact | |
| Research date | |

## Warehouse Type Classification

Investigate which operating model applies:

- Single-company warehouse
- Third-party logistics warehouse (3PL)
- Multi-client fulfilment warehouse
- E-commerce fulfilment centre
- Retail distribution centre
- Manufacturing warehouse
- Cold storage
- Pharmaceutical or regulated warehouse
- Food and perishable goods warehouse
- Bulk or commodity warehouse
- Cross-docking facility
- Small distributor or trader warehouse
- Hybrid warehouse

Do not assume that a workflow suitable for one warehouse type is suitable for all.

---

# 3. MASTER PROCESS REGISTER

Use this register to track research coverage.

| ID | Process | Research Status | Priority | Evidence |
|---|---|---|---|---|
| WH-01 | Warehouse setup and layout | Implementation Complete — PostgreSQL Verification Pending | Critical | [wh-01-domain-research.md](wh-01/wh-01-domain-research.md), [wh-01-schema-and-migration-plan.md](wh-01/wh-01-schema-and-migration-plan.md) |
| WH-02 | Client and contract setup | Implementation Complete — PostgreSQL Verification Pending | Critical | [wh-02-domain-research.md](wh-02/wh-02-domain-research.md), [wh-02-schema-and-migration-plan.md](wh-02/wh-02-schema-and-migration-plan.md) |
| WH-03 | Product and SKU master | Research Ready for Review | Critical | [wh-03-domain-research.md](wh-03/wh-03-domain-research.md) |
| WH-04 | Inbound planning | Not Started | Critical | |
| WH-05 | Gate and yard management | Not Started | High | |
| WH-06 | Receiving | Not Started | Critical | |
| WH-07 | Quality inspection | Not Started | High | |
| WH-08 | Put-away | Not Started | Critical | |
| WH-09 | Storage and occupancy | Not Started | Critical | |
| WH-10 | Internal movements | Not Started | High | |
| WH-11 | Replenishment | Not Started | High | |
| WH-12 | Inventory control | Not Started | Critical | |
| WH-13 | Order intake and allocation | Not Started | Critical | |
| WH-14 | Picking | Not Started | Critical | |
| WH-15 | Consolidation | Not Started | High | |
| WH-16 | Packing | Not Started | Critical | |
| WH-17 | Shipping and dispatch | Not Started | Critical | |
| WH-18 | Transport and delivery | Not Started | High | |
| WH-19 | Returns and reverse logistics | Not Started | High | |
| WH-20 | Billing and financial reconciliation | Not Started | Critical | |
| WH-21 | Labour and shift management | Not Started | High | |
| WH-22 | Equipment and maintenance | Not Started | Medium | |
| WH-23 | Client reporting | Not Started | High | |
| WH-24 | Exception and incident management | Not Started | Critical | |
| WH-25 | System downtime and recovery | Not Started | Critical | |

---

# 4. PROCESS DEEP-DIVE TEMPLATE

Duplicate this section for every process in the Master Process Register.

## Process Identification

- Process ID:
- Process name:
- Warehouse type:
- Research owner:
- Date:
- Evidence source:
- Research status:

## A. Business Purpose

What business outcome does this process achieve?

What would happen if the process did not exist?

Why is the process necessary?

What is the measurable result of completing it?

## B. Trigger

What starts the process?

Examples:

- Supplier shipment arrives.
- Customer order is released.
- Inventory reaches a replenishment threshold.
- A supervisor creates a movement request.
- A carrier reports a return.
- A billing period closes.

## C. Actors

Identify every person or system involved.

| Actor | Responsibility | System Access | Approval Required |
|---|---|---|---|
| | | | |

## D. Inputs

What information or physical goods are required?

- Source document
- Product or SKU
- Quantity
- Location
- Client
- Inventory status
- Handling unit
- Order or shipment
- Equipment
- Worker
- Commercial rule

## E. Physical Workflow

Describe what actually happens on the warehouse floor.

Do not write only the system's ideal workflow.

Record:

- Physical movement
- Worker activity
- Equipment used
- Documents used
- Scanning activity
- Waiting time
- Handoffs
- Manual work
- Safety considerations

## F. System Workflow

Describe how the software should represent the operation.

- Record created
- Validation performed
- Task generated
- Task assigned
- Status changed
- Inventory affected
- Notification generated
- Approval requested
- Transaction completed
- Audit record created

## G. State Transitions

| Current State | Action | Next State | Actor | Validation |
|---|---|---|---|---|
| | | | | |

## H. Inventory Impact

Does this process:

- Create inventory?
- Change inventory status?
- Move inventory?
- Reserve inventory?
- Consume inventory?
- Release inventory?
- Change ownership?
- Change quantity?
- Change location?
- Affect availability?

Document the exact transaction.

## I. Financial Impact

Does this process create or influence:

- Storage charges?
- Handling charges?
- Labour cost?
- Equipment cost?
- Transport cost?
- Packaging cost?
- Client billing?
- Inventory loss?
- Service-level penalties?

Identify the source of every financial calculation.

## J. Dependencies

What must happen before this process?

What must happen after it?

Which processes can occur simultaneously?

Which processes must be blocked?

## K. Exceptions

Document every known exception.

| Exception | Detection | Immediate Action | Recovery | Approval | Financial Impact |
|---|---|---|---|---|---|
| | | | | | |

## L. Current Pain Points

- Time wasted:
- Manual work:
- Frequent errors:
- Communication gaps:
- Cost leakage:
- System limitations:
- Worker frustration:
- Customer impact:

## M. Product Opportunity

- Problem worth solving:
- Proposed capability:
- Evidence:
- Expected benefit:
- Risk:
- Validation required:

## N. Acceptance Criteria

Define what must be true for the future system to handle this process correctly.

---

# 5. INBOUND OPERATIONS DEEP-DIVE

## 5.1 Inbound Planning

Research:

- Who creates the inbound request?
- Is a purchase order available?
- Is an ASN available?
- Can goods arrive without advance notice?
- How are appointments scheduled?
- How is warehouse capacity checked?
- How are labour and docks planned?
- Can a shipment be partially expected?
- Can multiple purchase orders arrive in one vehicle?
- Can one purchase order arrive across multiple vehicles?

## 5.2 Gate and Yard

Research:

- How is a vehicle identified?
- How are drivers verified?
- How are arrival times recorded?
- Is there a waiting queue?
- How is a dock assigned?
- Can vehicles change docks?
- How are late arrivals handled?
- How are gate-in and gate-out records reconciled?

## 5.3 Receiving

Research:

- Is receiving performed against PO, ASN, transfer, return, or manual reference?
- Is quantity counted by unit, carton, pallet, or weight?
- Is barcode scanning used?
- How are short and excess quantities handled?
- How are damaged goods recorded?
- Can receiving be partially completed?
- Who approves discrepancies?
- When does stock become visible?
- When does stock become available for allocation?

## 5.4 Quality Inspection

Research:

- Which products require inspection?
- Is inspection mandatory or sampled?
- What criteria are checked?
- Can inspection happen during receiving?
- Can inspection happen after receiving?
- How are rejected goods stored?
- Who releases quarantined goods?
- Can inspection results affect billing?

## 5.5 Put-Away

Research:

- Who decides the storage location?
- Is location assignment manual or system-directed?
- Are there product-location restrictions?
- Are capacity and weight limits enforced?
- Can put-away be split?
- Can a worker reject a suggested location?
- How is failed put-away handled?
- Does put-away completion affect inventory availability?

---

# 6. INVENTORY AND STORAGE DEEP-DIVE

## 6.1 Inventory Identity

Investigate how inventory is identified by:

- SKU
- Client ownership
- Warehouse
- Location
- Lot
- Serial number
- Expiry date
- Handling unit
- Condition
- Reservation
- Inventory status

Determine which dimensions are mandatory for each warehouse type.

## 6.2 Inventory Availability

Research the difference between:

- Physical stock
- Received stock
- Inspected stock
- Available stock
- Reserved stock
- Allocated stock
- Picked stock
- Damaged stock
- Quarantined stock
- In-transit stock

Do not assume that physical quantity equals sellable or allocatable quantity.

## 6.3 Storage and Occupancy

Research:

- How is capacity measured?
- Is capacity based on pallet positions, bins, volume, weight, or floor area?
- Are storage restrictions enforced?
- Is occupancy updated in real time?
- Can a location be overfilled?
- How are blocked locations handled?
- How is inventory ageing tracked?
- How is storage rent calculated?

## 6.4 Internal Movement

Research:

- Who can move inventory?
- Is a movement task required?
- Is source scanning mandatory?
- Is destination scanning mandatory?
- Can movement be partial?
- Can movement occur during picking?
- How are incorrect movements reversed?
- Is a reason code required?

## 6.5 Replenishment

Research:

- What triggers replenishment?
- Is it demand-based, threshold-based, or scheduled?
- How is the source location selected?
- How is the destination selected?
- Can replenishment interrupt picking?
- How are urgent replenishment requests prioritised?
- What happens if reserve stock is insufficient?

## 6.6 Inventory Counting

Research:

- Cycle count frequency
- ABC classification
- Blind count
- Recount
- Count approval
- Variance investigation
- Adjustment permissions
- Count during active operations
- Reconciliation after count

---

# 7. OUTBOUND OPERATIONS DEEP-DIVE

## 7.1 Order Intake

Research:

- Which system creates orders?
- What information is required?
- How are duplicate orders detected?
- How are cancellations handled?
- Can orders be modified after release?
- How are urgent orders prioritised?
- How are backorders represented?

## 7.2 Allocation and Reservation

Research:

- How is inventory selected?
- Which inventory states are eligible?
- Are FEFO, FIFO, or other rules required?
- Can orders be partially allocated?
- Can inventory be reserved across warehouses?
- What happens when stock changes during allocation?
- How are reservations released?

## 7.3 Picking

Research:

- Single-order picking
- Batch picking
- Zone picking
- Wave picking
- Cluster picking
- Pick-and-pass
- Pick-to-cart
- Pick-to-light, where applicable

Investigate:

- How are pick tasks generated?
- How are workers assigned?
- How is the route determined?
- How are short picks handled?
- What happens when the SKU is wrong?
- What happens when stock is physically missing?
- Can a task be paused or reassigned?
- How is pick completion verified?

## 7.4 Consolidation and Packing

Research:

- Where are picked items consolidated?
- How are orders separated?
- How is packing material selected?
- Are dimensions and weight captured?
- How are labels generated?
- How are packing discrepancies handled?
- Can packed orders be reopened?
- How are packaging costs recorded?

## 7.5 Dispatch and Shipping

Research:

- How are shipments created?
- How are carriers selected?
- How are rates retrieved?
- How is staging organised?
- How are docks assigned?
- How is loading verified?
- How are manifests generated?
- How is handover confirmed?
- What happens when a vehicle is delayed?
- How is dispatch reconciled?

---

# 8. RETURNS AND REVERSE LOGISTICS

Research the complete return lifecycle.

- Return request
- Return authorisation
- Carrier return
- Gate entry
- Return receiving
- Quantity verification
- Product inspection
- Product grading
- Restock decision
- Quarantine
- Repair
- Disposal
- Supplier return
- Refund or replacement coordination
- Return shipping cost
- Return closure

Critical questions:

- Who owns returned inventory?
- When does returned stock become available?
- Who pays for return handling?
- Can returned goods be mixed with sellable stock?
- How are missing or damaged return items reconciled?

---

# 9. WAREHOUSE FINANCIAL RESEARCH

## 9.1 Storage Billing

Investigate:

- Billing unit
- Rate
- Start event
- End event
- Free period
- Grace period
- Minimum charge
- Partial-period policy
- Client-specific rate
- Contract expiry
- Rate revision
- Dispute process

Example research scenario:

A client stores 120 cartons for 10 days.

Determine:

- What unit is billed?
- What is the rate?
- When does billing begin?
- Is the first day chargeable?
- Are weekends chargeable?
- Is billing daily or monthly?
- Does the client have free storage days?
- What happens if cartons are removed at different times?

Do not calculate a final charge until the commercial rules are verified.

## 9.2 Handling Billing

Investigate chargeable events:

- Inbound unloading
- Receiving
- Put-away
- Replenishment
- Picking
- Packing
- Labelling
- Dispatch
- Returns
- Special handling

Determine whether charges are based on:

- Units
- Cartons
- Pallets
- Orders
- Activities
- Labour time
- Contract-defined combinations

## 9.3 Delivery Cost Comparison

Compare third-party and self-delivery.

### Third-Party Cost

- Base freight
- Fuel surcharge
- Weight surcharge
- COD charge
- Remote-area charge
- RTO charge
- Failed-delivery charge
- Additional handling
- Invoice variance

### Self-Delivery Cost

- Driver wages
- Fuel
- Vehicle lease or depreciation
- Maintenance
- Insurance
- Route distance
- Capacity utilisation
- Return journey
- Failed delivery
- Delivery time

The comparison must use the same shipment, service level, geography, and time period.

## 9.4 Financial Research Output

For every financial rule, document:

- Rule ID
- Business owner
- Source contract
- Calculation method
- Billing unit
- Effective date
- Exceptions
- Rounding policy
- Audit requirements
- Reconciliation method
- Validation example

---

# 10. CONCURRENT OPERATIONS WORKSHEET

Warehouses do not operate as a simple sequence of screens.

Research how processes interact while other work is in progress.

| Scenario | Concurrent Process | Conflict Risk | Required Behaviour |
|---|---|---|---|
| Stock is being received while an order is allocated | Receiving + allocation | Unverified stock allocated | |
| A location is being counted while picking occurs | Counting + picking | Count accuracy | |
| Replenishment starts during a picking wave | Replenishment + picking | Location or quantity conflict | |
| An order is cancelled after picking begins | Picking + cancellation | Unnecessary shipment | |
| Two workers attempt the same task | Task execution | Duplicate work | |
| A shipment is packed while carrier details change | Packing + shipping | Incorrect label | |
| A network connection fails during stock movement | Transaction + offline operation | Uncertain inventory state | |

For each scenario, document:

- What is happening physically?
- What is happening in the system?
- Which transaction has priority?
- Is the operation blocked?
- Is the task paused?
- Can the system safely retry?
- What must be reconciled?
- Who is responsible for recovery?

---

# 11. EXCEPTION CATALOGUE

Create a separate record for every significant exception.

## Exception Record

- Exception ID
- Process ID
- Exception name
- Trigger
- Detection method
- Severity
- Affected inventory
- Affected order or shipment
- Financial impact
- Immediate containment
- Responsible role
- Approval requirement
- Recovery workflow
- Audit requirement
- Prevention opportunity
- Validation evidence

## Initial Exception Inventory

Investigate:

- Unexpected inbound shipment
- Missing purchase order
- Short receiving
- Excess receiving
- Wrong SKU
- Damaged goods
- Missing barcode
- Invalid lot
- Expired product
- Put-away location full
- Blocked location
- Missing inventory during picking
- Short pick
- Wrong pick
- Duplicate order
- Order cancellation after allocation
- Packing discrepancy
- Label failure
- Carrier rejection
- Failed dispatch
- Delivery failure
- Return discrepancy
- Inventory adjustment
- Duplicate integration event
- Database or network interruption

---

# 12. USER AND SYSTEM INTERVIEW GUIDE

## Warehouse Owner / Business Head

- What is the most expensive operational problem?
- Which clients are profitable or unprofitable?
- Which costs are difficult to calculate?
- What prevents warehouse expansion?
- What software is currently used?
- What would justify changing systems?

## Warehouse Manager

- What does a normal shift look like?
- What causes delays?
- Which reports are checked every day?
- Which exceptions require manual intervention?
- Where is the biggest coordination problem?

## Inventory Controller

- How is stock accuracy maintained?
- How are discrepancies investigated?
- Which inventory dimensions matter?
- How often are cycle counts performed?
- What causes inventory to become unavailable?

## Warehouse Operator

- What device is used?
- Which task takes the most time?
- What information is difficult to find?
- What happens when a scan fails?
- What causes repeated mistakes?
- Which screens are used most frequently?

## Finance and Billing Team

- How are clients billed?
- Which charges are calculated manually?
- How are storage days calculated?
- How are rate changes handled?
- How are invoices disputed?
- Which costs are not visible?

## Client or Seller

- How do they see inventory?
- How do they place orders?
- How do they track fulfilment?
- What information is missing?
- How do they dispute stock or billing?

---

# 13. RESEARCH PRIORITISATION

Score each problem from 1 to 5.

| Criterion | Score |
|---|---|
| Financial impact | |
| Frequency | |
| Operational severity | |
| Customer urgency | |
| Willingness to pay | |
| Competitive gap | |
| Implementation feasibility | |
| Data availability | |
| Expansion potential | |

Do not use the total score mechanically.

A problem with high financial impact but no buyer urgency may not be a viable initial product.

A problem with strong demand but poor data availability may require a different approach.

A problem that is already solved well by existing systems may not provide differentiation.

---

# 14. RESEARCH OUTPUTS

Every completed process investigation should produce:

1. Current-state workflow
2. Physical process map
3. System process map
4. State-transition table
5. Actor and permission matrix
6. Inventory impact specification
7. Financial impact specification
8. Exception catalogue
9. Concurrent-process analysis
10. Current pain-point summary
11. Evidence and source references
12. Product opportunity assessment
13. Open questions
14. Validated requirements, if any

---

# 15. COMPLETION CRITERIA

A process is not considered researched merely because its normal flow has been written.

It is ready for product specification only when:

- The business purpose is understood.
- The physical operation is documented.
- The actors are identified.
- Inputs and outputs are known.
- State transitions are defined.
- Inventory impact is understood.
- Financial impact is understood.
- Dependencies are mapped.
- Important exceptions are documented.
- Concurrent behaviour is considered.
- Recovery is defined.
- Evidence is recorded.
- Relevant stakeholders have validated the findings.

---

# 16. FIRST RESEARCH SPRINT

Begin with these five processes because they establish the foundation for most warehouse operations:

1. **Warehouse and Location Setup**
2. **Product and Client Master Data**
3. **Inbound Receiving**
4. **Put-Away and Storage**
5. **Inventory Availability and Control**

Do not investigate every process at equal depth simultaneously.

Complete one process deeply, validate it, and then move to the next.

The objective of this workbook is to replace assumptions with operational understanding and create a reliable bridge between warehouse reality, product requirements, design, engineering, and measurable business value.
