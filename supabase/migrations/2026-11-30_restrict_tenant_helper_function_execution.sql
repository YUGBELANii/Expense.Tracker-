-- Keep tenant helper functions usable by signed-in users for RLS checks,
-- but prevent anonymous/public execution of SECURITY DEFINER helpers.
revoke all on function public.has_org_role(uuid, text[]) from public, anon;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;

revoke all on function public.is_org_member(uuid) from public, anon;
grant execute on function public.is_org_member(uuid) to authenticated;
