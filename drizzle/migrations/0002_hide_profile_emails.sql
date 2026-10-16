REVOKE SELECT ON public.profiles FROM authenticated, anon;
GRANT SELECT (id, full_name, team_id, created_at) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.profile_emails()
RETURNS TABLE (id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.id, p.email FROM public.profiles p
  WHERE p.id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)
$$;
REVOKE EXECUTE ON FUNCTION public.profile_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_emails() TO authenticated;