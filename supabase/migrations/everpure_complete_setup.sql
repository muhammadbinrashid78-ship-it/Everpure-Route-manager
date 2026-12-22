-- =============================================================================
-- EVERPURE ROUTE MANAGER - ONE COMPLETE SUPABASE SQL SETUP
-- Static Cloudflare Pages + Built-In App Login (ZERO Node.js, ZERO Supabase Auth)
--
-- Everything is stored safely inside Supabase PostgreSQL:
--   - Built-in login accounts & SHA-256 hashed sessions (bcrypt passwords)
--   - Employees, vehicles, routes, route stops, customers
--   - Daily route assignments & daily stop statuses (zero permanent history)
--
-- Security model:
--   - ALL 9 tables have Row Level Security enabled with ZERO policies and ALL
--     table privileges revoked from anon, authenticated, and public.
--   - Browsers can NEVER read or write tables directly.
--   - Every action passes through a SECURITY DEFINER RPC function that verifies
--     the caller's session token (p_token) and role (admin / manager / driver).
--   - Use only public VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Cloudflare
--     Pages. Never put SUPABASE_SERVICE_ROLE_KEY in frontend code.
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. ENUMS
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('admin', 'manager', 'driver');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.employee_role as enum ('admin', 'manager', 'driver', 'helper');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.vehicle_status as enum ('active', 'maintenance', 'inactive');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.delivery_status as enum (
    'pending',
    'delivered',
    'unavailable',
    'refused',
    'rescheduled',
    'skipped_by_admin'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.assignment_status as enum (
    'planned',
    'in_progress',
    'completed'
  );
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- 2. SHARED TRIGGER HELPER
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. TABLES (ALL LOCKED - NO DIRECT BROWSER ACCESS)
-- -----------------------------------------------------------------------------
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique,
  full_name text not null,
  phone text not null,
  role public.employee_role not null default 'driver',
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  registration_no text,
  capacity_bottles integer not null check (capacity_bottles > 0),
  default_driver_id uuid references public.employees(id) on delete set null,
  default_helper_id uuid references public.employees(id) on delete set null,
  status public.vehicle_status not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.routes (
  id uuid primary key default gen_random_uuid(),
  route_code text not null unique,
  name text not null,
  area_summary text not null default '',
  delivery_days text[] not null default '{}',
  default_vehicle_id uuid references public.vehicles(id) on delete set null,
  default_driver_id uuid references public.employees(id) on delete set null,
  default_helper_id uuid references public.employees(id) on delete set null,
  active boolean not null default true,
  sequence_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  original_customer_id text not null unique,
  name text not null,
  phone text not null,
  address text not null,
  area text not null,
  latitude double precision check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision check (longitude is null or (longitude >= -180 and longitude <= 180)),
  google_maps_url text,
  assigned_route_id uuid references public.routes(id) on delete set null,
  delivery_days text[] not null default '{}',
  expected_bottles integer not null default 1 check (expected_bottles >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.route_stops (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.routes(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  stop_order integer not null check (stop_order > 0),
  expected_bottles_override integer check (expected_bottles_override is null or expected_bottles_override >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (route_id, customer_id)
);

create table if not exists public.daily_route_assignments (
  id uuid primary key default gen_random_uuid(),
  service_date date not null default current_date,
  route_id uuid not null references public.routes(id) on delete cascade,
  trip_number integer not null default 1 check (trip_number > 0),
  vehicle_id uuid references public.vehicles(id) on delete set null,
  driver_id uuid references public.employees(id) on delete set null,
  helper_id uuid references public.employees(id) on delete set null,
  status public.assignment_status not null default 'planned',
  sequence_version_snapshot integer not null default 1,
  started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (service_date, route_id, trip_number)
);

create table if not exists public.daily_stop_status (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.daily_route_assignments(id) on delete cascade,
  service_date date not null default current_date,
  route_id uuid not null references public.routes(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  stop_order integer not null check (stop_order > 0),
  expected_bottles integer not null default 0 check (expected_bottles >= 0),
  delivered_bottles integer not null default 0 check (delivered_bottles >= 0),
  status public.delivery_status not null default 'pending',
  reason text,
  skip_authorized boolean not null default false,
  sequence_version integer not null default 1,
  client_mutation_id text unique,
  updated_at timestamptz not null default now()
);

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  full_name text not null,
  role public.user_role not null default 'driver',
  employee_id uuid unique references public.employees(id) on delete set null,
  can_manage_daily_assignments boolean not null default false,
  password_hash text not null,
  active boolean not null default true,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.app_users add column if not exists failed_attempts integer not null default 0;
alter table public.app_users add column if not exists locked_until timestamptz;

create table if not exists public.app_sessions (
  token_hash text primary key,
  user_id uuid not null references public.app_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_employees_role on public.employees(role);
create index if not exists idx_customers_route on public.customers(assigned_route_id);
create index if not exists idx_customers_active on public.customers(active);
create index if not exists idx_route_stops_route_order on public.route_stops(route_id, stop_order);
create index if not exists idx_daily_assignments_date on public.daily_route_assignments(service_date);
create index if not exists idx_daily_assignments_driver on public.daily_route_assignments(driver_id);
create index if not exists idx_daily_stops_assignment on public.daily_stop_status(assignment_id, stop_order);
create index if not exists idx_daily_stops_date on public.daily_stop_status(service_date);
create index if not exists idx_app_users_username on public.app_users(username);
create index if not exists idx_app_sessions_user on public.app_sessions(user_id);
create index if not exists idx_app_sessions_expires on public.app_sessions(expires_at);

-- Updated-at triggers
drop trigger if exists trg_employees_updated_at on public.employees;
create trigger trg_employees_updated_at before update on public.employees for each row execute function public.set_updated_at();

drop trigger if exists trg_vehicles_updated_at on public.vehicles;
create trigger trg_vehicles_updated_at before update on public.vehicles for each row execute function public.set_updated_at();

drop trigger if exists trg_routes_updated_at on public.routes;
create trigger trg_routes_updated_at before update on public.routes for each row execute function public.set_updated_at();

drop trigger if exists trg_customers_updated_at on public.customers;
create trigger trg_customers_updated_at before update on public.customers for each row execute function public.set_updated_at();

drop trigger if exists trg_route_stops_updated_at on public.route_stops;
create trigger trg_route_stops_updated_at before update on public.route_stops for each row execute function public.set_updated_at();

drop trigger if exists trg_daily_assignments_updated_at on public.daily_route_assignments;
create trigger trg_daily_assignments_updated_at before update on public.daily_route_assignments for each row execute function public.set_updated_at();

drop trigger if exists trg_daily_stops_updated_at on public.daily_stop_status;
create trigger trg_daily_stops_updated_at before update on public.daily_stop_status for each row execute function public.set_updated_at();

drop trigger if exists trg_app_users_updated_at on public.app_users;
create trigger trg_app_users_updated_at before update on public.app_users for each row execute function public.set_updated_at();

-- Enable RLS and block ALL direct table reads/writes from browsers
alter table public.employees enable row level security;
alter table public.vehicles enable row level security;
alter table public.routes enable row level security;
alter table public.customers enable row level security;
alter table public.route_stops enable row level security;
alter table public.daily_route_assignments enable row level security;
alter table public.daily_stop_status enable row level security;
alter table public.app_users enable row level security;
alter table public.app_sessions enable row level security;

revoke all on table public.employees from anon, authenticated, public;
revoke all on table public.vehicles from anon, authenticated, public;
revoke all on table public.routes from anon, authenticated, public;
revoke all on table public.customers from anon, authenticated, public;
revoke all on table public.route_stops from anon, authenticated, public;
revoke all on table public.daily_route_assignments from anon, authenticated, public;
revoke all on table public.daily_stop_status from anon, authenticated, public;
revoke all on table public.app_users from anon, authenticated, public;
revoke all on table public.app_sessions from anon, authenticated, public;

-- -----------------------------------------------------------------------------
-- 4. INTERNAL SECURITY HELPERS (NEVER EXPOSED TO BROWSERS)
-- -----------------------------------------------------------------------------
create or replace function public._everpure_public_user_json(u public.app_users)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'id', u.id,
    'username', u.username,
    'fullName', u.full_name,
    'role', u.role,
    'employeeId', u.employee_id,
    'canManageDailyAssignments', u.can_manage_daily_assignments,
    'active', u.active,
    'createdAt', u.created_at,
    'updatedAt', u.updated_at
  );
$$;

create or replace function public._everpure_hash_token(p_token text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

create or replace function public._everpure_require_session(p_token text)
returns public.app_users
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
begin
  if p_token is null or length(p_token) < 32 then
    raise exception 'Authentication required.' using errcode = '28000';
  end if;

  select u.* into v_user
  from public.app_sessions s
  join public.app_users u on u.id = s.user_id
  where s.token_hash = public._everpure_hash_token(p_token)
    and s.expires_at > now()
    and u.active = true;

  if not found then
    raise exception 'Session expired. Please sign in again.' using errcode = '28000';
  end if;

  return v_user;
end;
$$;

create or replace function public._everpure_require_admin(p_token text)
returns public.app_users
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
begin
  v_user := public._everpure_require_session(p_token);
  if v_user.role <> 'admin' then
    raise exception 'CEO / Owner access required.' using errcode = '42501';
  end if;
  return v_user;
end;
$$;

create or replace function public._everpure_require_manager_or_admin(p_token text)
returns public.app_users
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
begin
  v_user := public._everpure_require_session(p_token);
  if v_user.role <> 'admin' and not (v_user.role = 'manager' and v_user.can_manage_daily_assignments) then
    raise exception 'Manager or CEO permission required.' using errcode = '42501';
  end if;
  return v_user;
end;
$$;

create or replace function public._everpure_create_session(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_raw text;
begin
  delete from public.app_sessions where expires_at <= now();
  v_raw := encode(gen_random_bytes(32), 'hex');
  insert into public.app_sessions (token_hash, user_id, expires_at)
  values (public._everpure_hash_token(v_raw), p_user_id, now() + interval '7 days');
  return v_raw;
end;
$$;

create or replace function public._everpure_resequence_route(p_route_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  with ordered as (
    select id, row_number() over (order by stop_order asc, created_at asc, id asc) as rn
    from public.route_stops
    where route_id = p_route_id
  )
  update public.route_stops rs
  set stop_order = ordered.rn
  from ordered
  where rs.id = ordered.id
    and rs.stop_order <> ordered.rn;
end;
$$;

create or replace function public._everpure_json_text_array(p_val jsonb)
returns text[]
language sql
immutable
as $$
  select case
    when p_val is null or jsonb_typeof(p_val) <> 'array' then '{}'::text[]
    else coalesce(array(select jsonb_array_elements_text(p_val)), '{}'::text[])
  end;
$$;

revoke all on function public._everpure_public_user_json(public.app_users) from anon, authenticated, public;
revoke all on function public._everpure_hash_token(text) from anon, authenticated, public;
revoke all on function public._everpure_require_session(text) from anon, authenticated, public;
revoke all on function public._everpure_require_admin(text) from anon, authenticated, public;
revoke all on function public._everpure_require_manager_or_admin(text) from anon, authenticated, public;
revoke all on function public._everpure_create_session(uuid) from anon, authenticated, public;
revoke all on function public._everpure_resequence_route(uuid) from anon, authenticated, public;
revoke all on function public._everpure_json_text_array(jsonb) from anon, authenticated, public;

-- -----------------------------------------------------------------------------
-- 5. BUILT-IN AUTHENTICATION RPCs
-- -----------------------------------------------------------------------------
create or replace function public.everpure_auth_status()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_initialized boolean;
begin
  select exists(select 1 from public.app_users where role = 'admin' and active = true)
    into v_initialized;
  return jsonb_build_object('initialized', v_initialized);
end;
$$;

create or replace function public.everpure_auth_setup(
  p_full_name text,
  p_username text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_full_name text := coalesce(nullif(btrim(p_full_name), ''), 'CEO / Owner');
  v_created public.app_users;
  v_token text;
begin
  perform pg_advisory_xact_lock(73918462051);

  if exists(select 1 from public.app_users where role = 'admin' and active = true) then
    raise exception 'CEO account is already set up. Please sign in.' using errcode = '42501';
  end if;
  if v_username !~ '^[a-z0-9._-]{3,40}$' then
    raise exception 'Username must be 3-40 characters (letters, numbers, dot, dash, underscore).' using errcode = '22023';
  end if;
  if p_password is null or length(p_password) < 6 then
    raise exception 'Password must be at least 6 characters.' using errcode = '22023';
  end if;

  insert into public.app_users (username, full_name, role, employee_id, can_manage_daily_assignments, password_hash, active)
  values (v_username, v_full_name, 'admin', null, true, crypt(p_password, gen_salt('bf')), true)
  returning * into v_created;

  v_token := public._everpure_create_session(v_created.id);
  return jsonb_build_object('token', v_token, 'user', public._everpure_public_user_json(v_created));
end;
$$;

create or replace function public.everpure_auth_login(
  p_username text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_user public.app_users;
  v_token text;
begin
  if v_username = '' or p_password is null or p_password = '' then
    raise exception 'Enter both username and password.' using errcode = '22023';
  end if;

  select * into v_user from public.app_users where username = v_username;
  if not found then
    raise exception 'Invalid username or password.' using errcode = '28000';
  end if;

  if v_user.locked_until is not null and v_user.locked_until > now() then
    raise exception 'Too many failed attempts. Please wait 10 minutes and try again.' using errcode = '28000';
  end if;

  if not v_user.active or v_user.password_hash <> crypt(p_password, v_user.password_hash) then
    update public.app_users
    set failed_attempts = case when locked_until is not null and locked_until <= now() then 1 else failed_attempts + 1 end,
        locked_until = case
          when (case when locked_until is not null and locked_until <= now() then 1 else failed_attempts + 1 end) >= 10
            then now() + interval '10 minutes'
          else null
        end
    where id = v_user.id;
    raise exception 'Invalid username or password.' using errcode = '28000';
  end if;

  update public.app_users set failed_attempts = 0, locked_until = null where id = v_user.id;
  v_token := public._everpure_create_session(v_user.id);
  return jsonb_build_object('token', v_token, 'user', public._everpure_public_user_json(v_user));
end;
$$;

create or replace function public.everpure_auth_me(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
begin
  v_user := public._everpure_require_session(p_token);
  return jsonb_build_object('user', public._everpure_public_user_json(v_user));
end;
$$;

create or replace function public.everpure_auth_logout(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_token is not null and length(p_token) >= 32 then
    delete from public.app_sessions where token_hash = public._everpure_hash_token(p_token);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. CEO-ONLY LOGIN ACCOUNT MANAGEMENT RPCs
-- -----------------------------------------------------------------------------
create or replace function public.everpure_list_users(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_admin(p_token);
  return jsonb_build_object(
    'users',
    coalesce((select jsonb_agg(public._everpure_public_user_json(u) order by u.created_at asc) from public.app_users u), '[]'::jsonb)
  );
end;
$$;

create or replace function public.everpure_create_user(
  p_token text,
  p_full_name text,
  p_username text,
  p_password text,
  p_role text,
  p_employee_id uuid default null,
  p_can_manage boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_full_name text := btrim(coalesce(p_full_name, ''));
  v_role public.user_role;
  v_created public.app_users;
begin
  perform public._everpure_require_admin(p_token);

  if v_username !~ '^[a-z0-9._-]{3,40}$' then
    raise exception 'Username must be 3-40 characters (letters, numbers, dot, dash, underscore).' using errcode = '22023';
  end if;
  if v_full_name = '' then
    raise exception 'Full name is required.' using errcode = '22023';
  end if;
  if p_role not in ('admin', 'manager', 'driver') then
    raise exception 'Role must be admin, manager, or driver.' using errcode = '22023';
  end if;
  if p_password is null or length(p_password) < 6 then
    raise exception 'Password must be at least 6 characters.' using errcode = '22023';
  end if;
  if exists(select 1 from public.app_users where username = v_username) then
    raise exception 'Username "%" is already taken.', v_username using errcode = '23505';
  end if;

  v_role := p_role::public.user_role;

  insert into public.app_users (username, full_name, role, employee_id, can_manage_daily_assignments, password_hash, active)
  values (
    v_username,
    v_full_name,
    v_role,
    p_employee_id,
    case when v_role = 'admin' then true when v_role = 'manager' then coalesce(p_can_manage, false) else false end,
    crypt(p_password, gen_salt('bf')),
    true
  )
  returning * into v_created;

  return jsonb_build_object('user', public._everpure_public_user_json(v_created));
end;
$$;

create or replace function public.everpure_reset_password(
  p_token text,
  p_user_id uuid,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.app_users;
  v_updated public.app_users;
begin
  v_caller := public._everpure_require_admin(p_token);
  if p_new_password is null or length(p_new_password) < 6 then
    raise exception 'New password must be at least 6 characters.' using errcode = '22023';
  end if;

  update public.app_users
  set password_hash = crypt(p_new_password, gen_salt('bf')),
      failed_attempts = 0,
      locked_until = null
  where id = p_user_id
  returning * into v_updated;

  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;

  if v_caller.id <> p_user_id then
    delete from public.app_sessions where user_id = p_user_id;
  end if;

  return jsonb_build_object('user', public._everpure_public_user_json(v_updated));
end;
$$;

create or replace function public.everpure_update_user(
  p_token text,
  p_user_id uuid,
  p_full_name text default null,
  p_role text default null,
  p_employee_id uuid default null,
  p_can_manage boolean default null,
  p_active boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_target public.app_users;
  v_next_role public.user_role;
  v_next_active boolean;
  v_other_admins integer;
  v_updated public.app_users;
begin
  perform public._everpure_require_admin(p_token);

  select * into v_target from public.app_users where id = p_user_id;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  if p_role is not null and p_role not in ('admin', 'manager', 'driver') then
    raise exception 'Invalid role.' using errcode = '22023';
  end if;

  v_next_role := case when p_role is not null then p_role::public.user_role else v_target.role end;
  v_next_active := coalesce(p_active, v_target.active);

  if v_target.role = 'admin' and v_target.active and (not v_next_active or v_next_role <> 'admin') then
    select count(*) into v_other_admins
    from public.app_users where id <> p_user_id and role = 'admin' and active = true;
    if v_other_admins = 0 then
      raise exception 'Cannot disable or demote the last active CEO / Owner account.' using errcode = '22023';
    end if;
  end if;

  update public.app_users
  set full_name = coalesce(nullif(btrim(p_full_name), ''), full_name),
      role = v_next_role,
      employee_id = coalesce(p_employee_id, employee_id),
      can_manage_daily_assignments = case
        when v_next_role = 'admin' then true
        when p_can_manage is not null then p_can_manage
        else can_manage_daily_assignments
      end,
      active = v_next_active
  where id = p_user_id
  returning * into v_updated;

  if p_active = false then
    delete from public.app_sessions where user_id = p_user_id;
  end if;

  return jsonb_build_object('user', public._everpure_public_user_json(v_updated));
end;
$$;

create or replace function public.everpure_delete_user(
  p_token text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.app_users;
  v_target public.app_users;
  v_other_admins integer;
begin
  v_caller := public._everpure_require_admin(p_token);
  if v_caller.id = p_user_id then
    raise exception 'You cannot delete the account you are signed in with.' using errcode = '22023';
  end if;

  select * into v_target from public.app_users where id = p_user_id;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;

  if v_target.role = 'admin' and v_target.active then
    select count(*) into v_other_admins
    from public.app_users where id <> p_user_id and role = 'admin' and active = true;
    if v_other_admins = 0 then
      raise exception 'Cannot delete the last active CEO / Owner account.' using errcode = '22023';
    end if;
  end if;

  delete from public.app_sessions where user_id = p_user_id;
  delete from public.app_users where id = p_user_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. FULL WORKSPACE LOADER (SCOPED BY ROLE)
-- -----------------------------------------------------------------------------
create or replace function public.everpure_fetch_dataset(
  p_token text,
  p_service_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
  v_date date := coalesce(p_service_date, current_date);
begin
  v_user := public._everpure_require_session(p_token);

  if v_user.role = 'driver' then
    return jsonb_build_object(
      'serviceDate', v_date::text,
      'employees', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id, 'employeeCode', e.employee_code, 'fullName', e.full_name,
          'phone', e.phone, 'role', e.role, 'active', e.active, 'notes', e.notes
        ) order by e.full_name)
        from public.employees e
        where e.id = v_user.employee_id
      ), '[]'::jsonb),
      'vehicles', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', v.id, 'name', v.name, 'registrationNo', v.registration_no,
          'capacityBottles', v.capacity_bottles, 'defaultDriverId', v.default_driver_id,
          'defaultHelperId', v.default_helper_id, 'status', v.status, 'notes', v.notes
        ) order by v.name)
        from public.vehicles v
        where v.id in (select vehicle_id from public.daily_route_assignments where service_date = v_date and driver_id = v_user.employee_id and vehicle_id is not null)
      ), '[]'::jsonb),
      'routes', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id, 'routeCode', r.route_code, 'name', r.name, 'areaSummary', r.area_summary,
          'deliveryDays', to_jsonb(r.delivery_days), 'defaultVehicleId', r.default_vehicle_id,
          'defaultDriverId', r.default_driver_id, 'defaultHelperId', r.default_helper_id,
          'active', r.active, 'sequenceVersion', r.sequence_version
        ) order by r.route_code)
        from public.routes r
        where r.id in (select route_id from public.daily_route_assignments where service_date = v_date and driver_id = v_user.employee_id)
      ), '[]'::jsonb),
      'routeStops', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', rs.id, 'routeId', rs.route_id, 'customerId', rs.customer_id,
          'stopOrder', rs.stop_order, 'expectedBottlesOverride', rs.expected_bottles_override
        ) order by rs.stop_order)
        from public.route_stops rs
        where rs.route_id in (select route_id from public.daily_route_assignments where service_date = v_date and driver_id = v_user.employee_id)
      ), '[]'::jsonb),
      'customers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id, 'originalCustomerId', c.original_customer_id, 'name', c.name,
          'phone', c.phone, 'address', c.address, 'area', c.area,
          'latitude', c.latitude, 'longitude', c.longitude, 'googleMapsUrl', c.google_maps_url,
          'assignedRouteId', c.assigned_route_id, 'deliveryDays', to_jsonb(c.delivery_days),
          'expectedBottles', c.expected_bottles, 'active', c.active
        ) order by c.original_customer_id)
        from public.customers c
        where c.id in (
          select ds.customer_id from public.daily_stop_status ds
          join public.daily_route_assignments da on da.id = ds.assignment_id
          where da.service_date = v_date and da.driver_id = v_user.employee_id
        )
      ), '[]'::jsonb),
      'dailyAssignments', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', da.id, 'serviceDate', da.service_date::text, 'routeId', da.route_id,
          'tripNumber', da.trip_number, 'vehicleId', da.vehicle_id, 'driverId', da.driver_id,
          'helperId', da.helper_id, 'status', da.status,
          'sequenceVersionSnapshot', da.sequence_version_snapshot, 'startedAt', da.started_at
        ) order by da.trip_number)
        from public.daily_route_assignments da
        where da.service_date = v_date and da.driver_id = v_user.employee_id
      ), '[]'::jsonb),
      'dailyStops', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', ds.id, 'assignmentId', ds.assignment_id, 'serviceDate', ds.service_date::text,
          'routeId', ds.route_id, 'customerId', ds.customer_id, 'stopOrder', ds.stop_order,
          'expectedBottles', ds.expected_bottles, 'deliveredBottles', ds.delivered_bottles,
          'status', ds.status, 'reason', ds.reason, 'skipAuthorized', ds.skip_authorized,
          'sequenceVersion', ds.sequence_version, 'clientMutationId', ds.client_mutation_id,
          'updatedAt', ds.updated_at
        ) order by ds.stop_order)
        from public.daily_stop_status ds
        join public.daily_route_assignments da on da.id = ds.assignment_id
        where da.service_date = v_date and da.driver_id = v_user.employee_id
      ), '[]'::jsonb)
    );
  end if;

  -- Admin & Manager receive full workspace state
  return jsonb_build_object(
    'serviceDate', v_date::text,
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'employeeCode', e.employee_code, 'fullName', e.full_name,
        'phone', e.phone, 'role', e.role, 'active', e.active, 'notes', e.notes
      ) order by e.full_name)
      from public.employees e
    ), '[]'::jsonb),
    'vehicles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'name', v.name, 'registrationNo', v.registration_no,
        'capacityBottles', v.capacity_bottles, 'defaultDriverId', v.default_driver_id,
        'defaultHelperId', v.default_helper_id, 'status', v.status, 'notes', v.notes
      ) order by v.name)
      from public.vehicles v
    ), '[]'::jsonb),
    'routes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'routeCode', r.route_code, 'name', r.name, 'areaSummary', r.area_summary,
        'deliveryDays', to_jsonb(r.delivery_days), 'defaultVehicleId', r.default_vehicle_id,
        'defaultDriverId', r.default_driver_id, 'defaultHelperId', r.default_helper_id,
        'active', r.active, 'sequenceVersion', r.sequence_version
      ) order by r.route_code)
      from public.routes r
    ), '[]'::jsonb),
    'routeStops', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rs.id, 'routeId', rs.route_id, 'customerId', rs.customer_id,
        'stopOrder', rs.stop_order, 'expectedBottlesOverride', rs.expected_bottles_override
      ) order by rs.stop_order)
      from public.route_stops rs
    ), '[]'::jsonb),
    'customers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'originalCustomerId', c.original_customer_id, 'name', c.name,
        'phone', c.phone, 'address', c.address, 'area', c.area,
        'latitude', c.latitude, 'longitude', c.longitude, 'googleMapsUrl', c.google_maps_url,
        'assignedRouteId', c.assigned_route_id, 'deliveryDays', to_jsonb(c.delivery_days),
        'expectedBottles', c.expected_bottles, 'active', c.active
      ) order by c.original_customer_id)
      from public.customers c
    ), '[]'::jsonb),
    'dailyAssignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', da.id, 'serviceDate', da.service_date::text, 'routeId', da.route_id,
        'tripNumber', da.trip_number, 'vehicleId', da.vehicle_id, 'driverId', da.driver_id,
        'helperId', da.helper_id, 'status', da.status,
        'sequenceVersionSnapshot', da.sequence_version_snapshot, 'startedAt', da.started_at
      ) order by da.trip_number)
      from public.daily_route_assignments da
      where da.service_date = v_date
    ), '[]'::jsonb),
    'dailyStops', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ds.id, 'assignmentId', ds.assignment_id, 'serviceDate', ds.service_date::text,
        'routeId', ds.route_id, 'customerId', ds.customer_id, 'stopOrder', ds.stop_order,
        'expectedBottles', ds.expected_bottles, 'deliveredBottles', ds.delivered_bottles,
        'status', ds.status, 'reason', ds.reason, 'skipAuthorized', ds.skip_authorized,
        'sequenceVersion', ds.sequence_version, 'clientMutationId', ds.client_mutation_id,
        'updatedAt', ds.updated_at
      ) order by ds.stop_order)
      from public.daily_stop_status ds
      where ds.service_date = v_date
    ), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. EMPLOYEES RPCs (CEO ONLY)
