---
name: optical-inventory
description: Apply the optical mini-ERP stock rules when implementing or reviewing catalogs, adjustments, supplier receipts, branch transfers, reservations, and ledger postings.
---

# Optical inventory

Read the [inventory requirements](../../../docs/PRD.md) and the [stock transaction rules](../../../docs/ARCHITECTURE.md#inventory-and-transactions).

1. Identify the affected branch and SKU, authorized actor, source document and action. Determine whether the action is a draft, a reservation or a posted movement.
2. Trace on-hand and available stock before and after the operation. Dispatch reduces source on-hand, receipt increases destination on-hand, and a reservation reduces available without reducing on-hand.
3. Recheck availability and document state at posting. For a duplicate submit, stale state or two concurrent requests on the same SKU, verify that only business-valid postings survive and return a recoverable outcome.
   For reconnect replay, use the [offline posting rules](../../../docs/V1-OPERATIONS.md#offline-posting-design) and confirm stock issues only for reconciled server posts.
4. Verify the item detail, stock matrix, reorder queue and ledger reflect the posting. Corrections reference the original transaction and preserve its history.
5. For a new transition, update the requirement and owning phase task with a before/after example, including one relevant failure path.
