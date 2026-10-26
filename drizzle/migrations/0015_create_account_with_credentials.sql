-- Atomic new-account create with encrypted credentials (username + required password, optional 2FA).
-- Uses extensions.pgcrypto and default catalogue slugs when present (working / not-running).

CREATE OR REPLACE FUNCTION public.create_ig_account_with_credentials(
  _username text,
  _password text,
  _two_factor text DEFAULT NULL,
  _employee_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  k text;
  code text;
  acc_id uuid;
  st_acc uuid;
  st_ads uuid;
  uname text;
  n bigint;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT (
    public.has_role(uid, 'admin')
    OR (public.has_role(uid, 'manager') AND public.manager_can(uid, 'create_accounts'))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  uname := trim(both '@' from _username);
  IF char_length(uname) > 30 OR uname !~ '^[a-zA-Z0-9._]+$' THEN
    RAISE EXCEPTION 'Invalid Instagram username';
  END IF;
  IF _password IS NULL OR length(trim(_password)) = 0 THEN
    RAISE EXCEPTION 'Password is required';
  END IF;

  SELECT COALESCE(MAX((substring(internal_id FROM 4))::bigint), 1000) + 1 INTO n FROM public.ig_accounts;
  code := 'IG-' || lpad(n::text, 4, '0');

  SELECT s.id INTO st_acc
  FROM public.account_statuses s
  WHERE s.is_active AND s.slug = 'working'
  ORDER BY s.sort_order
  LIMIT 1;
  IF st_acc IS NULL THEN
    SELECT s.id INTO st_acc
    FROM public.account_statuses s
    WHERE s.is_active
    ORDER BY s.sort_order, s.created_at
    LIMIT 1;
  END IF;

  SELECT s.id INTO st_ads
  FROM public.ads_statuses s
  WHERE s.is_active AND s.slug = 'not-running'
  ORDER BY s.sort_order
  LIMIT 1;
  IF st_ads IS NULL THEN
    SELECT s.id INTO st_ads
    FROM public.ads_statuses s
    WHERE s.is_active
    ORDER BY s.sort_order, s.created_at
    LIMIT 1;
  END IF;

  INSERT INTO public.ig_accounts (
    internal_id,
    username,
    profile_url,
    employee_id,
    account_status_id,
    ads_status_id
  ) VALUES (
    code,
    uname,
    'https://instagram.com/' || uname,
    _employee_id,
    st_acc,
    st_ads
  )
  RETURNING id INTO acc_id;

  k := public.dencore_credentials_key();
  INSERT INTO public.account_credentials (account_id, password_enc, twofa_enc, updated_by, updated_at)
  VALUES (
    acc_id,
    extensions.pgp_sym_encrypt(_password, k),
    CASE
      WHEN _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0
        THEN extensions.pgp_sym_encrypt(_two_factor, k)
      ELSE NULL
    END,
    uid,
    now()
  );

  INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
  VALUES (acc_id, 'password', NULL, 'updated', uid);
  IF _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0 THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (acc_id, 'two_factor', NULL, 'updated', uid);
  END IF;

  RETURN acc_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_ig_account_with_credentials(text, text, text, uuid) TO authenticated;
