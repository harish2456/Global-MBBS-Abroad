-- GLOBAL MBBS ABROAD - Fail-Closed Database & Row Level Security (RLS) Template
-- Use this migration when connecting PostgreSQL / Supabase to store student enquiries.
-- NOTE: Excluded from public web deployment via .vercelignore.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Student Enquiries Table (Zero public read/update/delete access)
CREATE TABLE IF NOT EXISTS public.student_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_name TEXT NOT NULL CHECK (char_length(student_name) BETWEEN 3 AND 100 AND student_name ~ '^[A-Za-z ]+$'),
  phone_number TEXT NOT NULL CHECK (phone_number ~ '^[0-9]{10}$'),
  email TEXT NOT NULL CHECK (char_length(email) BETWEEN 5 AND 254 AND email !~ '\s'),
  preferred_country TEXT DEFAULT '' CHECK (char_length(preferred_country) <= 60),
  neet_status TEXT DEFAULT '' CHECK (char_length(neet_status) <= 60),
  pcb_score TEXT DEFAULT '' CHECK (char_length(pcb_score) <= 100),
  message TEXT DEFAULT '' CHECK (char_length(message) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Admin Roles Table (RBAC)
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'counsellor_admin')),
  mfa_enforced BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Immutable Security & Admin Audit Log Table (NO raw student PII stored here)
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  ip_hash TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Enable Row Level Security (Fail-Closed Default: Deny All)
ALTER TABLE public.student_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_enquiries FORCE ROW LEVEL SECURITY;

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users FORCE ROW LEVEL SECURITY;

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs FORCE ROW LEVEL SECURITY;

-- 5. Revoke ALL direct privileges from anonymous and public roles
REVOKE ALL ON public.student_enquiries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.admin_users FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.security_audit_logs FROM PUBLIC, anon, authenticated;

-- 6. Grant minimal server-side insert only to dedicated service role, and admin-verified access only
-- Public / anon users can NEVER SELECT, UPDATE, or DELETE student_enquiries.
CREATE POLICY "admin_only_select_enquiries"
  ON public.student_enquiries
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users au
      WHERE au.user_id = auth.uid()
        AND au.role IN ('super_admin', 'counsellor_admin')
        AND au.mfa_enforced = TRUE
    )
  );

CREATE POLICY "super_admin_only_update_enquiries"
  ON public.student_enquiries
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users au
      WHERE au.user_id = auth.uid()
        AND au.role = 'super_admin'
        AND au.mfa_enforced = TRUE
    )
  );

CREATE POLICY "super_admin_only_delete_enquiries"
  ON public.student_enquiries
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users au
      WHERE au.user_id = auth.uid()
        AND au.role = 'super_admin'
        AND au.mfa_enforced = TRUE
    )
  );

CREATE POLICY "admin_only_read_audit_logs"
  ON public.security_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users au
      WHERE au.user_id = auth.uid()
        AND au.role = 'super_admin'
    )
  );
