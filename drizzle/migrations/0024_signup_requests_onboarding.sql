-- Signup requests, self-service onboarding, manager permission, and access helpers.
-- Forward-only; idempotent where possible. Does not drop existing objects or reset roles.

-- ─── A. signup_requests ───

CREATE TABLE IF NOT EXISTS public.signup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 320),
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 100),
  status public.request_status NOT NULL DEFAULT 'pending',
  email_verified_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT signup_requests_status_allowed CHECK (status IN ('pending', 'approved', 'rejected'))
);

CREATE UNIQUE INDEX IF NOT EXISTS signup_requests_one_pending_per_email
  ON public.signup_requests (lower(email))
  WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS signup_requests_one_per_user
  ON public.signup_requests (user_id);

CREATE INDEX IF NOT EXISTS signup_requests_status_created
  ON public.signup_requests (status, created_at DESC);

ALTER TABLE public.signup_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "signup requests read scoped" ON public.signup_requests;
CREATE POLICY "signup requests read scoped" ON public.signup_requests
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.can_review_signup_requests(auth.uid())
  );

GRANT SELECT ON public.signup_requests TO authenticated;
GRANT ALL ON public.signup_requests TO service_role;

-- ─── B. Manager permission: can_manage_signup_requests (default false) ───

ALTER TABLE public.manager_permissions
  ADD COLUMN IF NOT EXISTS can_manage_signup_requests boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.manager_can(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mp public.manager_permissions;
BEGIN
  IF auth.uid() IS NOT NULL AND _uid IS DISTINCT FROM auth.uid() THEN
    RETURN false;
  END IF;

  IF NOT public.is_manager(_uid) THEN
    RETURN false;
  END IF;

  SELECT * INTO mp FROM public.manager_permissions WHERE user_id = _uid;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  RETURN CASE _perm
    WHEN 'view_inventory' THEN mp.can_view_inventory
    WHEN 'view_account_details' THEN mp.can_view_account_details
    WHEN 'create_accounts' THEN mp.can_create_accounts
    WHEN 'bulk_create_accounts' THEN mp.can_bulk_create_accounts
    WHEN 'edit_account_fields' THEN mp.can_edit_account_fields
    WHEN 'edit_notes' THEN mp.can_edit_notes
    WHEN 'change_account_status' THEN mp.can_change_account_status
    WHEN 'change_ads_status' THEN mp.can_change_ads_status
    WHEN 'assign_employees' THEN mp.can_assign_employees
    WHEN 'bulk_edit' THEN mp.can_bulk_edit
    WHEN 'view_reports' THEN mp.can_view_reports
    WHEN 'export_data' THEN mp.can_export_data
    WHEN 'reveal_credentials' THEN mp.can_reveal_credentials
    WHEN 'view_activity' THEN mp.can_view_activity
    WHEN 'set_credentials' THEN mp.can_set_credentials
    WHEN 'manage_account_statuses' THEN mp.can_manage_account_statuses
    WHEN 'manage_ads_statuses' THEN mp.can_manage_ads_statuses
    WHEN 'manage_signup_requests' THEN mp.can_manage_signup_requests
    ELSE false
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.manager_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_can(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_manager_permissions(
  _user_id uuid,
  _permissions jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  old_row public.manager_permissions;
  new_row public.manager_permissions;
BEGIN
  IF NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'manager') THEN
    RAISE EXCEPTION 'User is not a manager';
  END IF;

  SELECT * INTO old_row FROM public.manager_permissions WHERE user_id = _user_id;

  INSERT INTO public.manager_permissions (
    user_id,
    can_view_inventory, can_view_account_details, can_create_accounts, can_bulk_create_accounts,
    can_edit_account_fields, can_edit_notes, can_change_account_status, can_change_ads_status,
    can_assign_employees, can_bulk_edit, can_view_reports, can_export_data, can_reveal_credentials,
    can_view_activity, can_set_credentials, can_manage_account_statuses, can_manage_ads_statuses,
    can_manage_signup_requests,
    updated_at, updated_by
  ) VALUES (
    _user_id,
    COALESCE((_permissions->>'can_view_inventory')::boolean, false),
    COALESCE((_permissions->>'can_view_account_details')::boolean, false),
    COALESCE((_permissions->>'can_create_accounts')::boolean, false),
    COALESCE((_permissions->>'can_bulk_create_accounts')::boolean, false),
    COALESCE((_permissions->>'can_edit_account_fields')::boolean, false),
    COALESCE((_permissions->>'can_edit_notes')::boolean, false),
    COALESCE((_permissions->>'can_change_account_status')::boolean, false),
    COALESCE((_permissions->>'can_change_ads_status')::boolean, false),
    COALESCE((_permissions->>'can_assign_employees')::boolean, false),
    COALESCE((_permissions->>'can_bulk_edit')::boolean, false),
    COALESCE((_permissions->>'can_view_reports')::boolean, false),
    COALESCE((_permissions->>'can_export_data')::boolean, false),
    COALESCE((_permissions->>'can_reveal_credentials')::boolean, false),
    COALESCE((_permissions->>'can_view_activity')::boolean, false),
    COALESCE((_permissions->>'can_set_credentials')::boolean, false),
    COALESCE((_permissions->>'can_manage_account_statuses')::boolean, false),
    COALESCE((_permissions->>'can_manage_ads_statuses')::boolean, false),
    COALESCE((_permissions->>'can_manage_signup_requests')::boolean, false),
    now(),
    uid
  )
  ON CONFLICT (user_id) DO UPDATE SET
    can_view_inventory = EXCLUDED.can_view_inventory,
    can_view_account_details = EXCLUDED.can_view_account_details,
    can_create_accounts = EXCLUDED.can_create_accounts,
    can_bulk_create_accounts = EXCLUDED.can_bulk_create_accounts,
    can_edit_account_fields = EXCLUDED.can_edit_account_fields,
    can_edit_notes = EXCLUDED.can_edit_notes,
    can_change_account_status = EXCLUDED.can_change_account_status,
    can_change_ads_status = EXCLUDED.can_change_ads_status,
    can_assign_employees = EXCLUDED.can_assign_employees,
    can_bulk_edit = EXCLUDED.can_bulk_edit,
    can_view_reports = EXCLUDED.can_view_reports,
    can_export_data = EXCLUDED.can_export_data,
    can_reveal_credentials = EXCLUDED.can_reveal_credentials,
    can_view_activity = EXCLUDED.can_view_activity,
    can_set_credentials = EXCLUDED.can_set_credentials,
    can_manage_account_statuses = EXCLUDED.can_manage_account_statuses,
    can_manage_ads_statuses = EXCLUDED.can_manage_ads_statuses,
    can_manage_signup_requests = EXCLUDED.can_manage_signup_requests,
    updated_at = now(),
    updated_by = uid
  RETURNING * INTO new_row;

  INSERT INTO public.security_audit_logs(subject_user_id, field, old_value, new_value, changed_by)
  VALUES (
    _user_id,
    'manager_permissions',
    CASE WHEN old_row IS NULL THEN NULL ELSE row_to_json(old_row)::text END,
    row_to_json(new_row)::text,
    uid
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_manager_permissions(uuid, jsonb) TO authenticated;

-- ─── C. Access helpers ───

CREATE OR REPLACE FUNCTION public.has_app_access(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_role(_uid, 'admin')
    OR public.has_role(_uid, 'manager')
    OR public.has_role(_uid, 'employee');
$$;

REVOKE ALL ON FUNCTION public.has_app_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_app_access(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_review_signup_requests(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_role(_uid, 'admin')
    OR public.manager_can(_uid, 'manage_signup_requests');
$$;

REVOKE ALL ON FUNCTION public.can_review_signup_requests(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_review_signup_requests(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auth_user_email_confirmed(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT u.email_confirmed_at IS NOT NULL FROM auth.users u WHERE u.id = _user_id),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.auth_user_email_confirmed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_email_confirmed(uuid) TO authenticated;

-- ─── D. New user provisioning (self-signup vs admin-created) ───

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  intent text := coalesce(new.raw_user_meta_data->>'signup_intent', '');
  fname text := coalesce(
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'name',
    split_part(new.email, '@', 1)
  );
BEGIN
  INSERT INTO public.profiles(id, full_name, email)
  VALUES (new.id, fname, new.email);

  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin') THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (new.id, 'admin');
  ELSIF intent = 'pending_approval' THEN
    INSERT INTO public.signup_requests(user_id, email, full_name, status, email_verified_at)
    VALUES (
      new.id,
      lower(trim(new.email)),
      fname,
      'pending',
      CASE WHEN new.email_confirmed_at IS NOT NULL THEN new.email_confirmed_at ELSE NULL END
    )
    ON CONFLICT (user_id) DO NOTHING;
  ELSE
    INSERT INTO public.user_roles(user_id, role) VALUES (new.id, 'employee');
  END IF;

  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_signup_request_email_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.email_confirmed_at IS DISTINCT FROM NEW.email_confirmed_at) THEN
    UPDATE public.signup_requests
    SET email_verified_at = NEW.email_confirmed_at, updated_at = now()
    WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_verified ON auth.users;
CREATE TRIGGER on_auth_user_email_verified
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_signup_request_email_verified();

-- ─── E. Signup request RPCs ───

CREATE OR REPLACE FUNCTION public.list_signup_requests_for_reviewer()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  email text,
  full_name text,
  status public.request_status,
  email_verified_at timestamptz,
  email_confirmed boolean,
  created_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid,
  rejection_reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF NOT public.can_review_signup_requests(uid) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT
    sr.id,
    sr.user_id,
    sr.email,
    sr.full_name,
    sr.status,
    sr.email_verified_at,
    public.auth_user_email_confirmed(sr.user_id) AS email_confirmed,
    sr.created_at,
    sr.reviewed_at,
    sr.reviewed_by,
    sr.rejection_reason
  FROM public.signup_requests sr
  ORDER BY sr.created_at DESC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_signup_requests_for_reviewer() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_signup_request()
RETURNS TABLE (
  id uuid,
  status public.request_status,
  email_verified_at timestamptz,
  email_confirmed boolean,
  created_at timestamptz,
  reviewed_at timestamptz,
  rejection_reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN QUERY
  SELECT
    sr.id,
    sr.status,
    sr.email_verified_at,
    public.auth_user_email_confirmed(uid) AS email_confirmed,
    sr.created_at,
    sr.reviewed_at,
    sr.rejection_reason
  FROM public.signup_requests sr
  WHERE sr.user_id = uid
  LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_signup_request() TO authenticated;

CREATE OR REPLACE FUNCTION public.resubmit_signup_request()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  rec public.signup_requests;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF public.has_app_access(uid) THEN
    RAISE EXCEPTION 'You already have application access';
  END IF;

  SELECT * INTO rec FROM public.signup_requests WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No signup request found';
  END IF;
  IF rec.status = 'pending' THEN
    RAISE EXCEPTION 'Request is already pending review';
  END IF;
  IF rec.status = 'approved' THEN
    RAISE EXCEPTION 'Request was already approved';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.signup_requests
    WHERE lower(email) = lower(rec.email) AND status = 'pending' AND user_id <> uid
  ) THEN
    RAISE EXCEPTION 'A pending request already exists for this email';
  END IF;

  UPDATE public.signup_requests
  SET
    status = 'pending',
    reviewed_by = NULL,
    reviewed_at = NULL,
    rejection_reason = NULL,
    updated_at = now()
  WHERE id = rec.id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resubmit_signup_request() TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_signup_request(
  _request_id uuid,
  _decision text,
  _rejection_reason text DEFAULT NULL
)
RETURNS TABLE (outcome text, recipient_email text, recipient_name text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  rec public.signup_requests;
  reason text;
BEGIN
  IF NOT public.can_review_signup_requests(uid) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF _decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  reason := NULLIF(trim(_rejection_reason), '');
  IF reason IS NOT NULL AND char_length(reason) > 1000 THEN
    RAISE EXCEPTION 'Rejection reason too long';
  END IF;

  SELECT * INTO rec FROM public.signup_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Signup request not found';
  END IF;
  IF rec.status <> 'pending' THEN
    RAISE EXCEPTION 'Request is no longer pending';
  END IF;
  IF rec.user_id = uid THEN
    RAISE EXCEPTION 'You cannot review your own signup request';
  END IF;

  IF _decision = 'approve' THEN
    IF NOT public.auth_user_email_confirmed(rec.user_id) THEN
      RAISE EXCEPTION 'Email must be verified before approval';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.user_roles WHERE user_id = rec.user_id AND role = 'employee'
    ) THEN
      INSERT INTO public.user_roles(user_id, role) VALUES (rec.user_id, 'employee');
    END IF;

    UPDATE public.signup_requests
    SET
      status = 'approved',
      reviewed_by = uid,
      reviewed_at = now(),
      rejection_reason = NULL,
      email_verified_at = COALESCE(rec.email_verified_at, now()),
      updated_at = now()
    WHERE id = rec.id;

    outcome := 'approved';
  ELSE
    UPDATE public.signup_requests
    SET
      status = 'rejected',
      reviewed_by = uid,
      reviewed_at = now(),
      rejection_reason = reason,
      updated_at = now()
    WHERE id = rec.id;

    outcome := 'rejected';
  END IF;

  recipient_email := rec.email;
  recipient_name := rec.full_name;
  RETURN NEXT;
END;
$$;

GRANT EXECUTE ON FUNCTION public.decide_signup_request(uuid, text, text) TO authenticated;
