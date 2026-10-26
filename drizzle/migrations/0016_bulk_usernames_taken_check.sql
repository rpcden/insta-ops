-- Authorized duplicate check for bulk account import (normalized usernames already in ig_accounts).

CREATE OR REPLACE FUNCTION public.ig_accounts_usernames_taken(_usernames text[])
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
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

  RETURN COALESCE(
    ARRAY(
      SELECT DISTINCT lower(trim(both '@' from u))
      FROM unnest(_usernames) AS u
      WHERE length(trim(both '@' from u)) > 0
        AND EXISTS (
          SELECT 1
          FROM public.ig_accounts a
          WHERE a.username_normalized = lower(trim(both '@' from u))
             OR lower(a.username) = lower(trim(both '@' from u))
        )
    ),
    ARRAY[]::text[]
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.ig_accounts_usernames_taken(text[]) TO authenticated;