-- -----------------------------------------------------------------------------
create or replace function public.everpure_save_employee(
  p_token text,
  p_id uuid default null,
  p_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
begin
  perform public._everpure_require_admin(p_token);

  if p_id is null then
    insert into public.employees (employee_code, full_name, phone, role, active, notes)
    values (
      upper(btrim(p_data->>'employeeCode')),
      btrim(p_data->>'fullName'),
      btrim(p_data->>'phone'),
      coalesce((p_data->>'role')::public.employee_role, 'driver'),
      coalesce((p_data->>'active')::boolean, true),
      nullif(btrim(coalesce(p_data->>'notes', '')), '')
    ) returning id into v_id;
  else
    update public.employees
    set employee_code = upper(btrim(p_data->>'employeeCode')),
        full_name = btrim(p_data->>'fullName'),
        phone = btrim(p_data->>'phone'),
        role = coalesce((p_data->>'role')::public.employee_role, role),
        active = coalesce((p_data->>'active')::boolean, active),
        notes = nullif(btrim(coalesce(p_data->>'notes', '')), '')
    where id = p_id
    returning id into v_id;
    if not found then
      raise exception 'Employee not found.' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.everpure_archive_employee(
  p_token text,
  p_employee_id uuid,
  p_active boolean,
  p_reassign_to_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_route_count integer;
begin
  perform public._everpure_require_admin(p_token);

  if not p_active then
    select count(*) into v_route_count from public.routes where default_driver_id = p_employee_id;
    if v_route_count > 0 and p_reassign_to_id is null then
      raise exception 'Reassign all routes before archiving this salesman.' using errcode = '22023';
    end if;
    if p_reassign_to_id is not null then
      update public.routes set default_driver_id = p_reassign_to_id where default_driver_id = p_employee_id;
      update public.daily_route_assignments set driver_id = p_reassign_to_id where driver_id = p_employee_id;
    end if;
  end if;

  update public.employees set active = p_active where id = p_employee_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_delete_employee(
  p_token text,
  p_employee_id uuid,
  p_reassign_to_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_route_count integer;
begin
  perform public._everpure_require_admin(p_token);

  select count(*) into v_route_count from public.routes where default_driver_id = p_employee_id;
  if v_route_count > 0 and p_reassign_to_id is null then
    raise exception 'Reassign all routes before deleting this salesman.' using errcode = '22023';
  end if;

  if p_reassign_to_id is not null then
    update public.routes set default_driver_id = p_reassign_to_id where default_driver_id = p_employee_id;
    update public.daily_route_assignments set driver_id = p_reassign_to_id where driver_id = p_employee_id;
  end if;

  update public.routes set default_helper_id = null where default_helper_id = p_employee_id;
  update public.daily_route_assignments set helper_id = null where helper_id = p_employee_id;
  update public.vehicles set default_driver_id = null where default_driver_id = p_employee_id;
  update public.vehicles set default_helper_id = null where default_helper_id = p_employee_id;
  delete from public.employees where id = p_employee_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. VEHICLES RPCs (CEO ONLY)
-- -----------------------------------------------------------------------------
create or replace function public.everpure_save_vehicle(
  p_token text,
  p_id uuid default null,
  p_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
begin
  perform public._everpure_require_admin(p_token);

  if p_id is null then
    insert into public.vehicles (name, registration_no, capacity_bottles, default_driver_id, default_helper_id, status, notes)
    values (
      btrim(p_data->>'name'),
      nullif(btrim(coalesce(p_data->>'registrationNo', '')), ''),
      greatest(1, coalesce((p_data->>'capacityBottles')::integer, 1)),
      nullif(p_data->>'defaultDriverId', '')::uuid,
      nullif(p_data->>'defaultHelperId', '')::uuid,
      coalesce((p_data->>'status')::public.vehicle_status, 'active'),
      nullif(btrim(coalesce(p_data->>'notes', '')), '')
    ) returning id into v_id;
  else
    update public.vehicles
    set name = btrim(p_data->>'name'),
        registration_no = nullif(btrim(coalesce(p_data->>'registrationNo', '')), ''),
        capacity_bottles = greatest(1, coalesce((p_data->>'capacityBottles')::integer, 1)),
        default_driver_id = nullif(p_data->>'defaultDriverId', '')::uuid,
        default_helper_id = nullif(p_data->>'defaultHelperId', '')::uuid,
        status = coalesce((p_data->>'status')::public.vehicle_status, status),
        notes = nullif(btrim(coalesce(p_data->>'notes', '')), '')
    where id = p_id
    returning id into v_id;
    if not found then
      raise exception 'Vehicle not found.' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.everpure_set_vehicle_status(
  p_token text,
  p_vehicle_id uuid,
  p_status public.vehicle_status
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_admin(p_token);
  update public.vehicles set status = p_status where id = p_vehicle_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_delete_vehicle(
  p_token text,
  p_vehicle_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_admin(p_token);
  update public.routes set default_vehicle_id = null where default_vehicle_id = p_vehicle_id;
  update public.daily_route_assignments set vehicle_id = null where vehicle_id = p_vehicle_id;
  delete from public.vehicles where id = p_vehicle_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 10. ROUTES & STOP ORDER RPCs (CEO ONLY)
-- -----------------------------------------------------------------------------
create or replace function public.everpure_save_route(
  p_token text,
  p_id uuid default null,
  p_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
begin
  perform public._everpure_require_admin(p_token);

  if p_id is null then
    insert into public.routes (route_code, name, area_summary, delivery_days, default_vehicle_id, default_driver_id, default_helper_id, active)
    values (
      upper(btrim(p_data->>'routeCode')),
      btrim(p_data->>'name'),
      coalesce(btrim(p_data->>'areaSummary'), ''),
      public._everpure_json_text_array(p_data->'deliveryDays'),
      nullif(p_data->>'defaultVehicleId', '')::uuid,
      nullif(p_data->>'defaultDriverId', '')::uuid,
      nullif(p_data->>'defaultHelperId', '')::uuid,
      coalesce((p_data->>'active')::boolean, true)
    ) returning id into v_id;
  else
    update public.routes
    set route_code = upper(btrim(p_data->>'routeCode')),
        name = btrim(p_data->>'name'),
        area_summary = coalesce(btrim(p_data->>'areaSummary'), ''),
        delivery_days = public._everpure_json_text_array(p_data->'deliveryDays'),
        default_vehicle_id = nullif(p_data->>'defaultVehicleId', '')::uuid,
        default_driver_id = nullif(p_data->>'defaultDriverId', '')::uuid,
        default_helper_id = nullif(p_data->>'defaultHelperId', '')::uuid,
        active = coalesce((p_data->>'active')::boolean, active)
    where id = p_id
    returning id into v_id;
    if not found then
      raise exception 'Route not found.' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.everpure_reorder_route_stops(
  p_token text,
  p_route_id uuid,
  p_customer_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cid uuid;
  v_idx integer := 0;
  v_other_route uuid;
begin
  perform public._everpure_require_admin(p_token);

  -- Remove placed customers from any other route so every customer stays on one route
  if p_customer_ids is not null and array_length(p_customer_ids, 1) > 0 then
    for v_other_route in
      select distinct route_id from public.route_stops
      where route_id <> p_route_id and customer_id = any(p_customer_ids)
    loop
      delete from public.route_stops where route_id = v_other_route and customer_id = any(p_customer_ids);
      perform public._everpure_resequence_route(v_other_route);
      update public.routes set sequence_version = sequence_version + 1 where id = v_other_route;
    end loop;
  end if;

  delete from public.route_stops where route_id = p_route_id;

  if p_customer_ids is not null then
    foreach v_cid in array p_customer_ids loop
      v_idx := v_idx + 1;
      insert into public.route_stops (route_id, customer_id, stop_order)
      values (p_route_id, v_cid, v_idx)
      on conflict (route_id, customer_id) do update set stop_order = excluded.stop_order;
      update public.customers set assigned_route_id = p_route_id where id = v_cid;
    end loop;
  end if;

  update public.routes set sequence_version = sequence_version + 1 where id = p_route_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_move_customer_to_route(
  p_token text,
  p_customer_id uuid,
  p_from_route_id uuid,
  p_to_route_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_next_order integer;
begin
  perform public._everpure_require_admin(p_token);
  if p_to_route_id is null or p_from_route_id = p_to_route_id then
    return jsonb_build_object('ok', true);
  end if;

  delete from public.route_stops where customer_id = p_customer_id and route_id <> p_to_route_id;
  if p_from_route_id is not null then
    perform public._everpure_resequence_route(p_from_route_id);
    update public.routes set sequence_version = sequence_version + 1 where id = p_from_route_id;
  end if;

  if not exists(select 1 from public.route_stops where route_id = p_to_route_id and customer_id = p_customer_id) then
    select coalesce(max(stop_order), 0) + 1 into v_next_order from public.route_stops where route_id = p_to_route_id;
    insert into public.route_stops (route_id, customer_id, stop_order) values (p_to_route_id, p_customer_id, v_next_order);
  end if;

  update public.customers set assigned_route_id = p_to_route_id where id = p_customer_id;
  update public.routes set sequence_version = sequence_version + 1 where id = p_to_route_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_toggle_route_active(
  p_token text,
  p_route_id uuid,
  p_active boolean,
  p_move_customers_to_route_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_count integer;
  v_cid uuid;
  v_next_order integer;
begin
  perform public._everpure_require_admin(p_token);

  if not p_active then
    select count(*) into v_count from public.customers where assigned_route_id = p_route_id;
    if v_count > 0 and p_move_customers_to_route_id is null then
      raise exception 'Choose a destination route for existing customers before archiving this route.' using errcode = '22023';
    end if;

    if p_move_customers_to_route_id is not null then
      select coalesce(max(stop_order), 0) into v_next_order from public.route_stops where route_id = p_move_customers_to_route_id;
      for v_cid in select id from public.customers where assigned_route_id = p_route_id order by original_customer_id loop
        if not exists(select 1 from public.route_stops where route_id = p_move_customers_to_route_id and customer_id = v_cid) then
          v_next_order := v_next_order + 1;
          insert into public.route_stops (route_id, customer_id, stop_order) values (p_move_customers_to_route_id, v_cid, v_next_order);
        end if;
      end loop;
      delete from public.route_stops where route_id = p_route_id;
      update public.customers set assigned_route_id = p_move_customers_to_route_id where assigned_route_id = p_route_id;
      update public.routes set sequence_version = sequence_version + 1 where id = p_move_customers_to_route_id;
    end if;
  end if;

  update public.routes set active = p_active, sequence_version = sequence_version + 1 where id = p_route_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_delete_route(
  p_token text,
  p_route_id uuid,
  p_move_customers_to_route_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_count integer;
  v_cid uuid;
  v_next_order integer;
begin
  perform public._everpure_require_admin(p_token);

  select count(*) into v_count from public.customers where assigned_route_id = p_route_id;
  if v_count > 0 and p_move_customers_to_route_id is null then
    raise exception 'Choose a destination route for existing customers before deleting this route.' using errcode = '22023';
  end if;

  if p_move_customers_to_route_id is not null then
    select coalesce(max(stop_order), 0) into v_next_order from public.route_stops where route_id = p_move_customers_to_route_id;
    for v_cid in select id from public.customers where assigned_route_id = p_route_id order by original_customer_id loop
      if not exists(select 1 from public.route_stops where route_id = p_move_customers_to_route_id and customer_id = v_cid) then
        v_next_order := v_next_order + 1;
        insert into public.route_stops (route_id, customer_id, stop_order) values (p_move_customers_to_route_id, v_cid, v_next_order);
      end if;
    end loop;
    update public.customers set assigned_route_id = p_move_customers_to_route_id where assigned_route_id = p_route_id;
    update public.routes set sequence_version = sequence_version + 1 where id = p_move_customers_to_route_id;
  end if;

  delete from public.routes where id = p_route_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 11. CUSTOMERS RPCs
-- -----------------------------------------------------------------------------
create or replace function public.everpure_save_customer(
  p_token text,
  p_id uuid default null,
  p_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_route_id uuid := nullif(p_data->>'assignedRouteId', '')::uuid;
  v_prev_route_id uuid;
  v_id uuid;
  v_next_order integer;
begin
  perform public._everpure_require_admin(p_token);
  if v_route_id is null then
    raise exception 'Every customer must be assigned to a route.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.customers (
      original_customer_id, name, phone, address, area, latitude, longitude,
      google_maps_url, assigned_route_id, delivery_days, expected_bottles, active
    ) values (
      btrim(p_data->>'originalCustomerId'),
      btrim(p_data->>'name'),
      btrim(p_data->>'phone'),
      btrim(p_data->>'address'),
      btrim(p_data->>'area'),
      nullif(p_data->>'latitude', '')::double precision,
      nullif(p_data->>'longitude', '')::double precision,
      nullif(btrim(coalesce(p_data->>'googleMapsUrl', '')), ''),
      v_route_id,
      public._everpure_json_text_array(p_data->'deliveryDays'),
      greatest(0, coalesce((p_data->>'expectedBottles')::integer, 0)),
      coalesce((p_data->>'active')::boolean, true)
    ) returning id into v_id;
  else
    select assigned_route_id into v_prev_route_id from public.customers where id = p_id;
    update public.customers
    set original_customer_id = btrim(p_data->>'originalCustomerId'),
        name = btrim(p_data->>'name'),
        phone = btrim(p_data->>'phone'),
        address = btrim(p_data->>'address'),
        area = btrim(p_data->>'area'),
        latitude = nullif(p_data->>'latitude', '')::double precision,
        longitude = nullif(p_data->>'longitude', '')::double precision,
        google_maps_url = nullif(btrim(coalesce(p_data->>'googleMapsUrl', '')), ''),
        assigned_route_id = v_route_id,
        delivery_days = public._everpure_json_text_array(p_data->'deliveryDays'),
        expected_bottles = greatest(0, coalesce((p_data->>'expectedBottles')::integer, 0)),
        active = coalesce((p_data->>'active')::boolean, active)
    where id = p_id
    returning id into v_id;
    if not found then
      raise exception 'Customer not found.' using errcode = 'P0002';
    end if;
  end if;

  if v_prev_route_id is not null and v_prev_route_id <> v_route_id then
    delete from public.route_stops where route_id = v_prev_route_id and customer_id = v_id;
    perform public._everpure_resequence_route(v_prev_route_id);
    update public.routes set sequence_version = sequence_version + 1 where id = v_prev_route_id;
  end if;

  if not exists(select 1 from public.route_stops where route_id = v_route_id and customer_id = v_id) then
    select coalesce(max(stop_order), 0) + 1 into v_next_order from public.route_stops where route_id = v_route_id;
    insert into public.route_stops (route_id, customer_id, stop_order) values (v_route_id, v_id, v_next_order);
    update public.routes set sequence_version = sequence_version + 1 where id = v_route_id;
  end if;

  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.everpure_update_customer_coords(
  p_token text,
  p_customer_id uuid,
  p_lat double precision,
  p_lng double precision
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_manager_or_admin(p_token);
  update public.customers set latitude = p_lat, longitude = p_lng where id = p_customer_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_set_customer_active(
  p_token text,
  p_customer_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_admin(p_token);
  update public.customers set active = p_active where id = p_customer_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_delete_customer(
  p_token text,
  p_customer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_route_id uuid;
begin
  perform public._everpure_require_admin(p_token);
  for v_route_id in select distinct route_id from public.route_stops where customer_id = p_customer_id loop
    delete from public.route_stops where route_id = v_route_id and customer_id = p_customer_id;
    perform public._everpure_resequence_route(v_route_id);
    update public.routes set sequence_version = sequence_version + 1 where id = v_route_id;
  end loop;
  delete from public.customers where id = p_customer_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_bulk_upsert_customers(
  p_token text,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row jsonb;
  v_existing public.customers;
  v_route_id uuid;
  v_default_route_id uuid;
  v_cust_id uuid;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_next_order integer;
begin
  perform public._everpure_require_admin(p_token);

  select id into v_default_route_id from public.routes order by route_code asc limit 1;
  if v_default_route_id is null then
    raise exception 'Create at least one route before importing customers.' using errcode = '22023';
  end if;

  for v_row in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(btrim(v_row->>'originalCustomerId'), '') = '';

    v_route_id := null;
    if coalesce(btrim(v_row->>'routeCode'), '') <> '' then
      select id into v_route_id from public.routes where upper(route_code) = upper(btrim(v_row->>'routeCode')) limit 1;
    end if;

    select * into v_existing from public.customers
    where upper(original_customer_id) = upper(btrim(v_row->>'originalCustomerId')) limit 1;

    if found then
      v_updated := v_updated + 1;
      v_route_id := coalesce(v_route_id, v_existing.assigned_route_id, v_default_route_id);
      update public.customers
      set name = btrim(v_row->>'name'),
          phone = btrim(v_row->>'phone'),
          address = btrim(v_row->>'address'),
          area = btrim(v_row->>'area'),
          latitude = coalesce(nullif(v_row->>'latitude', '')::double precision, latitude),
          longitude = coalesce(nullif(v_row->>'longitude', '')::double precision, longitude),
          google_maps_url = coalesce(nullif(btrim(coalesce(v_row->>'googleMapsUrl', '')), ''), google_maps_url),
          assigned_route_id = v_route_id,
          delivery_days = case
            when coalesce(array_length(public._everpure_json_text_array(v_row->'deliveryDays'), 1), 0) > 0
              then public._everpure_json_text_array(v_row->'deliveryDays')
            else delivery_days
          end,
          expected_bottles = greatest(0, coalesce((v_row->>'expectedBottles')::integer, expected_bottles)),
          active = coalesce((v_row->>'active')::boolean, active)
      where id = v_existing.id
      returning id into v_cust_id;

      if v_existing.assigned_route_id is not null and v_existing.assigned_route_id <> v_route_id then
        delete from public.route_stops where route_id = v_existing.assigned_route_id and customer_id = v_cust_id;
        perform public._everpure_resequence_route(v_existing.assigned_route_id);
        update public.routes set sequence_version = sequence_version + 1 where id = v_existing.assigned_route_id;
      end if;
    else
      v_inserted := v_inserted + 1;
      v_route_id := coalesce(v_route_id, v_default_route_id);
      insert into public.customers (
        original_customer_id, name, phone, address, area, latitude, longitude,
        google_maps_url, assigned_route_id, delivery_days, expected_bottles, active
      ) values (
        btrim(v_row->>'originalCustomerId'),
        btrim(v_row->>'name'),
        btrim(v_row->>'phone'),
        btrim(v_row->>'address'),
        btrim(v_row->>'area'),
        nullif(v_row->>'latitude', '')::double precision,
        nullif(v_row->>'longitude', '')::double precision,
        nullif(btrim(coalesce(v_row->>'googleMapsUrl', '')), ''),
        v_route_id,
        public._everpure_json_text_array(v_row->'deliveryDays'),
        greatest(0, coalesce((v_row->>'expectedBottles')::integer, 0)),
        coalesce((v_row->>'active')::boolean, true)
      ) returning id into v_cust_id;
    end if;

    if not exists(select 1 from public.route_stops where route_id = v_route_id and customer_id = v_cust_id) then
      select coalesce(max(stop_order), 0) + 1 into v_next_order from public.route_stops where route_id = v_route_id;
      insert into public.route_stops (route_id, customer_id, stop_order) values (v_route_id, v_cust_id, v_next_order);
      update public.routes set sequence_version = sequence_version + 1 where id = v_route_id;
    end if;
  end loop;

  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated);
end;
$$;

-- -----------------------------------------------------------------------------
-- 12. DAILY OPERATIONS & DRIVER EXECUTION RPCs
-- -----------------------------------------------------------------------------
create or replace function public.everpure_create_daily_trip(
  p_token text,
  p_route_id uuid,
  p_vehicle_id uuid default null,
  p_driver_id uuid default null,
  p_helper_id uuid default null,
  p_service_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_route public.routes;
  v_trip_no integer;
  v_assignment_id uuid;
  v_date date := coalesce(p_service_date, current_date);
begin
  perform public._everpure_require_manager_or_admin(p_token);

  select * into v_route from public.routes where id = p_route_id;
  if not found then
    raise exception 'Route not found.' using errcode = 'P0002';
  end if;

  select coalesce(max(trip_number), 0) + 1 into v_trip_no
  from public.daily_route_assignments
  where service_date = v_date and route_id = p_route_id;

  insert into public.daily_route_assignments (
    service_date, route_id, trip_number, vehicle_id, driver_id, helper_id, status, sequence_version_snapshot
  ) values (
    v_date, p_route_id, v_trip_no, p_vehicle_id, p_driver_id, p_helper_id, 'planned', v_route.sequence_version
  ) returning id into v_assignment_id;

  insert into public.daily_stop_status (
    assignment_id, service_date, route_id, customer_id, stop_order,
    expected_bottles, delivered_bottles, status, skip_authorized, sequence_version
  )
  select
    v_assignment_id, v_date, p_route_id, rs.customer_id,
    row_number() over (order by rs.stop_order asc),
    coalesce(rs.expected_bottles_override, c.expected_bottles, 0),
    0, 'pending', false, v_route.sequence_version
  from public.route_stops rs
  join public.customers c on c.id = rs.customer_id
  where rs.route_id = p_route_id and c.active = true
  order by rs.stop_order asc;

  return jsonb_build_object('id', v_assignment_id, 'tripNumber', v_trip_no);
end;
$$;

create or replace function public.everpure_generate_today_assignments(
  p_token text,
  p_service_date date default current_date,
  p_weekday text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_route public.routes;
  v_created integer := 0;
  v_date date := coalesce(p_service_date, current_date);
begin
  perform public._everpure_require_manager_or_admin(p_token);

  for v_route in
    select * from public.routes
    where active = true
      and (array_length(delivery_days, 1) is null or p_weekday = '' or p_weekday = any(delivery_days))
    order by route_code asc
  loop
    if not exists(select 1 from public.daily_route_assignments where service_date = v_date and route_id = v_route.id) then
      perform public.everpure_create_daily_trip(
        p_token, v_route.id, v_route.default_vehicle_id, v_route.default_driver_id, v_route.default_helper_id, v_date
      );
      v_created := v_created + 1;
    end if;
  end loop;

  return jsonb_build_object('created', v_created);
end;
$$;

create or replace function public.everpure_reassign_assignment(
  p_token text,
  p_assignment_id uuid,
  p_driver_id uuid default null,
  p_helper_id uuid default null,
  p_vehicle_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_manager_or_admin(p_token);
  update public.daily_route_assignments
  set driver_id = p_driver_id,
      helper_id = p_helper_id,
      vehicle_id = p_vehicle_id
  where id = p_assignment_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_assign_route_salesman(
  p_token text,
  p_route_id uuid,
  p_salesman_id uuid,
  p_service_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_manager_or_admin(p_token);
  if p_salesman_id is null then
    raise exception 'Every route must stay assigned to a salesman.' using errcode = '22023';
  end if;
  update public.routes set default_driver_id = p_salesman_id where id = p_route_id;
  update public.daily_route_assignments set driver_id = p_salesman_id
  where route_id = p_route_id and service_date = coalesce(p_service_date, current_date);
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_authorize_stop_skip(
  p_token text,
  p_stop_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_admin(p_token);
  update public.daily_stop_status
  set status = 'skipped_by_admin',
      skip_authorized = true,
      delivered_bottles = 0,
      reason = 'Skipped by Admin authorization'
  where id = p_stop_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_close_daily_route(
  p_token text,
  p_assignment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._everpure_require_manager_or_admin(p_token);
  delete from public.daily_stop_status where assignment_id = p_assignment_id;
  delete from public.daily_route_assignments where id = p_assignment_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_close_service_day(
  p_token text,
  p_service_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_date date := coalesce(p_service_date, current_date);
begin
  perform public._everpure_require_manager_or_admin(p_token);
  delete from public.daily_stop_status where service_date = v_date;
  delete from public.daily_route_assignments where service_date = v_date;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_start_route(
  p_token text,
  p_assignment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
  v_assignment public.daily_route_assignments;
begin
  v_user := public._everpure_require_session(p_token);
  select * into v_assignment from public.daily_route_assignments where id = p_assignment_id;
  if not found then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;
  if v_user.role = 'driver' and v_assignment.driver_id is distinct from v_user.employee_id then
    raise exception 'You can only start your own assigned route.' using errcode = '42501';
  end if;

  update public.daily_route_assignments
  set status = 'in_progress',
      started_at = coalesce(started_at, now())
  where id = p_assignment_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.everpure_record_stop_outcome(
  p_token text,
  p_stop_id uuid,
  p_status public.delivery_status,
  p_delivered_bottles integer,
  p_reason text default null,
  p_mutation_id text default null,
  p_expected_sequence_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
  v_stop public.daily_stop_status;
  v_assignment public.daily_route_assignments;
  v_route public.routes;
begin
  v_user := public._everpure_require_session(p_token);

  if p_mutation_id is not null and exists(select 1 from public.daily_stop_status where client_mutation_id = p_mutation_id) then
    return jsonb_build_object('result', 'duplicate_ignored');
  end if;

  select * into v_stop from public.daily_stop_status where id = p_stop_id;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  select * into v_assignment from public.daily_route_assignments where id = v_stop.assignment_id;
  if v_user.role = 'driver' and v_assignment.driver_id is distinct from v_user.employee_id then
    raise exception 'You can only update stops on your own route.' using errcode = '42501';
  end if;

  if p_status = 'skipped_by_admin' and v_user.role <> 'admin' then
    raise exception 'Only the CEO / Owner can authorize skipping a stop.' using errcode = '42501';
  end if;

  select * into v_route from public.routes where id = v_stop.route_id;
  if p_expected_sequence_version is not null and v_route.sequence_version > p_expected_sequence_version then
    return jsonb_build_object(
      'result', 'conflict_sequence_changed',
      'server_sequence_version', v_route.sequence_version
    );
  end if;

  update public.daily_stop_status
  set status = p_status,
      delivered_bottles = greatest(0, coalesce(p_delivered_bottles, 0)),
      reason = nullif(btrim(coalesce(p_reason, '')), ''),
      skip_authorized = case when p_status = 'skipped_by_admin' then true else skip_authorized end,
      client_mutation_id = p_mutation_id
  where id = p_stop_id;

  return jsonb_build_object('result', 'synced');
end;
$$;

create or replace function public.everpure_undo_stop_outcome(
  p_token text,
  p_stop_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.app_users;
  v_stop public.daily_stop_status;
  v_assignment public.daily_route_assignments;
begin
  v_user := public._everpure_require_session(p_token);

  select * into v_stop from public.daily_stop_status where id = p_stop_id;
  if not found then
    return jsonb_build_object('ok', true);
  end if;

  select * into v_assignment from public.daily_route_assignments where id = v_stop.assignment_id;
  if v_user.role = 'driver' and v_assignment.driver_id is distinct from v_user.employee_id then
    raise exception 'You can only undo stops on your own route.' using errcode = '42501';
  end if;

  if v_stop.status = 'skipped_by_admin' and v_user.role <> 'admin' then
    raise exception 'Admin-skipped stops can only be changed by the CEO / Owner.' using errcode = '42501';
  end if;

  update public.daily_stop_status
  set status = 'pending',
      delivered_bottles = 0,
      reason = null,
      client_mutation_id = null
  where id = p_stop_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 13. TRANSACTIONAL BACKUP RESTORE (CEO ONLY)
-- -----------------------------------------------------------------------------
create or replace function public.everpure_restore_workspace_backup(
  p_token text,
  p_dataset jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row jsonb;
  v_id uuid;
  v_emp_map jsonb := '{}'::jsonb;
  v_veh_map jsonb := '{}'::jsonb;
  v_route_map jsonb := '{}'::jsonb;
  v_cust_map jsonb := '{}'::jsonb;
  v_assign_map jsonb := '{}'::jsonb;
  v_user_emp_codes jsonb := '{}'::jsonb;
  v_user_key text;
  v_emp_code text;
  v_relink_emp_id uuid;
begin
  perform public._everpure_require_admin(p_token);

  -- Preserve login account -> employee links by employee_code across restore
  select coalesce(jsonb_object_agg(u.id::text, upper(e.employee_code)), '{}'::jsonb)
    into v_user_emp_codes
  from public.app_users u
  join public.employees e on e.id = u.employee_id;

  -- Clear operational tables (NEVER touch app_users or app_sessions!)
  delete from public.daily_stop_status;
  delete from public.daily_route_assignments;
  delete from public.route_stops;
  delete from public.customers;
  delete from public.routes;
  delete from public.vehicles;
  delete from public.employees;

  for v_row in select * from jsonb_array_elements(coalesce(p_dataset->'employees', '[]'::jsonb)) loop
    insert into public.employees (employee_code, full_name, phone, role, active, notes)
    values (
      upper(btrim(v_row->>'employeeCode')),
      btrim(v_row->>'fullName'),
      btrim(v_row->>'phone'),
      coalesce((v_row->>'role')::public.employee_role, 'driver'),
      coalesce((v_row->>'active')::boolean, true),
      nullif(btrim(coalesce(v_row->>'notes', '')), '')
    ) returning id into v_id;
    if coalesce(v_row->>'id', '') <> '' then
      v_emp_map := jsonb_set(v_emp_map, array[v_row->>'id'], to_jsonb(v_id::text));
    end if;
  end loop;

  -- Restore login account -> employee links where employee_code still exists
  for v_user_key, v_emp_code in select key, value from jsonb_each_text(v_user_emp_codes) loop
    select id into v_relink_emp_id from public.employees where upper(employee_code) = v_emp_code limit 1;
    if v_relink_emp_id is not null then
      update public.app_users set employee_id = v_relink_emp_id where id = v_user_key::uuid;
    end if;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p_dataset->'vehicles', '[]'::jsonb)) loop
    insert into public.vehicles (name, registration_no, capacity_bottles, default_driver_id, default_helper_id, status, notes)
    values (
      btrim(v_row->>'name'),
      nullif(btrim(coalesce(v_row->>'registrationNo', '')), ''),
      greatest(1, coalesce((v_row->>'capacityBottles')::integer, 1)),
      nullif(v_emp_map->>(v_row->>'defaultDriverId'), '')::uuid,
      nullif(v_emp_map->>(v_row->>'defaultHelperId'), '')::uuid,
      coalesce((v_row->>'status')::public.vehicle_status, 'active'),
      nullif(btrim(coalesce(v_row->>'notes', '')), '')
    ) returning id into v_id;
    if coalesce(v_row->>'id', '') <> '' then
      v_veh_map := jsonb_set(v_veh_map, array[v_row->>'id'], to_jsonb(v_id::text));
    end if;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p_dataset->'routes', '[]'::jsonb)) loop
    insert into public.routes (route_code, name, area_summary, delivery_days, default_vehicle_id, default_driver_id, default_helper_id, active, sequence_version)
    values (
      upper(btrim(v_row->>'routeCode')),
      btrim(v_row->>'name'),
      coalesce(btrim(v_row->>'areaSummary'), ''),
      public._everpure_json_text_array(v_row->'deliveryDays'),
      nullif(v_veh_map->>(v_row->>'defaultVehicleId'), '')::uuid,
      nullif(v_emp_map->>(v_row->>'defaultDriverId'), '')::uuid,
      nullif(v_emp_map->>(v_row->>'defaultHelperId'), '')::uuid,
      coalesce((v_row->>'active')::boolean, true),
      greatest(1, coalesce((v_row->>'sequenceVersion')::integer, 1))
    ) returning id into v_id;
    if coalesce(v_row->>'id', '') <> '' then
      v_route_map := jsonb_set(v_route_map, array[v_row->>'id'], to_jsonb(v_id::text));
    end if;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p_dataset->'customers', '[]'::jsonb)) loop
    insert into public.customers (
      original_customer_id, name, phone, address, area, latitude, longitude,
      google_maps_url, assigned_route_id, delivery_days, expected_bottles, active
    ) values (
      btrim(v_row->>'originalCustomerId'),
      btrim(v_row->>'name'),
      btrim(v_row->>'phone'),
      btrim(v_row->>'address'),
      btrim(v_row->>'area'),
      nullif(v_row->>'latitude', '')::double precision,
      nullif(v_row->>'longitude', '')::double precision,
      nullif(btrim(coalesce(v_row->>'googleMapsUrl', '')), ''),
      nullif(v_route_map->>(v_row->>'assignedRouteId'), '')::uuid,
      public._everpure_json_text_array(v_row->'deliveryDays'),
      greatest(0, coalesce((v_row->>'expectedBottles')::integer, 0)),
      coalesce((v_row->>'active')::boolean, true)
    ) returning id into v_id;
    if coalesce(v_row->>'id', '') <> '' then
      v_cust_map := jsonb_set(v_cust_map, array[v_row->>'id'], to_jsonb(v_id::text));
    end if;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p_dataset->'routeStops', '[]'::jsonb)) loop
    if nullif(v_route_map->>(v_row->>'routeId'), '') is not null and nullif(v_cust_map->>(v_row->>'customerId'), '') is not null then
      insert into public.route_stops (route_id, customer_id, stop_order, expected_bottles_override)
      values (
        (v_route_map->>(v_row->>'routeId'))::uuid,
        (v_cust_map->>(v_row->>'customerId'))::uuid,
        greatest(1, coalesce((v_row->>'stopOrder')::integer, 1)),
        nullif(v_row->>'expectedBottlesOverride', '')::integer
      ) on conflict (route_id, customer_id) do nothing;
    end if;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p_dataset->'dailyAssignments', '[]'::jsonb)) loop
    if nullif(v_route_map->>(v_row->>'routeId'), '') is not null then
      insert into public.daily_route_assignments (
        service_date, route_id, trip_number, vehicle_id, driver_id, helper_id, status, sequence_version_snapshot, started_at
      ) values (
        coalesce(nullif(v_row->>'serviceDate', '')::date, current_date),
        (v_route_map->>(v_row->>'routeId'))::uuid,
        greatest(1, coalesce((v_row->>'tripNumber')::integer, 1)),
        nullif(v_veh_map->>(v_row->>'vehicleId'), '')::uuid,
        nullif(v_emp_map->>(v_row->>'driverId'), '')::uuid,
        nullif(v_emp_map->>(v_row->>'helperId'), '')::uuid,
        coalesce((v_row->>'status')::public.assignment_status, 'planned'),
        greatest(1, coalesce((v_row->>'sequenceVersionSnapshot')::integer, 1)),
        nullif(v_row->>'startedAt', '')::timestamptz
      ) returning id into v_id;
      if coalesce(v_row->>'id', '') <> '' then
        v_assign_map := jsonb_set(v_assign_map, array[v_row->>'id'], to_jsonb(v_id::text));
      end if;
    end if;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p_dataset->'dailyStops', '[]'::jsonb)) loop
    if nullif(v_assign_map->>(v_row->>'assignmentId'), '') is not null
       and nullif(v_route_map->>(v_row->>'routeId'), '') is not null
       and nullif(v_cust_map->>(v_row->>'customerId'), '') is not null then
      insert into public.daily_stop_status (
        assignment_id, service_date, route_id, customer_id, stop_order,
        expected_bottles, delivered_bottles, status, reason, skip_authorized, sequence_version
      ) values (
        (v_assign_map->>(v_row->>'assignmentId'))::uuid,
        coalesce(nullif(v_row->>'serviceDate', '')::date, current_date),
        (v_route_map->>(v_row->>'routeId'))::uuid,
        (v_cust_map->>(v_row->>'customerId'))::uuid,
        greatest(1, coalesce((v_row->>'stopOrder')::integer, 1)),
        greatest(0, coalesce((v_row->>'expectedBottles')::integer, 0)),
        greatest(0, coalesce((v_row->>'deliveredBottles')::integer, 0)),
        coalesce((v_row->>'status')::public.delivery_status, 'pending'),
        nullif(btrim(coalesce(v_row->>'reason', '')), ''),
        coalesce((v_row->>'skipAuthorized')::boolean, false),
        greatest(1, coalesce((v_row->>'sequenceVersion')::integer, 1))
      );
    end if;
  end loop;

  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 14. FUNCTION PERMISSIONS (GRANT ONLY PUBLIC RPCs TO anon / authenticated)
-- -----------------------------------------------------------------------------
revoke all on function public.everpure_auth_status() from public;
revoke all on function public.everpure_auth_setup(text, text, text) from public;
revoke all on function public.everpure_auth_login(text, text) from public;
revoke all on function public.everpure_auth_me(text) from public;
revoke all on function public.everpure_auth_logout(text) from public;
revoke all on function public.everpure_list_users(text) from public;
revoke all on function public.everpure_create_user(text, text, text, text, text, uuid, boolean) from public;
revoke all on function public.everpure_reset_password(text, uuid, text) from public;
revoke all on function public.everpure_update_user(text, uuid, text, text, uuid, boolean, boolean) from public;
revoke all on function public.everpure_delete_user(text, uuid) from public;
revoke all on function public.everpure_fetch_dataset(text, date) from public;
revoke all on function public.everpure_save_employee(text, uuid, jsonb) from public;
revoke all on function public.everpure_archive_employee(text, uuid, boolean, uuid) from public;
revoke all on function public.everpure_delete_employee(text, uuid, uuid) from public;
revoke all on function public.everpure_save_vehicle(text, uuid, jsonb) from public;
revoke all on function public.everpure_set_vehicle_status(text, uuid, public.vehicle_status) from public;
revoke all on function public.everpure_delete_vehicle(text, uuid) from public;
revoke all on function public.everpure_save_route(text, uuid, jsonb) from public;
revoke all on function public.everpure_reorder_route_stops(text, uuid, uuid[]) from public;
revoke all on function public.everpure_move_customer_to_route(text, uuid, uuid, uuid) from public;
revoke all on function public.everpure_toggle_route_active(text, uuid, boolean, uuid) from public;
revoke all on function public.everpure_delete_route(text, uuid, uuid) from public;
revoke all on function public.everpure_save_customer(text, uuid, jsonb) from public;
revoke all on function public.everpure_update_customer_coords(text, uuid, double precision, double precision) from public;
revoke all on function public.everpure_set_customer_active(text, uuid, boolean) from public;
revoke all on function public.everpure_delete_customer(text, uuid) from public;
revoke all on function public.everpure_bulk_upsert_customers(text, jsonb) from public;
revoke all on function public.everpure_create_daily_trip(text, uuid, uuid, uuid, uuid, date) from public;
revoke all on function public.everpure_generate_today_assignments(text, date, text) from public;
revoke all on function public.everpure_reassign_assignment(text, uuid, uuid, uuid, uuid) from public;
revoke all on function public.everpure_assign_route_salesman(text, uuid, uuid, date) from public;
revoke all on function public.everpure_authorize_stop_skip(text, uuid) from public;
revoke all on function public.everpure_close_daily_route(text, uuid) from public;
revoke all on function public.everpure_close_service_day(text, date) from public;
revoke all on function public.everpure_start_route(text, uuid) from public;
revoke all on function public.everpure_record_stop_outcome(text, uuid, public.delivery_status, integer, text, text, integer) from public;
revoke all on function public.everpure_undo_stop_outcome(text, uuid) from public;
revoke all on function public.everpure_restore_workspace_backup(text, jsonb) from public;

grant execute on function public.everpure_auth_status() to anon, authenticated;
grant execute on function public.everpure_auth_setup(text, text, text) to anon, authenticated;
grant execute on function public.everpure_auth_login(text, text) to anon, authenticated;
grant execute on function public.everpure_auth_me(text) to anon, authenticated;
grant execute on function public.everpure_auth_logout(text) to anon, authenticated;
grant execute on function public.everpure_list_users(text) to anon, authenticated;
grant execute on function public.everpure_create_user(text, text, text, text, text, uuid, boolean) to anon, authenticated;
grant execute on function public.everpure_reset_password(text, uuid, text) to anon, authenticated;
grant execute on function public.everpure_update_user(text, uuid, text, text, uuid, boolean, boolean) to anon, authenticated;
grant execute on function public.everpure_delete_user(text, uuid) to anon, authenticated;
grant execute on function public.everpure_fetch_dataset(text, date) to anon, authenticated;
grant execute on function public.everpure_save_employee(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.everpure_archive_employee(text, uuid, boolean, uuid) to anon, authenticated;
grant execute on function public.everpure_delete_employee(text, uuid, uuid) to anon, authenticated;
grant execute on function public.everpure_save_vehicle(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.everpure_set_vehicle_status(text, uuid, public.vehicle_status) to anon, authenticated;
grant execute on function public.everpure_delete_vehicle(text, uuid) to anon, authenticated;
grant execute on function public.everpure_save_route(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.everpure_reorder_route_stops(text, uuid, uuid[]) to anon, authenticated;
grant execute on function public.everpure_move_customer_to_route(text, uuid, uuid, uuid) to anon, authenticated;
grant execute on function public.everpure_toggle_route_active(text, uuid, boolean, uuid) to anon, authenticated;
grant execute on function public.everpure_delete_route(text, uuid, uuid) to anon, authenticated;
grant execute on function public.everpure_save_customer(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.everpure_update_customer_coords(text, uuid, double precision, double precision) to anon, authenticated;
grant execute on function public.everpure_set_customer_active(text, uuid, boolean) to anon, authenticated;
grant execute on function public.everpure_delete_customer(text, uuid) to anon, authenticated;
grant execute on function public.everpure_bulk_upsert_customers(text, jsonb) to anon, authenticated;
grant execute on function public.everpure_create_daily_trip(text, uuid, uuid, uuid, uuid, date) to anon, authenticated;
grant execute on function public.everpure_generate_today_assignments(text, date, text) to anon, authenticated;
grant execute on function public.everpure_reassign_assignment(text, uuid, uuid, uuid, uuid) to anon, authenticated;
grant execute on function public.everpure_assign_route_salesman(text, uuid, uuid, date) to anon, authenticated;
grant execute on function public.everpure_authorize_stop_skip(text, uuid) to anon, authenticated;
grant execute on function public.everpure_close_daily_route(text, uuid) to anon, authenticated;
grant execute on function public.everpure_close_service_day(text, date) to anon, authenticated;
grant execute on function public.everpure_start_route(text, uuid) to anon, authenticated;
grant execute on function public.everpure_record_stop_outcome(text, uuid, public.delivery_status, integer, text, text, integer) to anon, authenticated;
grant execute on function public.everpure_undo_stop_outcome(text, uuid) to anon, authenticated;
grant execute on function public.everpure_restore_workspace_backup(text, jsonb) to anon, authenticated;
