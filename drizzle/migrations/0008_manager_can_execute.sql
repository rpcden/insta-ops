-- Fix: permission denied for function manager_can
--
-- Root cause: 0004_instops_managers.sql REVOKEs EXECUTE on manager_can from authenticated,
-- but RLS policies and RPCs evaluate manager_can(auth.uid(), …) as the logged-in user.
-- PostgreSQL requires EXECUTE on functions invoked from RLS WITH CHECK / USING for that role
-- (both OR branches may be evaluated, so Admins hit manager_can even when has_role(admin) is true).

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
  -- Prevent authenticated callers from probing another user's permission flags.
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
    ELSE false
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.manager_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_can(uuid, text) TO authenticated;

-- is_manager is only used inside SECURITY DEFINER helpers; keep it off PUBLIC/anon.
REVOKE ALL ON FUNCTION public.is_manager(uuid) FROM PUBLIC, anon;
