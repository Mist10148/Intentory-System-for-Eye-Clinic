-- The clinic uses three roles: owner, counter staff and optometrist.
-- Stock, dispensing and branch manager grants become counter staff grants at the same branch.
-- Approvals that managers held now belong to the owner.
LOCK TABLE ops.memberships IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO ops.memberships (staff_id,branch_id,role)
  SELECT DISTINCT staff_id,branch_id,'counter' FROM ops.memberships WHERE role IN ('stock','dispensing','manager')
  ON CONFLICT DO NOTHING;
DELETE FROM ops.memberships WHERE role IN ('stock','dispensing','manager');
ALTER TABLE ops.memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE ops.memberships ADD CONSTRAINT memberships_role_check CHECK (role IN ('counter','optometrist'));
