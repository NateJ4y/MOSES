-- Candidate only. Apply only alongside an authenticated Command handler after isolated QA.
create schema if not exists moses_internal;
revoke all on schema moses_internal from public, anon, authenticated;
grant usage on schema moses_internal to service_role;

create table moses_internal.command_operations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid not null,
  operation_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  receipt jsonb not null,
  recorded_at timestamptz not null default now(),
  primary key (workspace_id, actor_id, operation_id)
);
alter table moses_internal.command_operations enable row level security;
revoke all on moses_internal.command_operations from public, anon, authenticated;
grant select, insert on moses_internal.command_operations to service_role;

create function public.command_lead_next_action(
  p_workspace_id uuid, p_actor_id uuid, p_operation_id uuid,
  p_request_hash text, p_lead_id text, p_expected_version timestamptz, p_next_action text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  prior moses_internal.command_operations%rowtype;
  current_lead jsonb;
  current_version timestamptz;
  result jsonb;
  changed boolean;
begin
  if p_workspace_id is null or p_actor_id is null or p_operation_id is null
    or coalesce(p_request_hash, '') !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('state','invalid');
  end if;
  perform 1 from public.workspace_members where workspace_id = p_workspace_id
    and user_id = p_actor_id and status = 'active' and role in ('owner','admin','member') for share;
  if not found then return jsonb_build_object('state','forbidden'); end if;

  -- Serialize duplicate operations for this actor only. Distinct operation IDs still use a row-version check.
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':' || p_actor_id::text || ':' || p_operation_id::text, 20261213));
  select * into prior from moses_internal.command_operations
    where workspace_id = p_workspace_id and actor_id = p_actor_id and operation_id = p_operation_id;
  if found then
    if prior.request_hash <> p_request_hash then return jsonb_build_object('state','different_request'); end if;
    return prior.receipt || jsonb_build_object('replayed',true);
  end if;
  -- A null target asks for receipt recovery only. It can never perform a new action.
  if p_lead_id is null and p_expected_version is null and p_next_action is null then
    return jsonb_build_object('state','not_recorded');
  end if;
  if coalesce(p_lead_id, '') !~ '^[A-Za-z0-9_-]{1,200}$' or p_expected_version is null
    or length(coalesce(btrim(p_next_action), '')) not between 1 and 300 then
    return jsonb_build_object('state','invalid');
  end if;

  select data,updated_at into current_lead,current_version from public.moses_records
    where workspace_id=p_workspace_id and collection='leads' and record_key=p_lead_id for update;
  if not found or current_version is distinct from p_expected_version then
    return jsonb_build_object('state','lead_changed');
  end if;
  if coalesce(current_lead->>'archivedAt','') <> ''
    or current_lead->>'status' in ('WON','LOST')
    or current_lead->>'contactRestriction' in ('OPT_OUT','OPTED_OUT','DO_NOT_CONTACT') then
    return jsonb_build_object('state','lead_inactive');
  end if;
  changed := (current_lead->>'nextAction') is distinct from btrim(p_next_action);
  if changed then
    update public.moses_records
      set data=jsonb_set(data,'{nextAction}',to_jsonb(btrim(p_next_action))),
          updated_at=greatest(clock_timestamp(),current_version + interval '1 millisecond')
      where workspace_id=p_workspace_id and collection='leads' and record_key=p_lead_id;
  end if;
  result := jsonb_build_object('state','confirmed','leadId',p_lead_id,'nextAction',btrim(p_next_action),'changed',changed,'replayed',false);
  insert into moses_internal.command_operations(workspace_id,actor_id,operation_id,request_hash,receipt)
    values (p_workspace_id,p_actor_id,p_operation_id,p_request_hash,result);
  return result;
end;
$$;
revoke all on function public.command_lead_next_action(uuid,uuid,uuid,text,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.command_lead_next_action(uuid,uuid,uuid,text,text,timestamptz,text) to service_role;
