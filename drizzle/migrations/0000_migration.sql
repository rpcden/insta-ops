
create type public.app_role as enum ('admin','team_leader','account_manager','ads_manager','funding_manager','employee');
create type public.account_status as enum ('perfect','working','disabled','checkpoint','message_restriction','suspended','verification_required','error');
create type public.ads_status as enum ('active','not_running','ad_error','restricted','review');
create type public.funding_status as enum ('funded','need_funds','pending','funding_error');
create type public.request_status as enum ('pending','approved','rejected','completed');

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  leader_id uuid,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 100),
  email text,
  team_id uuid references public.teams(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.teams add constraint teams_leader_fk foreign key (leader_id) references public.profiles(id) on delete set null;

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);

create table public.ig_accounts (
  id uuid primary key default gen_random_uuid(),
  internal_id text not null unique check (char_length(internal_id) between 1 and 40),
  username text not null check (char_length(username) between 1 and 60),
  profile_url text check (profile_url is null or profile_url ~* '^https?://'),
  team_id uuid references public.teams(id) on delete set null,
  employee_id uuid references public.profiles(id) on delete set null,
  team_leader_id uuid references public.profiles(id) on delete set null,
  account_manager_id uuid references public.profiles(id) on delete set null,
  ads_manager_id uuid references public.profiles(id) on delete set null,
  account_status public.account_status not null default 'working',
  ads_status public.ads_status not null default 'not_running',
  funding_status public.funding_status not null default 'funded',
  notes text not null default '' check (char_length(notes) <= 2000),
  error_description text not null default '' check (char_length(error_description) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create index on public.ig_accounts(employee_id);
create index on public.ig_accounts(team_id);
create index on public.ig_accounts(account_manager_id);
create index on public.ig_accounts(ads_manager_id);
create index on public.ig_accounts(team_leader_id);

create table public.funding_requests (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.ig_accounts(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0 and amount < 1000000),
  reason text not null check (char_length(reason) between 1 and 1000),
  status public.request_status not null default 'pending',
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.funding_requests(status, created_at desc);
create index on public.funding_requests(account_id);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.ig_accounts(id) on delete cascade,
  field text not null,
  old_value text,
  new_value text,
  changed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.activity_logs(created_at desc);
create index on public.activity_logs(account_id);

-- helpers
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id=_user_id and role=_role)
$$;

create or replace function public.can_view_account(_uid uuid, _acc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(_uid,'admin') or public.has_role(_uid,'funding_manager') or exists (
    select 1 from public.ig_accounts a left join public.teams t on t.id=a.team_id
    where a.id=_acc and (_uid in (a.employee_id,a.team_leader_id,a.account_manager_id,a.ads_manager_id) or t.leader_id=_uid))
$$;

create or replace function public.is_team_leader_of(_uid uuid, _team uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.teams where id=_team and leader_id=_uid)
$$;

-- grants
grant select on public.teams, public.profiles, public.user_roles to authenticated;
grant insert, update, delete on public.teams to authenticated;
grant update on public.profiles to authenticated;
grant insert, delete on public.user_roles to authenticated;
grant select, insert, update, delete on public.ig_accounts to authenticated;
grant select, insert, update on public.funding_requests to authenticated;
grant select on public.activity_logs to authenticated;
grant all on public.teams, public.profiles, public.user_roles, public.ig_accounts, public.funding_requests, public.activity_logs to service_role;

alter table public.teams enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.ig_accounts enable row level security;
alter table public.funding_requests enable row level security;
alter table public.activity_logs enable row level security;

create policy "teams read" on public.teams for select to authenticated using (true);
create policy "teams admin write" on public.teams for all to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create policy "profiles read" on public.profiles for select to authenticated using (true);
create policy "profiles self update" on public.profiles for update to authenticated using (id=auth.uid() or public.has_role(auth.uid(),'admin')) with check (id=auth.uid() or public.has_role(auth.uid(),'admin'));

create policy "roles read" on public.user_roles for select to authenticated using (true);
create policy "roles admin insert" on public.user_roles for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "roles admin delete" on public.user_roles for delete to authenticated using (public.has_role(auth.uid(),'admin') and user_id <> auth.uid());

create policy "accounts read" on public.ig_accounts for select to authenticated using (public.can_view_account(auth.uid(), id));
create policy "accounts admin insert" on public.ig_accounts for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "accounts admin delete" on public.ig_accounts for delete to authenticated using (public.has_role(auth.uid(),'admin'));
create policy "accounts update" on public.ig_accounts for update to authenticated using (public.can_view_account(auth.uid(), id)) with check (true);

create policy "funding read" on public.funding_requests for select to authenticated using (requested_by=auth.uid() or public.can_view_account(auth.uid(), account_id));
create policy "funding insert" on public.funding_requests for insert to authenticated with check (requested_by=auth.uid() and status='pending' and public.can_view_account(auth.uid(), account_id));
create policy "funding handle" on public.funding_requests for update to authenticated using (public.has_role(auth.uid(),'funding_manager') or public.has_role(auth.uid(),'admin')) with check (true);

create policy "logs read" on public.activity_logs for select to authenticated using (public.can_view_account(auth.uid(), account_id));

-- field-level permission enforcement + activity log
create or replace function public.ig_accounts_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); is_admin boolean; is_mgr boolean; is_ads boolean; is_emp boolean; is_fm boolean;
begin
  if uid is null then return new; end if; -- internal/system
  is_admin := public.has_role(uid,'admin');
  if not is_admin then
    if new.internal_id is distinct from old.internal_id or new.team_id is distinct from old.team_id
      or new.employee_id is distinct from old.employee_id or new.team_leader_id is distinct from old.team_leader_id
      or new.account_manager_id is distinct from old.account_manager_id or new.ads_manager_id is distinct from old.ads_manager_id then
      raise exception 'Only admins can change assignments or internal ID';
    end if;
    is_mgr := uid = old.account_manager_id or uid = old.team_leader_id or public.is_team_leader_of(uid, old.team_id);
    is_ads := uid = old.ads_manager_id or (public.has_role(uid,'ads_manager') and uid = old.ads_manager_id);
    is_emp := uid = old.employee_id;
    is_fm := public.has_role(uid,'funding_manager');
    if not is_mgr then
      if (new.username is distinct from old.username or new.profile_url is distinct from old.profile_url) then
        raise exception 'Not allowed to edit username/profile URL';
      end if;
      if new.account_status is distinct from old.account_status and not is_emp then
        raise exception 'Not allowed to change account status';
      end if;
      if new.ads_status is distinct from old.ads_status and not is_ads then
        raise exception 'Not allowed to change ads status';
      end if;
      if new.funding_status is distinct from old.funding_status and not is_fm then
        raise exception 'Not allowed to change funding status';
      end if;
      if (new.notes is distinct from old.notes or new.error_description is distinct from old.error_description) and not (is_emp or is_ads) then
        raise exception 'Not allowed to edit notes';
      end if;
    end if;
  end if;
  new.updated_at := now();
  new.updated_by := uid;
  return new;
end $$;
create trigger ig_accounts_guard before update on public.ig_accounts for each row execute function public.ig_accounts_guard();

create or replace function public.ig_accounts_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.account_status is distinct from old.account_status then
    insert into public.activity_logs(account_id,field,old_value,new_value,changed_by) values (new.id,'account_status',old.account_status::text,new.account_status::text,auth.uid());
  end if;
  if new.ads_status is distinct from old.ads_status then
    insert into public.activity_logs(account_id,field,old_value,new_value,changed_by) values (new.id,'ads_status',old.ads_status::text,new.ads_status::text,auth.uid());
  end if;
  if new.funding_status is distinct from old.funding_status then
    insert into public.activity_logs(account_id,field,old_value,new_value,changed_by) values (new.id,'funding_status',old.funding_status::text,new.funding_status::text,auth.uid());
  end if;
  if new.employee_id is distinct from old.employee_id then
    insert into public.activity_logs(account_id,field,old_value,new_value,changed_by) values (new.id,'employee',old.employee_id::text,new.employee_id::text,auth.uid());
  end if;
  return new;
end $$;
create trigger ig_accounts_log after update on public.ig_accounts for each row execute function public.ig_accounts_log();

-- funding request lifecycle
create or replace function public.funding_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.handled_by := null; new.handled_at := null; new.created_at := now();
    update public.ig_accounts set funding_status='pending' where id=new.account_id;
    insert into public.activity_logs(account_id,field,old_value,new_value,changed_by) values (new.account_id,'funding_request',null,'requested '||new.amount::text,auth.uid());
    return new;
  end if;
  if new.account_id <> old.account_id or new.requested_by <> old.requested_by or new.amount <> old.amount or new.reason <> old.reason then
    raise exception 'Request details cannot be changed';
  end if;
  if new.status is distinct from old.status then
    if old.status in ('rejected','completed') then raise exception 'Request already closed'; end if;
    new.handled_by := auth.uid(); new.handled_at := now();
    if new.status='completed' then update public.ig_accounts set funding_status='funded' where id=new.account_id;
    elsif new.status='rejected' then update public.ig_accounts set funding_status='need_funds' where id=new.account_id; end if;
    insert into public.activity_logs(account_id,field,old_value,new_value,changed_by) values (new.account_id,'funding_request',old.status::text,new.status::text,auth.uid());
  end if;
  return new;
end $$;
create trigger funding_guard before insert or update on public.funding_requests for each row execute function public.funding_guard();

-- new user -> profile + role (first user = admin)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, full_name, email) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), new.email);
  if not exists (select 1 from public.user_roles where role='admin') then
    insert into public.user_roles(user_id, role) values (new.id,'admin');
  else
    insert into public.user_roles(user_id, role) values (new.id,'employee');
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

