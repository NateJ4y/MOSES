-- Additive. Apply only once the live schema and dependent integrations have been reviewed.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '25s';

alter table public.workspaces add column if not exists personal_user_id uuid;
create unique index if not exists workspaces_one_personal_per_user_idx
  on public.workspaces (personal_user_id) where personal_user_id is not null;

create table public.workspace_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_name text not null check (length(btrim(requested_name)) between 1 and 120),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  workspace_id uuid references public.workspaces(id) on delete restrict
);

-- The app uses a server-only service credential. Deny all direct browser access
-- to these tables; workspace scope must also be enforced in every server route.
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.moses_records enable row level security;
alter table public.platform_admins enable row level security;
alter table public.workspace_creators enable row level security;
alter table public.workspace_requests enable row level security;
revoke all on public.workspaces, public.workspace_members, public.moses_records,
  public.platform_admins, public.workspace_creators, public.workspace_requests
  from public, anon, authenticated;
grant select, insert, update, delete on public.workspace_requests to service_role;

create function public.enforce_private_workspace_membership()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = new.workspace_id
    and w.personal_user_id is not null
    and (new.user_id is distinct from w.personal_user_id or new.role is distinct from 'owner')) then
    raise exception 'Personal workspaces only allow their named owner.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_private_workspace_membership() from public, anon, authenticated;
create trigger workspace_members_private_owner
before insert or update on public.workspace_members
for each row execute function public.enforce_private_workspace_membership();

create function public.decide_personal_workspace(p_actor uuid, p_user uuid, p_decision text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  req public.workspace_requests%rowtype;
  created_id uuid;
begin
  if not exists (select 1 from public.platform_admins a where a.user_id = p_actor) then
    raise exception 'Platform administrator access required.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'Unknown decision.' using errcode = '22023';
  end if;
  select * into req from public.workspace_requests where user_id = p_user for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if req.status = 'approved' and p_decision = 'approve' then
    return jsonb_build_object('status', 'approved', 'workspaceId', req.workspace_id);
  end if;
  if req.status <> 'pending' then return jsonb_build_object('error', 'not_pending'); end if;
  if p_decision = 'reject' then
    update public.workspace_requests set status = 'rejected', decided_by = p_actor, decided_at = now()
      where user_id = p_user;
    return jsonb_build_object('status', 'rejected');
  end if;
  insert into public.workspaces (name, owner_id, personal_user_id)
    values (req.requested_name, req.user_id, req.user_id) returning id into created_id;
  insert into public.workspace_members (workspace_id, user_id, role, status)
    values (created_id, req.user_id, 'owner', 'active');
  update public.workspace_requests set workspace_id = created_id, status = 'approved',
    decided_by = p_actor, decided_at = now() where user_id = p_user;
  return jsonb_build_object('status', 'approved', 'workspaceId', created_id);
end;
$$;
revoke all on function public.decide_personal_workspace(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.decide_personal_workspace(uuid, uuid, text) to service_role;

commit;
