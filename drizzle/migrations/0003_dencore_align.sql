-- Dencore MVP alignment: three roles, full inventory read, team-scoped TL writes,
-- employee notes-only edits, status catalogues, encrypted credentials + audited reveal, archive.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─── Status catalogues (existing enum data migrated; fresh installs stay empty until admin adds rows) ───
CREATE TABLE IF NOT EXISTS public.account_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$' AND char_length(slug) <= 64),
  sort_order int NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
  is_active boolean NOT NULL DEFAULT true,
  color text CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$'),
  description text CHECK (description IS NULL OR char_length(description) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ads_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$' AND char_length(slug) <= 64),
  sort_order int NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
  is_active boolean NOT NULL DEFAULT true,
  color text CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$'),
  description text CHECK (description IS NULL OR char_length(description) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ig_accounts ADD COLUMN IF NOT EXISTS account_status_id uuid REFERENCES public.account_statuses(id);
ALTER TABLE public.ig_accounts ADD COLUMN IF NOT EXISTS ads_status_id uuid REFERENCES public.ads_statuses(id);
ALTER TABLE public.ig_accounts ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.ig_accounts ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.ig_accounts ADD COLUMN IF NOT EXISTS username_normalized text;

-- Backfill catalogues from legacy enums when present (no-op on empty DB).
INSERT INTO public.account_statuses (name, slug, sort_order, is_active)
SELECT DISTINCT v.name, v.slug, v.ord, true
FROM (
  VALUES
    ('Perfect', 'perfect', 0),
    ('Working', 'working', 1),
    ('Disabled', 'disabled', 2),
    ('Checkpoint', 'checkpoint', 3),
    ('Msg Restriction', 'message-restriction', 4),
    ('Suspended', 'suspended', 5),
    ('Verify Required', 'verification-required', 6),
    ('Error', 'error', 7)
) AS v(name, slug, ord)
WHERE EXISTS (SELECT 1 FROM public.ig_accounts LIMIT 1)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.ads_statuses (name, slug, sort_order, is_active)
SELECT DISTINCT v.name, v.slug, v.ord, true
FROM (
  VALUES
    ('Ads Active', 'active', 0),
    ('Not Running', 'not-running', 1),
    ('Ad Error', 'ad-error', 2),
    ('Restricted', 'restricted', 3),
    ('In Review', 'review', 4)
) AS v(name, slug, ord)
WHERE EXISTS (SELECT 1 FROM public.ig_accounts LIMIT 1)
ON CONFLICT (slug) DO NOTHING;

UPDATE public.ig_accounts a SET account_status_id = s.id
FROM public.account_statuses s
WHERE a.account_status_id IS NULL AND s.slug = replace(a.account_status::text, '_', '-');

UPDATE public.ig_accounts a SET account_status_id = s.id
FROM public.account_statuses s
WHERE a.account_status_id IS NULL AND s.slug = a.account_status::text;

UPDATE public.ig_accounts a SET ads_status_id = s.id
FROM public.ads_statuses s
WHERE a.ads_status_id IS NULL AND s.slug = replace(a.ads_status::text, '_', '-');

UPDATE public.ig_accounts a SET ads_status_id = s.id
FROM public.ads_statuses s
WHERE a.ads_status_id IS NULL AND s.slug = a.ads_status::text;

UPDATE public.ig_accounts SET username_normalized = lower(trim(both '@' from username)) WHERE username_normalized IS NULL;

-- Assign demo accounts to teams (onboarding fix when team_id was null).
UPDATE public.ig_accounts a SET team_id = t.id
FROM public.teams t
WHERE a.team_id IS NULL AND a.internal_id IN ('IG-1001','IG-1002','IG-1007','IG-1010') AND t.name = 'Alpha Squad';

UPDATE public.ig_accounts a SET team_id = t.id
FROM public.teams t
WHERE a.team_id IS NULL AND a.internal_id IN ('IG-1003','IG-1004','IG-1008','IG-1011') AND t.name = 'Growth Team';

UPDATE public.ig_accounts a SET team_id = t.id
FROM public.teams t
WHERE a.team_id IS NULL AND a.internal_id IN ('IG-1005','IG-1006','IG-1009','IG-1012') AND t.name = 'Night Shift';

-- ─── Role enum: admin | team_leader | employee (retry-safe; no CASCADE) ───
CREATE OR REPLACE FUNCTION public.user_team_id(_uid uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT team_id FROM public.profiles WHERE id = _uid
$$;

CREATE OR REPLACE FUNCTION public._dencore_drop_role_dependent_policies()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  DROP POLICY IF EXISTS "teams admin write" ON public.teams;
  DROP POLICY IF EXISTS "profiles self update" ON public.profiles;
  DROP POLICY IF EXISTS "roles admin insert" ON public.user_roles;
  DROP POLICY IF EXISTS "roles admin delete" ON public.user_roles;
  DROP POLICY IF EXISTS "accounts admin insert" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts admin delete" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts read" ON public.ig_accounts;
  DROP POLICY IF EXISTS "accounts update" ON public.ig_accounts;
  DROP POLICY IF EXISTS "funding read" ON public.funding_requests;
  DROP POLICY IF EXISTS "funding insert" ON public.funding_requests;
  DROP POLICY IF EXISTS "funding handle" ON public.funding_requests;
  DROP POLICY IF EXISTS "logs read" ON public.activity_logs;
  IF to_regclass('public.account_statuses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "account statuses read" ON public.account_statuses;
    DROP POLICY IF EXISTS "account statuses admin write" ON public.account_statuses;
  END IF;
  IF to_regclass('public.ads_statuses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "ads statuses read" ON public.ads_statuses;
    DROP POLICY IF EXISTS "ads statuses admin write" ON public.ads_statuses;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._dencore_recreate_rls_policies()
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  CREATE POLICY "teams admin write" ON public.teams FOR ALL TO authenticated
    USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

  CREATE POLICY "profiles self update" ON public.profiles FOR UPDATE TO authenticated
    USING (id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
    WITH CHECK (id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

  CREATE POLICY "roles admin insert" ON public.user_roles FOR INSERT TO authenticated
    WITH CHECK (public.has_role(auth.uid(), 'admin'));
  CREATE POLICY "roles admin delete" ON public.user_roles FOR DELETE TO authenticated
    USING (public.has_role(auth.uid(), 'admin') AND user_id <> auth.uid());

  CREATE POLICY "accounts read" ON public.ig_accounts FOR SELECT TO authenticated USING (true);
  CREATE POLICY "accounts admin insert" ON public.ig_accounts FOR INSERT TO authenticated
    WITH CHECK (public.has_role(auth.uid(), 'admin'));
  CREATE POLICY "accounts admin delete" ON public.ig_accounts FOR DELETE TO authenticated
    USING (public.has_role(auth.uid(), 'admin'));
  CREATE POLICY "accounts update" ON public.ig_accounts FOR UPDATE TO authenticated
    USING (
      archived_at IS NULL AND (
        public.has_role(auth.uid(), 'admin')
        OR public.can_mutate_account(auth.uid(), id)
        OR public.has_role(auth.uid(), 'employee')
      )
    )
    WITH CHECK (
      archived_at IS NULL AND (
        public.has_role(auth.uid(), 'admin')
        OR public.can_mutate_account(auth.uid(), id)
        OR public.has_role(auth.uid(), 'employee')
      )
    );

  CREATE POLICY "funding read" ON public.funding_requests FOR SELECT TO authenticated
    USING (requested_by = auth.uid() OR public.can_view_account(auth.uid(), account_id));
  CREATE POLICY "funding insert" ON public.funding_requests FOR INSERT TO authenticated
    WITH CHECK (requested_by = auth.uid() AND status = 'pending' AND public.can_view_account(auth.uid(), account_id));
  CREATE POLICY "funding handle" ON public.funding_requests FOR UPDATE TO authenticated
    USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

  CREATE POLICY "logs read" ON public.activity_logs FOR SELECT TO authenticated
    USING (public.can_view_account(auth.uid(), account_id));

  IF to_regclass('public.account_statuses') IS NOT NULL THEN
    ALTER TABLE public.account_statuses ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "account statuses read" ON public.account_statuses FOR SELECT TO authenticated USING (true);
    CREATE POLICY "account statuses admin write" ON public.account_statuses FOR ALL TO authenticated
      USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
  END IF;
  IF to_regclass('public.ads_statuses') IS NOT NULL THEN
    ALTER TABLE public.ads_statuses ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "ads statuses read" ON public.ads_statuses FOR SELECT TO authenticated USING (true);
    CREATE POLICY "ads statuses admin write" ON public.ads_statuses FOR ALL TO authenticated
      USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._dencore_drop_role_dependent_policies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._dencore_recreate_rls_policies() FROM PUBLIC, anon, authenticated;

DO $dencore_role_enum$
DECLARE
  legacy_type_exists boolean;
  six_role_enum boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role_legacy') INTO legacy_type_exists;
  SELECT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'app_role' AND e.enumlabel = 'funding_manager'
  ) INTO six_role_enum;

  -- Failed prior run: new app_role + app_role_legacy coexist; user_roles already on 3-value enum.
  IF legacy_type_exists THEN
    PERFORM public._dencore_drop_role_dependent_policies();
    DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role_legacy);
    DROP TYPE public.app_role_legacy;
  ELSIF six_role_enum THEN
    UPDATE public.user_roles SET role = 'employee'::public.app_role
    WHERE role::text IN ('account_manager', 'ads_manager', 'funding_manager');

    PERFORM public._dencore_drop_role_dependent_policies();
    DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role);

    ALTER TYPE public.app_role RENAME TO app_role_legacy;
    CREATE TYPE public.app_role AS ENUM ('admin', 'team_leader', 'employee');

    ALTER TABLE public.user_roles
      ALTER COLUMN role TYPE public.app_role
      USING (
        CASE role::text
          WHEN 'admin' THEN 'admin'::public.app_role
          WHEN 'team_leader' THEN 'team_leader'::public.app_role
          ELSE 'employee'::public.app_role
        END
      );

    DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role_legacy);
    DROP TYPE public.app_role_legacy;
  END IF;
END;
$dencore_role_enum$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE OR REPLACE FUNCTION public.can_view_account(_uid uuid, _acc uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.ig_accounts WHERE id = _acc)
$$;

CREATE OR REPLACE FUNCTION public.profile_emails()
RETURNS TABLE (id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.email FROM public.profiles p
  WHERE p.id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)
$$;
REVOKE EXECUTE ON FUNCTION public.profile_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_emails() TO authenticated;

CREATE OR REPLACE FUNCTION public.can_mutate_account(_uid uuid, _acc uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    public.has_role(_uid, 'admin')
    OR (
      public.has_role(_uid, 'team_leader')
      AND EXISTS (
        SELECT 1 FROM public.ig_accounts a
        WHERE a.id = _acc AND a.archived_at IS NULL
          AND a.team_id IS NOT NULL AND a.team_id = public.user_team_id(_uid)
      )
    )
$$;

SELECT public._dencore_drop_role_dependent_policies();
SELECT public._dencore_recreate_rls_policies();

CREATE OR REPLACE FUNCTION public.ig_accounts_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN new; END IF;
  IF TG_OP = 'UPDATE' AND old.archived_at IS NOT NULL AND NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'Account is archived';
  END IF;
  new.username := trim(both '@' from new.username);
  new.username_normalized := lower(new.username);
  IF public.has_role(uid, 'admin') THEN
    new.updated_at := now();
    new.updated_by := uid;
    RETURN new;
  END IF;
  IF public.has_role(uid, 'team_leader') AND public.can_mutate_account(uid, old.id) THEN
    IF new.internal_id IS DISTINCT FROM old.internal_id OR new.team_id IS DISTINCT FROM old.team_id
      OR new.archived_at IS DISTINCT FROM old.archived_at OR new.archived_by IS DISTINCT FROM old.archived_by THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF new.employee_id IS DISTINCT FROM old.employee_id OR new.team_leader_id IS DISTINCT FROM old.team_leader_id
      OR new.account_manager_id IS DISTINCT FROM old.account_manager_id OR new.ads_manager_id IS DISTINCT FROM old.ads_manager_id
      OR new.funding_status IS DISTINCT FROM old.funding_status OR new.error_description IS DISTINCT FROM old.error_description THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    new.updated_at := now();
    new.updated_by := uid;
    RETURN new;
  END IF;
  IF public.has_role(uid, 'employee') THEN
    IF new.notes IS DISTINCT FROM old.notes
      AND new.internal_id IS NOT DISTINCT FROM old.internal_id
      AND new.username IS NOT DISTINCT FROM old.username
      AND new.team_id IS NOT DISTINCT FROM old.team_id
      AND new.account_status_id IS NOT DISTINCT FROM old.account_status_id
      AND new.ads_status_id IS NOT DISTINCT FROM old.ads_status_id
      AND new.account_status IS NOT DISTINCT FROM old.account_status
      AND new.ads_status IS NOT DISTINCT FROM old.ads_status
      AND new.profile_url IS NOT DISTINCT FROM old.profile_url
      AND new.archived_at IS NOT DISTINCT FROM old.archived_at THEN
      new.updated_at := now();
      new.updated_by := uid;
      RETURN new;
    END IF;
    RAISE EXCEPTION 'Forbidden';
  END IF;
  RAISE EXCEPTION 'Account not found';
END;
$$;

-- ─── Encrypted credentials (no direct SELECT for clients) ───
CREATE TABLE IF NOT EXISTS public.account_credentials (
  account_id uuid PRIMARY KEY REFERENCES public.ig_accounts(id) ON DELETE CASCADE,
  password_enc bytea,
  twofa_enc bytea,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

ALTER TABLE public.account_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_credentials FROM authenticated, anon;
GRANT ALL ON public.account_credentials TO service_role;

CREATE OR REPLACE FUNCTION public.dencore_credentials_key()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE k text;
BEGIN
  k := nullif(trim(current_setting('app.dencore_credentials_key', true)), '');
  IF k IS NOT NULL THEN RETURN k; END IF;
  BEGIN
    SELECT decrypted_secret INTO k FROM vault.decrypted_secrets WHERE name = 'DENCORE_CREDENTIALS_KEY' LIMIT 1;
  EXCEPTION WHEN undefined_table THEN
    k := NULL;
  END;
  IF k IS NULL OR length(k) < 16 THEN
    RAISE EXCEPTION 'Credential encryption key is not configured (set app.dencore_credentials_key or vault DENCORE_CREDENTIALS_KEY)';
  END IF;
  RETURN k;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.dencore_credentials_key() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.account_credential_flags(_account_id uuid)
RETURNS TABLE (has_password boolean, has_two_factor boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (c.password_enc IS NOT NULL), (c.twofa_enc IS NOT NULL)
  FROM public.account_credentials c WHERE c.account_id = _account_id
$$;
GRANT EXECUTE ON FUNCTION public.account_credential_flags(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_account_credentials(
  _account_id uuid,
  _password text DEFAULT NULL,
  _two_factor text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); k text; team uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF public.has_role(uid, 'admin') THEN
    NULL;
  ELSIF public.has_role(uid, 'team_leader') THEN
    SELECT p.team_id INTO team FROM public.profiles p WHERE p.id = uid;
    IF team IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.ig_accounts a WHERE a.id = _account_id AND a.team_id = team AND a.archived_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
  ELSE
    RAISE EXCEPTION 'Account not found';
  END IF;

  k := public.dencore_credentials_key();
  INSERT INTO public.account_credentials (account_id, password_enc, twofa_enc, updated_by, updated_at)
  VALUES (
    _account_id,
    CASE WHEN _password IS NOT NULL AND length(trim(_password)) > 0 THEN pgp_sym_encrypt(_password, k) ELSE NULL END,
    CASE WHEN _two_factor IS NOT NULL AND length(trim(_two_factor)) > 0 THEN pgp_sym_encrypt(_two_factor, k) ELSE NULL END,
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
    VALUES (_account_id, 'two_factor', NULL, CASE WHEN length(trim(coalesce(_two_factor, ''))) > 0 THEN 'updated' ELSE 'cleared' END, uid);
  END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION public.set_account_credentials(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.reveal_account_credentials(_account_id uuid, _fields text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); k text; team uuid; rec public.account_credentials%ROWTYPE; out jsonb := '{}'::jsonb; f text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  IF public.has_role(uid, 'admin') THEN
    NULL;
  ELSIF public.has_role(uid, 'team_leader') THEN
    SELECT p.team_id INTO team FROM public.profiles p WHERE p.id = uid;
    IF team IS NULL OR NOT EXISTS (SELECT 1 FROM public.ig_accounts a WHERE a.id = _account_id AND a.team_id = team) THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
  ELSIF public.has_role(uid, 'employee') THEN
    IF NOT EXISTS (SELECT 1 FROM public.ig_accounts a WHERE a.id = _account_id) THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
  ELSE
    RAISE EXCEPTION 'Account not found';
  END IF;

  SELECT * INTO rec FROM public.account_credentials WHERE account_id = _account_id;
  IF NOT FOUND THEN RETURN out; END IF;

  k := public.dencore_credentials_key();
  FOREACH f IN ARRAY _fields LOOP
    IF f = 'password' AND rec.password_enc IS NOT NULL THEN
      out := out || jsonb_build_object('password', pgp_sym_decrypt(rec.password_enc, k));
    ELSIF f = 'twoFactor' AND rec.twofa_enc IS NOT NULL THEN
      out := out || jsonb_build_object('twoFactor', pgp_sym_decrypt(rec.twofa_enc, k));
    END IF;
  END LOOP;

  INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
  VALUES (_account_id, 'credential_reveal', NULL, array_to_string(_fields, ','), uid);

  RETURN out;
END;
$$;
GRANT EXECUTE ON FUNCTION public.reveal_account_credentials(uuid, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.next_account_code()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  SELECT COALESCE(MAX((substring(internal_id from 4))::bigint), 1000) + 1 INTO n FROM public.ig_accounts;
  RETURN 'IG-' || lpad(n::text, 4, '0');
END;
$$;
GRANT EXECUTE ON FUNCTION public.next_account_code() TO authenticated;

CREATE OR REPLACE FUNCTION public.archive_account(_account_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  UPDATE public.ig_accounts SET archived_at = now(), archived_by = auth.uid() WHERE id = _account_id AND archived_at IS NULL;
END;
$$;
GRANT EXECUTE ON FUNCTION public.archive_account(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.restore_account(_account_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  UPDATE public.ig_accounts SET archived_at = NULL, archived_by = NULL WHERE id = _account_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.restore_account(uuid) TO authenticated;

GRANT SELECT ON public.account_statuses, public.ads_statuses TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.account_statuses, public.ads_statuses TO authenticated;

CREATE OR REPLACE FUNCTION public.ig_accounts_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF new.account_status_id IS DISTINCT FROM old.account_status_id THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'account_status', old.account_status_id::text, new.account_status_id::text, auth.uid());
  ELSIF new.account_status IS DISTINCT FROM old.account_status THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'account_status', old.account_status::text, new.account_status::text, auth.uid());
  END IF;
  IF new.ads_status_id IS DISTINCT FROM old.ads_status_id THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'ads_status', old.ads_status_id::text, new.ads_status_id::text, auth.uid());
  ELSIF new.ads_status IS DISTINCT FROM old.ads_status THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'ads_status', old.ads_status::text, new.ads_status::text, auth.uid());
  END IF;
  IF new.notes IS DISTINCT FROM old.notes THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'notes', left(old.notes, 200), left(new.notes, 200), auth.uid());
  END IF;
  IF new.team_id IS DISTINCT FROM old.team_id THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'team_id', old.team_id::text, new.team_id::text, auth.uid());
  END IF;
  IF new.username IS DISTINCT FROM old.username THEN
    INSERT INTO public.activity_logs(account_id, field, old_value, new_value, changed_by)
    VALUES (new.id, 'instagram_username', old.username, new.username, auth.uid());
  END IF;
  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.ig_accounts_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  new.username := trim(both '@' from new.username);
  IF char_length(new.username) > 30 OR new.username !~ '^[a-zA-Z0-9._]+$' THEN
    RAISE EXCEPTION 'Invalid Instagram username';
  END IF;
  new.username_normalized := lower(new.username);
  IF new.notes IS NOT NULL AND char_length(new.notes) > 10000 THEN
    RAISE EXCEPTION 'Notes too long';
  END IF;
  RETURN new;
END;
$$;
DROP TRIGGER IF EXISTS ig_accounts_before_insert ON public.ig_accounts;
CREATE TRIGGER ig_accounts_before_insert BEFORE INSERT ON public.ig_accounts
  FOR EACH ROW EXECUTE FUNCTION public.ig_accounts_before_insert();

CREATE OR REPLACE FUNCTION public.user_roles_team_leader_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF new.role = 'team_leader' AND NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = new.user_id AND p.team_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Team Leader must have a team assigned on their profile';
  END IF;
  RETURN new;
END;
$$;
DROP TRIGGER IF EXISTS user_roles_team_leader_check ON public.user_roles;
CREATE TRIGGER user_roles_team_leader_check BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.user_roles_team_leader_check();

GRANT EXECUTE ON FUNCTION public.user_team_id(uuid) TO authenticated;