revoke execute on function public.handle_new_user() from public, anon, authenticated;

alter publication supabase_realtime add table public.ig_accounts;
alter publication supabase_realtime add table public.funding_requests;
alter publication supabase_realtime add table public.activity_logs;

-- demo data
insert into public.teams(name) values ('Alpha Squad'),('Growth Team'),('Night Shift');
insert into public.ig_accounts(internal_id, username, profile_url, team_id, account_status, ads_status, funding_status, notes, error_description)
select v.iid, v.u, 'https://instagram.com/'||v.u, (select id from public.teams where name=v.t), v.s::public.account_status, v.a::public.ads_status, v.f::public.funding_status, v.n, v.e
from (values
 ('IG-1001','luxe.wardrobe','Alpha Squad','perfect','active','funded','Top performer, keep daily posting.',''),
 ('IG-1002','urban.eats.daily','Alpha Squad','working','active','need_funds','Budget running low.',''),
 ('IG-1003','fitwithmaya','Growth Team','checkpoint','not_running','funded','','Checkpoint after login from new device.'),
 ('IG-1004','travel.nomad.co','Growth Team','perfect','review','pending','New creative under review.',''),
 ('IG-1005','petcorner.store','Night Shift','message_restriction','active','funded','','DMs limited for 7 days.'),
 ('IG-1006','glowskin.lab','Night Shift','suspended','restricted','funding_error','Appeal submitted.','Account suspended - appeal pending.'),
 ('IG-1007','techgadget.hub','Alpha Squad','verification_required','ad_error','need_funds','','ID verification requested.'),
 ('IG-1008','homedecor.vibes','Growth Team','working','active','funded','',''),
 ('IG-1009','sneaker.drop.zone','Night Shift','disabled','not_running','funded','','Disabled by platform.'),
 ('IG-1010','coffee.ritual','Alpha Squad','error','ad_error','funding_error','','Payment method declined.'),
 ('IG-1011','bookish.corner','Growth Team','perfect','active','funded','',''),
 ('IG-1012','motivation.daily','Night Shift','working','review','pending','','')
) as v(iid,u,t,s,a,f,n,e);
