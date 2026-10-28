-- InstaOps push notifications, inbox, admin broadcasts, and delivery logging.
-- Forward-only. Apply manually in Supabase SQL Editor after prior migrations.

-- ─── Types ───

DO $$ BEGIN
  CREATE TYPE public.notification_kind AS ENUM (
    'admin_broadcast',
    'signup_request',
    'signup_approved',
    'signup_rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.notification_audience AS ENUM (
    'all_active',
    'admins',
    'managers',
    'individual'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Tables ───

CREATE TABLE IF NOT EXISTS public.push_device_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  device_key text NOT NULL DEFAULT 'default',
  invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT push_device_tokens_token_len CHECK (char_length(token) BETWEEN 10 AND 4096)
);

CREATE UNIQUE INDEX IF NOT EXISTS push_device_tokens_token_unique
  ON public.push_device_tokens (token);

CREATE UNIQUE INDEX IF NOT EXISTS push_device_tokens_user_device_unique
  ON public.push_device_tokens (user_id, device_key);

CREATE INDEX IF NOT EXISTS push_device_tokens_user_active
  ON public.push_device_tokens (user_id)
  WHERE invalidated_at IS NULL;

CREATE TABLE IF NOT EXISTS public.notification_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  audience public.notification_audience NOT NULL,
  audience_user_ids uuid[],
  recipient_count integer NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
  inbox_created_count integer NOT NULL DEFAULT 0 CHECK (inbox_created_count >= 0),
  push_attempted_count integer NOT NULL DEFAULT 0 CHECK (push_attempted_count >= 0),
  push_accepted_count integer NOT NULL DEFAULT 0 CHECK (push_accepted_count >= 0),
  push_error_count integer NOT NULL DEFAULT 0 CHECK (push_error_count >= 0),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notification_broadcasts_created
  ON public.notification_broadcasts (created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  broadcast_id uuid REFERENCES public.notification_broadcasts(id) ON DELETE SET NULL,
  kind public.notification_kind NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  deep_link text CHECK (deep_link IS NULL OR char_length(deep_link) <= 256),
  read_at timestamptz,
  dedupe_key text CHECK (dedupe_key IS NULL OR char_length(dedupe_key) <= 256),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_notifications_dedupe
  ON public.user_notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS user_notifications_user_created
  ON public.user_notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.notification_push_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_notification_id uuid REFERENCES public.user_notifications(id) ON DELETE SET NULL,
  broadcast_id uuid REFERENCES public.notification_broadcasts(id) ON DELETE SET NULL,
  device_token_id uuid REFERENCES public.push_device_tokens(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  fcm_status text NOT NULL CHECK (fcm_status IN ('accepted', 'error', 'skipped', 'invalid_token')),
  fcm_message_id text,
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notification_push_attempts_broadcast
  ON public.notification_push_attempts (broadcast_id, created_at DESC);

-- ─── RLS ───

ALTER TABLE public.push_device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_push_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push tokens own" ON public.push_device_tokens;
CREATE POLICY "push tokens own" ON public.push_device_tokens
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "inbox own read update" ON public.user_notifications;
CREATE POLICY "inbox own read update" ON public.user_notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "inbox own mark read" ON public.user_notifications;
CREATE POLICY "inbox own mark read" ON public.user_notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "broadcasts admin read" ON public.notification_broadcasts;
CREATE POLICY "broadcasts admin read" ON public.notification_broadcasts
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "push attempts admin read" ON public.notification_push_attempts;
CREATE POLICY "push attempts admin read" ON public.notification_push_attempts
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_device_tokens TO authenticated;
GRANT SELECT, UPDATE ON public.user_notifications TO authenticated;
GRANT SELECT ON public.notification_broadcasts TO authenticated;
GRANT SELECT ON public.notification_push_attempts TO authenticated;
GRANT ALL ON public.push_device_tokens, public.user_notifications, public.notification_broadcasts, public.notification_push_attempts TO service_role;

-- ─── Helpers ───

CREATE OR REPLACE FUNCTION public.user_has_app_access(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = _uid
      AND ur.role IN ('admin', 'manager', 'employee')
  );
$$;

REVOKE ALL ON FUNCTION public.user_has_app_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_has_app_access(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.resolve_notification_recipient_ids(
  _audience public.notification_audience,
  _user_ids uuid[] DEFAULT NULL
)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids uuid[];
BEGIN
  IF _audience = 'individual' THEN
    SELECT coalesce(array_agg(DISTINCT u), ARRAY[]::uuid[])
    INTO ids
    FROM unnest(coalesce(_user_ids, ARRAY[]::uuid[])) AS u
    WHERE public.user_has_app_access(u);
    RETURN ids;
  END IF;

  IF _audience = 'admins' THEN
    SELECT coalesce(array_agg(DISTINCT ur.user_id), ARRAY[]::uuid[])
    INTO ids
    FROM public.user_roles ur
    WHERE ur.role = 'admin';
    RETURN ids;
  END IF;

  IF _audience = 'managers' THEN
    SELECT coalesce(array_agg(DISTINCT ur.user_id), ARRAY[]::uuid[])
    INTO ids
    FROM public.user_roles ur
    WHERE ur.role = 'manager';
    RETURN ids;
  END IF;

  -- all_active
  SELECT coalesce(array_agg(DISTINCT ur.user_id), ARRAY[]::uuid[])
  INTO ids
  FROM public.user_roles ur
  WHERE ur.role IN ('admin', 'manager', 'employee');
  RETURN ids;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_notification_recipient_ids(public.notification_audience, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_notification_recipient_ids(public.notification_audience, uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.signup_request_reviewer_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(array_agg(DISTINCT uid), ARRAY[]::uuid[])
  FROM (
    SELECT ur.user_id AS uid
    FROM public.user_roles ur
    WHERE ur.role = 'admin'
    UNION
    SELECT mp.user_id AS uid
    FROM public.manager_permissions mp
    JOIN public.user_roles ur ON ur.user_id = mp.user_id AND ur.role = 'manager'
    WHERE mp.can_manage_signup_requests = true
  ) s;
$$;

REVOKE ALL ON FUNCTION public.signup_request_reviewer_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.signup_request_reviewer_ids() TO service_role;

-- ─── RPCs (authenticated) ───

CREATE OR REPLACE FUNCTION public.register_push_device_token(
  _token text,
  _platform text,
  _device_key text DEFAULT 'default'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  row_id uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF _platform NOT IN ('android', 'ios', 'web') THEN
    RAISE EXCEPTION 'Invalid platform';
  END IF;

  INSERT INTO public.push_device_tokens (user_id, token, platform, device_key, invalidated_at, updated_at)
  VALUES (uid, trim(_token), _platform, coalesce(nullif(trim(_device_key), ''), 'default'), NULL, now())
  ON CONFLICT (user_id, device_key) DO UPDATE
    SET token = EXCLUDED.token,
        platform = EXCLUDED.platform,
        invalidated_at = NULL,
        updated_at = now()
  RETURNING id INTO row_id;

  RETURN row_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.unregister_push_device_token(
  _token text DEFAULT NULL,
  _device_key text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  UPDATE public.push_device_tokens
  SET invalidated_at = now(), updated_at = now()
  WHERE user_id = uid
    AND invalidated_at IS NULL
    AND (
      (_token IS NOT NULL AND token = trim(_token))
      OR (_device_key IS NOT NULL AND device_key = trim(_device_key))
      OR (_token IS NULL AND _device_key IS NULL)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_admin_notification_broadcast(
  _title text,
  _body text,
  _audience public.notification_audience,
  _user_ids uuid[] DEFAULT NULL
)
RETURNS TABLE (
  broadcast_id uuid,
  recipient_ids uuid[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  ids uuid[];
  bid uuid;
BEGIN
  IF NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  ids := public.resolve_notification_recipient_ids(_audience, _user_ids);

  INSERT INTO public.notification_broadcasts (
    created_by, title, body, audience, audience_user_ids, recipient_count
  )
  VALUES (uid, trim(_title), trim(_body), _audience, _user_ids, coalesce(array_length(ids, 1), 0))
  RETURNING id INTO bid;

  broadcast_id := bid;
  recipient_ids := ids;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_my_notifications(_limit int DEFAULT 50)
RETURNS SETOF public.user_notifications
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT n.*
  FROM public.user_notifications n
  WHERE n.user_id = auth.uid()
  ORDER BY n.created_at DESC
  LIMIT greatest(1, least(coalesce(_limit, 50), 200));
$$;

CREATE OR REPLACE FUNCTION public.mark_notification_read(_notification_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.user_notifications
  SET read_at = coalesce(read_at, now())
  WHERE id = _notification_id AND user_id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.list_notification_broadcasts_admin(_limit int DEFAULT 30)
RETURNS SETOF public.notification_broadcasts
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.*
  FROM public.notification_broadcasts b
  WHERE public.has_role(auth.uid(), 'admin')
  ORDER BY b.created_at DESC
  LIMIT greatest(1, least(coalesce(_limit, 30), 100));
$$;

REVOKE ALL ON FUNCTION public.register_push_device_token(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unregister_push_device_token(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_admin_notification_broadcast(text, text, public.notification_audience, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_my_notifications(int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_notification_broadcasts_admin(int) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.register_push_device_token(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unregister_push_device_token(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_admin_notification_broadcast(text, text, public.notification_audience, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_notifications(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_notification_broadcasts_admin(int) TO authenticated;
