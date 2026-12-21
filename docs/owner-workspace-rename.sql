create function public.rename_own_moses_workspace(p_actor uuid,p_workspace uuid,p_version timestamptz,p_name text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  w public.workspaces%rowtype;
  clean text;
begin
  clean=btrim(p_name);
  if p_actor is null or p_workspace is null or p_version is null or clean is null
     or char_length(clean) not between 1 and 120 or clean ~ '[[:cntrl:]]' then
    return jsonb_build_object('state','invalid');
  end if;
  select * into w from public.workspaces
    where id=p_workspace and owner_id=p_actor and personal_user_id=p_actor for update;
  if not found or to_jsonb(w)->>'archived_at' is not null then
    return jsonb_build_object('state','unavailable');
  end if;
  perform 1 from public.workspace_members
    where user_id=p_actor and workspace_id=p_workspace and role='owner' and status='active' for share;
  if not found then return jsonb_build_object('state','unavailable'); end if;
  if w.updated_at is distinct from p_version then
    return jsonb_build_object('state','stale','workspace',jsonb_build_object('id',w.id,'name',w.name,'version',w.updated_at));
  end if;
  if w.name=clean then
    return jsonb_build_object('state','unchanged','workspace',jsonb_build_object('id',w.id,'name',w.name,'version',w.updated_at));
  end if;
  update public.workspaces set name=clean,updated_at=clock_timestamp() where id=w.id returning * into w;
  return jsonb_build_object('state','renamed','workspace',jsonb_build_object('id',w.id,'name',w.name,'version',w.updated_at));
end $$;
revoke all on function public.rename_own_moses_workspace(uuid,uuid,timestamptz,text) from public,anon,authenticated,service_role;

create function public.read_own_moses_workspace_name(p_actor uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',w.id,'name',w.name,'version',w.updated_at)
  from public.workspaces w
  where w.personal_user_id=p_actor and w.owner_id=p_actor
    and to_jsonb(w)->>'archived_at' is null
    and exists (
      select 1 from public.workspace_members m
      where m.workspace_id=w.id and m.user_id=p_actor and m.role='owner' and m.status='active'
    )
$$;
revoke all on function public.read_own_moses_workspace_name(uuid) from public,anon,authenticated,service_role;

grant execute on function public.rename_own_moses_workspace(uuid,uuid,timestamptz,text) to service_role;
grant execute on function public.read_own_moses_workspace_name(uuid) to service_role;
