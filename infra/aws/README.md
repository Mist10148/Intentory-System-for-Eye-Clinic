# AWS deployment runbook

These files prepare the Phase 0 deployment. Cloud provisioning and account approval are separate pilot work. Use a synthetic database and isolated AWS environment for the first deployment.

## Required AWS inputs

- Choose account, region and budget with the clinic. Establish a VPC with at least two private database subnets in different Availability Zones, private ECS subnets, and a public HTTPS application load balancer. Private ECS tasks need routing or VPC endpoints for ECR, S3 image layers, CloudWatch Logs and Secrets Manager.
- Create the ECS cluster, ECR repository, an ACM certificate and HTTPS listener, and an IP target group on HTTP port 3000. Associate the target group with an HTTPS listener rule for the API hostname. Configure the target group's check as `GET /api/health/ready` with success code 200. Limit the ECS task security group ingress on port 3000 to the load balancer security group.
- Create an ECS task execution role trusted by ECS tasks. Give it permissions for ECR image retrieval, CloudWatch Logs and retrieval of the two named database secrets. Add KMS decrypt permission only if the chosen secret key requires it. Keep operator access to task launch and role pass scoped.
- Create an Amplify Hosting app for the repository. Reserve the exact HTTPS frontend origin and an HTTPS API hostname. Protect pilot access as appropriate for a synthetic environment.
- Configure an invite-only Cognito user pool, managed-login domain and public app client with authorization code + PKCE and the `openid` scope. Register the Amplify root URL with trailing slash for both callback and logout. Pass the pool ID and client ID to the API stack. See the [Cognito authorization endpoint](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html).

## Sequence

1. Build the image with `docker build --platform linux/amd64 -t optical-api:phase0 .` and publish the versioned image to ECR. Prefer its immutable digest for the API stack.
2. Deploy [database.yml](database.yml) with the chosen VPC, private DB subnets and the API security group. Read the endpoint and admin secret ARN from stack outputs. Allow the authorized database operator a private administration path.
3. Connect to PostgreSQL over verified TLS as the database administrator through that private path. Create a dedicated migration role with the rights to create and own the schema in the optical database, and a separate runtime login. Store each password-bearing PostgreSQL URL as a plain Secrets Manager secret string for the task definitions. URL-encode special characters and omit SSL flags. The image uses the Amazon RDS CA bundle and verifies TLS.
4. Deploy [api.yml](api.yml) at desired count zero using the versioned image, scoped execution role, secret ARNs and network inputs. Launch its migration task once in the same private subnets and task security group, with public IP disabled. Inspect its exit code and logs. The image excludes the development fixture and does not seed cloud databases.
5. As the database operator grant the runtime role the privileges below after migrations run. Create staff identity mappings in `ops.staff` with `provider='cognito'` and the user's Cognito `sub`. Set `owner=true` only for an approved owner. The owner assigns branch roles to active staff through Staff access.

   ```sql
   GRANT CONNECT ON DATABASE optical TO optical_runtime;
   GRANT USAGE ON SCHEMA ops TO optical_runtime;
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
   GRANT UPDATE (capacity) ON ops.appointment_slots TO optical_runtime;
   GRANT SELECT, INSERT ON ops.checkout_prices, ops.counter_shifts,
     ops.offline_leases, ops.retail_sales, ops.retail_sale_lines, ops.retail_cash_payments,
     ops.offline_counts, ops.count_reviews, ops.offline_commands, ops.offline_resolutions TO optical_runtime;
   GRANT UPDATE (unit_price) ON ops.checkout_prices TO optical_runtime;
   GRANT UPDATE (closed_at, cash_count, expected_cash, close_summary) ON ops.counter_shifts TO optical_runtime;
   GRANT UPDATE (revoked_at) ON ops.offline_leases TO optical_runtime;
   GRANT SELECT, INSERT ON ops.counter_policies, ops.billing_accounts, ops.counter_sales,
     ops.counter_sale_lines, ops.counter_payment_events, ops.counter_sale_corrections,
     ops.counter_stock_returns, ops.legacy_cash_refunds, ops.optical_jobs,
     ops.optical_job_components, ops.optical_job_events, ops.shift_reviews TO optical_runtime;
   GRANT SELECT ON ops.counter_posted_payments TO optical_runtime;
   GRANT UPDATE ON ops.counter_policies TO optical_runtime;
   GRANT UPDATE (status, version, at_lab_at, ready_at) ON ops.optical_jobs TO optical_runtime;
   GRANT UPDATE (issue_id) ON ops.optical_job_components TO optical_runtime;
   GRANT INSERT ON ops.reservations TO optical_runtime;
   GRANT UPDATE (released_at) ON ops.reservations TO optical_runtime;
   ```

   Keep ownership and schema modification with the migration role. Adjust default connectivity grants to the clinic's approved least-privilege model.
6. Update the API stack desired count to one. Confirm the ECS task reaches steady state and the load balancer reports the ready route as healthy. Set the API hostname DNS to the load balancer and verify external HTTPS. The live and ready endpoints expose service status only.
7. Use [amplify.yml](../../amplify.yml) at the repository root. Set `VITE_API_ORIGIN` to the exact HTTPS API origin without a trailing slash. Set `VITE_COGNITO_ISSUER` to the Cognito user pool issuer, `VITE_COGNITO_CLIENT_ID` to the same public app client ID, and `VITE_COGNITO_LOGIN_DOMAIN` to the Cognito managed-login origin for hosted sign-out. Use SPA rewrites for the staff and public routes, including `/checkout`, `/stock-counts`, `/sync`, `/prices`, `/jobs`, `/sales`, `/shifts` and `/counter-settings`. Serve `/offline-worker.js`, the manifest, icons and bundled assets directly. Verify sign-in, sign-out, grant enforcement and public booking privacy on the deployed Amplify origin before accepting real records.
8. Record the image digest and commit deployed, log group, RDS backup configuration, cost alarms, API health evidence, and recovery contacts. Roll forward with a migration reviewed for backward compatibility. Roll back the API by restoring the previous image digest only if database compatibility still holds. Use a separate instance for RDS restore rehearsal.

An authorized database operator can give a clinician who also owns the clinic an explicit optometrist membership. The owner flag alone only grants clinic administration. Set verified issuer licenses under **Clinical settings**. Restrict raw clinical document access to the application runtime and its authorized routes, and verify that private backups restore both document metadata and bytes. Confirm production retention, file review, recall provider, and public booking abuse controls with clinic operations before launch.

After the clinic approves its outage and cash procedures, set `WalkInCashEnabled` and `OfflineOperationsEnabled` on the API stack for the pilot. Both default to false. Use managed device profiles for shared tablets, configure branch prices and staff roles, and run [the offline walkthrough](../../docs/OFFLINE-SYNC.md#local-walkthrough) against the approved HTTPS pilot before enrolling production devices.

Set `Phase4CounterEnabled` after the clinic approves payment handling, counter policy, lab permissions and reconciliation. It defaults to false and uses shifts opened through `WalkInCashEnabled`. Follow the [Phase 4 walkthrough](../../docs/PHASE-4.md) before accepting live payments. Keep the API logs under restricted operational access.

## AWS references

- [Amplify build settings](https://docs.aws.amazon.com/amplify/latest/userguide/build-settings.html) and [SPA rewrite examples](https://docs.aws.amazon.com/amplify/hosting/userguide/redirect-rewrite-examples.html).
- [Fargate tasks](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html) and [Secrets Manager environment injection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html).
- [RDS PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_PostgreSQL.html), [RDS TLS certificates](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html) and [point-in-time restore](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html).
