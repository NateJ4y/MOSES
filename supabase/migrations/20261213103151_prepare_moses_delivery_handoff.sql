-- A delivery handoff is one internal project and its embedded kickoff task.
-- No change to payment, client profiles, or old projects.
create or replace function public.prepare_moses_delivery_handoff(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_lead_id text,
  p_profile_id text,
  p_project jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project_key text := p_project->>'id';
  v_lead jsonb;
  v_profile jsonb;
  v_saved jsonb;
begin
  perform 1 from public.workspace_members
  where workspace_id = p_workspace_id and user_id = p_actor_id
    and status = 'active' and role in ('owner', 'admin')
  for share;
  if not found then return jsonb_build_object('state', 'forbidden'); end if;

  if coalesce(v_project_key, '') !~ '^skeem-handoff-[0-9a-f]{64}$'
    or (p_project->>'sourceLeadId') is distinct from p_lead_id
    or (p_project->>'clientProfileId') is distinct from p_profile_id
    or (p_project->>'deadline') is distinct from 'NOT SET'
    or jsonb_typeof(p_project->'tasks') is distinct from 'array'
  then return jsonb_build_object('state', 'invalid'); end if;

  if jsonb_array_length(p_project->'tasks') <> 1
    or (p_project#>>'{tasks,0,ownerId}') is distinct from p_actor_id::text
    or (p_project#>>'{tasks,0,completed}') is distinct from 'false'
    or (p_project#>>'{tasks,0,title}') is distinct from 'Confirm scope and agree kickoff'
    or (p_project#>'{tasks,0}') ? 'dueDate'
  then return jsonb_build_object('state', 'invalid'); end if;

  select data into v_lead from public.moses_records
  where workspace_id = p_workspace_id and collection = 'leads' and record_key = p_lead_id
  for share;
  if not found or (v_lead->>'status') is distinct from 'WON'
    or (v_lead->>'paymentVerificationStatus') is distinct from 'VERIFIED'
    or coalesce(v_lead->>'archivedAt', '') <> ''
  then return jsonb_build_object('state', 'not_ready'); end if;

  select data into v_profile from public.moses_records
  where workspace_id = p_workspace_id and collection = 'client_dna' and record_key = p_profile_id
  for share;
  if not found or (p_project->>'client') is distinct from trim(v_profile->>'businessName') then
    return jsonb_build_object('state', 'profile_changed');
  end if;

  insert into public.moses_records (workspace_id, collection, record_key, data)
    values (p_workspace_id, 'projects', v_project_key, p_project)
    on conflict (workspace_id, collection, record_key) do nothing
    returning data into v_saved;
  if found then return jsonb_build_object('state', 'created', 'project', v_saved); end if;

  select data into v_saved from public.moses_records
  where workspace_id = p_workspace_id and collection = 'projects' and record_key = v_project_key;
  if not found then return jsonb_build_object('state', 'retry'); end if;
  if (v_saved->>'sourceLeadId') is distinct from p_lead_id
    or (v_saved->>'clientProfileId') is distinct from p_profile_id
  then return jsonb_build_object('state', 'already_linked'); end if;
  return jsonb_build_object('state', 'existing', 'project', v_saved);
end;
$$;

revoke all on function public.prepare_moses_delivery_handoff(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.prepare_moses_delivery_handoff(uuid, uuid, text, text, jsonb) to service_role;
