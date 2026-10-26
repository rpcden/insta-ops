-- Fix: pgp_sym_encrypt/decrypt not found when pgcrypto lives in the extensions schema (Supabase default).
-- Qualify calls only; same algorithms, key resolution, auth, and stored bytea format.

CREATE OR REPLACE FUNCTION public.set_account_credentials(
  _account_id uuid,
  _password text DEFAULT NULL,
  _two_factor text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  k text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF public.has_role(uid, 'admin') THEN
    NULL;
  ELSIF public.has_role(uid, 'manager')
    AND public.manager_can(uid, 'set_credentials')
    AND public.can_view_account(uid, _account_id) THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'Account not found';
  END IF;

  k := public.dencore_credentials_key();
  INSERT INTO public.account_credentials (account_id, password_enc, twofa_enc, updated_by, updated_at)
  VALUES (
    _account_id,
    CASE
      WHEN _password IS NOT NULL AND length(trim(_password)) > 0
        THEN extensions.pgp_sym_encrypt(_password, k)
      ELSE NULL
    END,
    CASE
      WHEN _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0
        THEN extensions.pgp_sym_encrypt(_two_factor, k)
      ELSE NULL
    END,
    uid,
    now()
  )
  ON CONFLICT (account_id) DO UPDATE SET
    password_enc = COALESCE(EXCLUDED.password_enc, account_credentials.password_enc),
    twofa_enc = COALESCE(EXCLUDED.twofa_enc, account_credentials.twofa_enc),
    updated_by = uid,
    updated_at = now();

  IF _password IS NOT NULL AND length(trim(_password)) > 0 THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (_account_id, 'password', NULL, 'updated', uid);
  END IF;
  IF _two_factor IS NOT NULL THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (
      _account_id,
      'two_factor',
      NULL,
      CASE WHEN length(trim(coalesce(_two_factor, ''))) > 0 THEN 'updated' ELSE 'cleared' END,
      uid
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.reveal_account_credentials(_account_id uuid, _fields text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  k text;
  rec public.account_credentials%ROWTYPE;
  out jsonb := '{}'::jsonb;
  f text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF public.has_role(uid, 'admin') THEN
    NULL;
  ELSIF public.has_role(uid, 'manager')
    AND public.manager_can(uid, 'reveal_credentials')
    AND public.can_view_account(uid, _account_id) THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'Account not found';
  END IF;

  SELECT * INTO rec FROM public.account_credentials WHERE account_id = _account_id;
  IF NOT FOUND THEN
    RETURN out;
  END IF;

  k := public.dencore_credentials_key();
  FOREACH f IN ARRAY _fields LOOP
    IF f = 'password' AND rec.password_enc IS NOT NULL THEN
      out := out || jsonb_build_object('password', extensions.pgp_sym_decrypt(rec.password_enc, k));
    ELSIF f = 'twoFactor' AND rec.twofa_enc IS NOT NULL THEN
      out := out || jsonb_build_object('twoFactor', extensions.pgp_sym_decrypt(rec.twofa_enc, k));
    END IF;
  END LOOP;

  INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
  VALUES (_account_id, 'credential_reveal', NULL, array_to_string(_fields, ','), uid);

  RETURN out;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_account_credentials(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reveal_account_credentials(uuid, text[]) TO authenticated;
