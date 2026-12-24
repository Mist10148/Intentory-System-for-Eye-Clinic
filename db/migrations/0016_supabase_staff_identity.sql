ALTER TABLE ops.staff DROP CONSTRAINT staff_provider_check;
ALTER TABLE ops.staff ADD CONSTRAINT staff_provider_check CHECK (provider IN ('demo', 'cognito', 'supabase'));
