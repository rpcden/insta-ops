-- InstaOps: notification RPCs for PostgREST (inbox, admin history, admin broadcast create).
-- Forward-only. Run in Supabase SQL Editor after prior migrations.
--
-- Fixes PostgREST errors such as:
--   • create_admin_notification_broadcast(_audience, _body, _title, _user_ids)
--   • list_notification_broadcasts_admin(_limit)
--   • list_my_notifications(_limit)
-- (PostgREST lists argument names alphabetically in errors; client calls use named args.)
--
-- Prerequisite: full notification schema from 0025. If this file raises an exception
-- about missing tables/types, run drizzle/migrations/0025_notifications.sql first, then re-run this file.

DO $$
BEGIN
  IF to_regtype('public.notification_audience') IS NULL THEN
    RAISE EXCEPTION
      'Apply drizzle/migrations/0025_notifications.sql first (missing public.notification_audience).';
  END IF;
  IF to_regclass('public.user_notifications') IS NULL
     OR to_regclass('public.notification_broadcasts') IS NULL THEN
    RAISE EXCEPTION
      'Apply drizzle/migrations/0025_notifications.sql first (notification tables missing).';
  END IF;
END $$;

-- Helpers required by create_admin_notification_broadcast (idempotent if already from 0025)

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

  SELECT coalesce(array_agg(DISTINCT ur.user_id), ARRAY[]::uuid[])
  INTO ids
  FROM public.user_roles ur
  WHERE ur.role IN ('admin', 'manager', 'employee');
  RETURN ids;
END;
$$;

REVOKE ALL ON FUNCTION public.user_has_app_access(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_notification_recipient_ids(public.notification_audience, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_has_app_access(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_notification_recipient_ids(public.notification_audience, uuid[]) TO authenticated, service_role;

-- ─── RPCs ───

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
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF char_length(trim(coalesce(_title, ''))) < 1 OR char_length(trim(coalesce(_title, ''))) > 120 THEN
    RAISE EXCEPTION 'Invalid title length';
  END IF;
  IF char_length(trim(coalesce(_body, ''))) < 1 OR char_length(trim(coalesce(_body, ''))) > 2000 THEN
    RAISE EXCEPTION 'Invalid body length';
  END IF;
  IF _audience = 'individual' AND coalesce(array_length(_user_ids, 1), 0) < 1 THEN
    RAISE EXCEPTION 'Select at least one user for individual audience';
  END IF;

  ids := public.resolve_notification_recipient_ids(_audience, _user_ids);

  INSERT INTO public.notification_broadcasts (
    created_by, title, body, audience, audience_user_ids, recipient_count
  )
  VALUES (
    uid,
    trim(_title),
    trim(_body),
    _audience,
    CASE WHEN _audience = 'individual' THEN _user_ids ELSE NULL END,
    coalesce(array_length(ids, 1), 0)
  )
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

REVOKE ALL ON FUNCTION public.create_admin_notification_broadcast(text, text, public.notification_audience, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_my_notifications(int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_notification_broadcasts_admin(int) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_admin_notification_broadcast(text, text, public.notification_audience, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_notifications(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_notification_broadcasts_admin(int) TO authenticated;

NOTIFY pgrst, 'reload schema';
