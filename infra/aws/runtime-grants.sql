GRANT USAGE ON SCHEMA ops TO optical_runtime;
GRANT SELECT, INSERT ON ops.access_requests TO optical_runtime;
GRANT UPDATE (status, decided_by, decided_at) ON ops.access_requests TO optical_runtime;
GRANT INSERT (provider, subject, name) ON ops.staff TO optical_runtime;
GRANT SELECT ON ops.branches, ops.staff, ops.memberships, ops.products,
  ops.stock_positions, ops.reservations, ops.movements, ops.position_balances,
  ops.adjustment_requests TO optical_runtime;
GRANT INSERT, UPDATE ON ops.branches, ops.products, ops.stock_positions,
  ops.adjustment_requests TO optical_runtime;
GRANT INSERT, DELETE ON ops.memberships TO optical_runtime;
GRANT INSERT ON ops.movements TO optical_runtime;
GRANT SELECT, INSERT ON ops.suppliers, ops.reorder_defaults, ops.purchase_orders,
  ops.purchase_lines, ops.purchase_receipts, ops.purchase_receipt_lines, ops.supplier_bills,
  ops.supplier_payments, ops.transfers, ops.transfer_lines, ops.transfer_events,
  ops.transfer_event_lines, ops.procurement_requests TO optical_runtime;
GRANT UPDATE ON ops.suppliers, ops.reorder_defaults TO optical_runtime;
GRANT UPDATE (version) ON ops.purchase_orders TO optical_runtime;
GRANT UPDATE (status, version) ON ops.transfers TO optical_runtime;
GRANT UPDATE (result) ON ops.procurement_requests TO optical_runtime;
GRANT SELECT, INSERT ON ops.patients, ops.patient_grants, ops.patient_audit,
  ops.patient_consents, ops.patient_relationships, ops.clinical_issuers,
  ops.diagnoses, ops.clinical_settings, ops.encounters, ops.encounter_versions,
  ops.prescriptions, ops.dispensing_handoffs, ops.clinical_documents,
  ops.recalls, ops.recall_events, ops.appointment_slots, ops.appointments TO optical_runtime;
GRANT UPDATE ON ops.patients, ops.patient_grants, ops.patient_relationships,
  ops.clinical_issuers, ops.diagnoses, ops.clinical_settings TO optical_runtime;
GRANT UPDATE (status, version, visit_date) ON ops.encounters TO optical_runtime;
GRANT UPDATE (status) ON ops.recalls TO optical_runtime;
GRANT UPDATE (capacity, closed_at) ON ops.appointment_slots TO optical_runtime;
GRANT UPDATE (cancelled_at, cancelled_by, cancel_reason) ON ops.appointments TO optical_runtime;
GRANT SELECT, INSERT, DELETE ON ops.exam_drafts TO optical_runtime;
GRANT SELECT, INSERT ON ops.checkout_prices, ops.counter_shifts,
  ops.offline_leases, ops.retail_sales, ops.retail_sale_lines, ops.retail_cash_payments,
  ops.offline_counts, ops.count_reviews, ops.offline_commands, ops.offline_resolutions TO optical_runtime;
GRANT UPDATE (unit_price) ON ops.checkout_prices TO optical_runtime;
GRANT UPDATE (closed_at, cash_count, expected_cash, close_summary) ON ops.counter_shifts TO optical_runtime;
GRANT UPDATE (revoked_at) ON ops.offline_leases TO optical_runtime;
GRANT SELECT, INSERT ON ops.counter_policies, ops.tax_rates, ops.billing_accounts, ops.counter_sales,
  ops.counter_sale_lines, ops.counter_payment_events, ops.counter_sale_corrections,
  ops.counter_stock_returns, ops.legacy_cash_refunds, ops.optical_jobs,
  ops.optical_job_components, ops.optical_job_events, ops.shift_reviews TO optical_runtime;
GRANT SELECT ON ops.counter_posted_payments TO optical_runtime;
GRANT UPDATE ON ops.counter_policies TO optical_runtime;
GRANT UPDATE (status, version, at_lab_at, ready_at) ON ops.optical_jobs TO optical_runtime;
GRANT UPDATE (issue_id) ON ops.optical_job_components TO optical_runtime;
GRANT INSERT ON ops.reservations TO optical_runtime;
GRANT UPDATE (released_at) ON ops.reservations TO optical_runtime;
GRANT SELECT ON ops.report_sales, ops.report_sale_events, ops.staff_record_flags TO optical_runtime;
GRANT SELECT, INSERT ON ops.staff_records, ops.staff_identifiers, ops.staff_documents,
  ops.staff_contributions, ops.staff_attendance, ops.staff_leave_balances, ops.staff_notes,
  ops.sales_targets, ops.commission_rules, ops.owner_alert_incidents,
  ops.owner_alerts, ops.report_snapshots TO optical_runtime;
GRANT INSERT ON ops.staff_identifier_audit, ops.report_export_events TO optical_runtime;
GRANT UPDATE (branch_id, employee_no, staff_id, profile, version) ON ops.staff_records TO optical_runtime;
GRANT UPDATE (value, sealed, last_four, key_version), DELETE ON ops.staff_identifiers TO optical_runtime;
GRANT UPDATE (actor_id, paid, reference, paid_on) ON ops.staff_contributions TO optical_runtime;
GRANT UPDATE (actor_id, schedule, status, time_in, time_out, corrected_by, reason) ON ops.staff_attendance TO optical_runtime;
GRANT UPDATE (branch_id, actor_id, minutes) ON ops.staff_leave_balances TO optical_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ops.staff_schedules TO optical_runtime;
GRANT SELECT, INSERT ON ops.staff_clock_events TO optical_runtime;
GRANT UPDATE (target, actor_id, updated_at) ON ops.sales_targets TO optical_runtime;
GRANT UPDATE (active, episode) ON ops.owner_alert_incidents TO optical_runtime;
GRANT UPDATE (email_id, seen_at) ON ops.owner_alerts TO optical_runtime;
GRANT SELECT, INSERT, UPDATE ON ops.alert_settings, ops.alert_emails TO optical_runtime;
GRANT SELECT, INSERT ON ops.alert_email_attempts TO optical_runtime;
GRANT DELETE ON ops.report_snapshots TO optical_runtime;
GRANT SELECT, INSERT ON ops.audit_log TO optical_runtime;
GRANT SELECT, INSERT ON ops.request_keys TO optical_runtime;
GRANT SELECT, INSERT ON ops.import_batches, ops.import_rows TO optical_runtime;
GRANT UPDATE (undone_at, undone_by) ON ops.import_batches TO optical_runtime;
GRANT UPDATE (undone_at) ON ops.import_rows TO optical_runtime;
GRANT EXECUTE ON FUNCTION ops.undo_import_row(uuid,integer) TO optical_runtime;
