-- Delegated authority rulebook.
-- Each insurer sets the limits of the business it lets the portal put on cover without asking: vehicle types, uses, territories,
-- vehicle value and age, fleet size, fleet value and fleet premium, and driver criteria. A rulebook can cover all the insurer's
-- policies or one policy (a policy's own rulebook replaces the insurer-wide one for that policy). Versions are kept: a change is
-- a new row from a date, so what applied to any past decision can always be shown.
--
-- A vehicle added inside the rulebook goes straight on cover. Anything outside it, or with a detail missing that a limit needs,
-- is referred through the existing authorisation process with the reasons recorded. When the insurer authorises a referral that
-- broke a rule, that is an override: a reason is required, and the decision, the person, the reasons and the rules broken are kept
-- in an append-only history. Insurers can also name who holds authority to authorise referrals, with a value limit per person.
--
-- Safe to run more than once. A policy or insurer with no rulebook behaves exactly as before.

begin;

-- ---- vehicle details the rules need (kept on the vehicle and on the referral)
alter table public.vehicles
  add column if not exists vehicle_type        text,
  add column if not exists vehicle_use         text,
  add column if not exists territory           text,
  add column if not exists declared_value      numeric(12,2),
  add column if not exists year_of_manufacture int;

alter table public.cover_referrals
  add column if not exists vehicle_use         text,
  add column if not exists territory           text,
  add column if not exists declared_value      numeric(12,2),
  add column if not exists year_of_manufacture int,
  add column if not exists breaches            jsonb not null default '[]'::jsonb,
  add column if not exists rule_id             uuid;

create or replace function private.vehicle_uses() returns text[] language sql immutable set search_path = '' as $$
  select array['own_goods', 'courier', 'haulage', 'passenger_hire', 'other']
$$;
create or replace function private.territories() returns text[] language sql immutable set search_path = '' as $$
  select array['gb', 'uk', 'uk_eu']
$$;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'vehicles_authority_details_check') then
    alter table public.vehicles add constraint vehicles_authority_details_check check (
      (vehicle_type is null or vehicle_type = any (array['van_3_5t', 'car', 'pickup', 'hgv', 'minibus', 'other']))
      and (vehicle_use is null or vehicle_use = any (array['own_goods', 'courier', 'haulage', 'passenger_hire', 'other']))
      and (territory is null or territory = any (array['gb', 'uk', 'uk_eu']))
      and (declared_value is null or declared_value between 0 and 10000000)
      and (year_of_manufacture is null or year_of_manufacture between 1950 and 2100));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cover_referrals_authority_details_check') then
    alter table public.cover_referrals add constraint cover_referrals_authority_details_check check (
      (vehicle_use is null or vehicle_use = any (array['own_goods', 'courier', 'haulage', 'passenger_hire', 'other']))
      and (territory is null or territory = any (array['gb', 'uk', 'uk_eu']))
      and (declared_value is null or declared_value between 0 and 10000000)
      and (year_of_manufacture is null or year_of_manufacture between 1950 and 2100)
      and jsonb_typeof(breaches) = 'array');
  end if;
end $$;

-- ---- the rulebook (append-only; a change is a new version from a date)
create table if not exists public.authority_rules (
  id                       uuid primary key default gen_random_uuid(),
  insurer_id               uuid not null references public.organisations (id),
  policy_id                uuid references public.policies (id),
  effective_from           date not null,
  active                   boolean not null default true,
  vehicle_types            text[] check (vehicle_types is null or vehicle_types <@ array['van_3_5t', 'car', 'pickup', 'hgv', 'minibus', 'other']),
  vehicle_uses             text[] check (vehicle_uses is null or vehicle_uses <@ array['own_goods', 'courier', 'haulage', 'passenger_hire', 'other']),
  territories              text[] check (territories is null or territories <@ array['gb', 'uk', 'uk_eu']),
  max_vehicle_value        numeric(12,2) check (max_vehicle_value is null or max_vehicle_value > 0),
  max_vehicle_age_years    int check (max_vehicle_age_years is null or max_vehicle_age_years between 0 and 60),
  max_fleet_vehicles       int check (max_fleet_vehicles is null or max_fleet_vehicles between 1 and 100000),
  max_fleet_value          numeric(14,2) check (max_fleet_value is null or max_fleet_value > 0),
  max_fleet_annual_premium numeric(14,2) check (max_fleet_annual_premium is null or max_fleet_annual_premium > 0),
  min_driver_age           int check (min_driver_age is null or min_driver_age between 16 and 99),
  max_driver_age           int check (max_driver_age is null or max_driver_age between 16 and 120),
  max_driver_points        int check (max_driver_points is null or max_driver_points between 0 and 36),
  note                     text check (note is null or char_length(note) <= 1000),
  created_at               timestamptz not null default now(),
  created_by               uuid,
  check (min_driver_age is null or max_driver_age is null or min_driver_age <= max_driver_age)
);
create unique index if not exists authority_rules_one_per_day on public.authority_rules (insurer_id, coalesce(policy_id, '00000000-0000-0000-0000-000000000000'::uuid), effective_from);
create index if not exists authority_rules_lookup on public.authority_rules (insurer_id, policy_id, effective_from desc);
drop trigger if exists authority_rules_append_only on public.authority_rules;
create trigger authority_rules_append_only before update or delete on public.authority_rules
  for each row execute function private.forbid_mutation();

-- ---- who holds authority (one current grant per person and action; changes revoke and re-grant, so history is kept)
create table if not exists public.authority_grants (
  id                uuid primary key default gen_random_uuid(),
  insurer_id        uuid not null references public.organisations (id),
  user_id           uuid not null references auth.users (id),
  action            text not null check (action in ('approve_referral', 'quote', 'amend', 'bind')),
  max_vehicle_value numeric(12,2) check (max_vehicle_value is null or max_vehicle_value > 0),
  note              text check (note is null or char_length(note) <= 500),
  granted_at        timestamptz not null default now(),
  granted_by        uuid,
  revoked_at        timestamptz,
  revoked_by        uuid
);
create unique index if not exists authority_grants_one_current on public.authority_grants (insurer_id, user_id, action) where revoked_at is null;

-- ---- every decision on a referral, with the rules it broke (append-only). An override is an authorisation that broke a rule.
create table if not exists public.authority_decisions (
  id                uuid primary key default gen_random_uuid(),
  referral_id       uuid not null references public.cover_referrals (id),
  insurer_id        uuid not null references public.organisations (id),
  fleet_id          uuid not null references public.organisations (id),
  registration      text not null,
  decision          text not null check (decision in ('approve', 'query', 'decline')),
  breaches          jsonb not null default '[]'::jsonb,
  is_override       boolean not null default false,
  reason            text check (reason is null or char_length(reason) <= 2000),
  agreed_daily_rate numeric(12,4),
  rule_id           uuid,
  decided_by        uuid not null,
  decided_at        timestamptz not null default now()
);
create index if not exists authority_decisions_insurer_idx on public.authority_decisions (insurer_id, decided_at desc);
create index if not exists authority_decisions_referral_idx on public.authority_decisions (referral_id, decided_at);
drop trigger if exists authority_decisions_append_only on public.authority_decisions;
create trigger authority_decisions_append_only before update or delete on public.authority_decisions
  for each row execute function private.forbid_mutation();

alter table public.authority_rules enable row level security;
alter table public.authority_grants enable row level security;
alter table public.authority_decisions enable row level security;
drop policy if exists authority_rules_read on public.authority_rules;
create policy authority_rules_read on public.authority_rules for select to authenticated
  using (insurer_id in (select private.accessible_orgs('rates.read')));
drop policy if exists authority_grants_read on public.authority_grants;
create policy authority_grants_read on public.authority_grants for select to authenticated
  using (insurer_id in (select private.accessible_orgs('rates.read')) or user_id = (select auth.uid()));
drop policy if exists authority_decisions_read on public.authority_decisions;
create policy authority_decisions_read on public.authority_decisions for select to authenticated
  using (insurer_id in (select private.accessible_orgs('rates.read')) or insurer_id in (select private.accessible_orgs('referrals.decide')));
revoke all on public.authority_rules, public.authority_grants, public.authority_decisions from anon;
revoke insert, update, delete, truncate on public.authority_rules, public.authority_grants, public.authority_decisions from authenticated;
grant select on public.authority_rules, public.authority_grants, public.authority_decisions to authenticated;

-- ---- which rulebook applies to a policy on a date: the policy's own, otherwise the insurer-wide one. Null when none applies.
create or replace function private.authority_rule_for(p_policy uuid, p_date date) returns public.authority_rules
language sql stable security definer set search_path = '' as $$
  select r.* from public.authority_rules r join public.policies p on p.id = p_policy
   where r.insurer_id = p.insurer_id and (r.policy_id = p.id or r.policy_id is null) and r.effective_from <= p_date
   order by (r.policy_id is not null) desc, r.effective_from desc
   limit 1
$$;

create or replace function private.money(p numeric) returns text language sql immutable set search_path = '' as $$
  select '£' || to_char(p, 'FM999,999,999,990')
$$;

-- ---- what a vehicle addition breaks. Returns a JSON array of {code, detail}; empty means inside authority.
-- Includes the policy's older "accepted automatically" vehicle types, so both checks keep working together.
create or replace function private.authority_breaches(
  p_policy uuid, p_effective_at timestamptz, p_registration text, p_vehicle_type text,
  p_vehicle_use text, p_territory text, p_value numeric, p_year int
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_policy public.policies; v_tz text; v_date date; r public.authority_rules; v_types text[];
  out jsonb := '[]'::jsonb; v_count int; v_value numeric; v_rate numeric;
begin
  select * into v_policy from public.policies where id = p_policy;
  if not found then return out; end if;
  v_tz := private.rules_timezone(v_policy.insurer_id);
  v_date := (p_effective_at at time zone v_tz)::date;

  select t.auto_accept_types into v_types from public.policy_terms t
   where t.policy_id = p_policy and t.effective_from <= v_date order by t.effective_from desc limit 1;
  if v_types is not null and (p_vehicle_type is null or not (p_vehicle_type = any (v_types))) then
    out := out || jsonb_build_object('code', 'policy_vehicle_type', 'detail', 'This vehicle type is not accepted automatically on this policy');
  end if;

  r := private.authority_rule_for(p_policy, v_date);
  if r.id is null or not r.active then return out; end if;

  if r.vehicle_types is not null and (p_vehicle_type is null or not (p_vehicle_type = any (r.vehicle_types))) then
    out := out || jsonb_build_object('code', 'vehicle_type', 'detail', 'Vehicle type is outside the permitted types');
  end if;
  if r.vehicle_uses is not null then
    if p_vehicle_use is null then out := out || jsonb_build_object('code', 'use_missing', 'detail', 'Vehicle use was not given');
    elsif not (p_vehicle_use = any (r.vehicle_uses)) then out := out || jsonb_build_object('code', 'vehicle_use', 'detail', 'Vehicle use is outside the permitted uses');
    end if;
  end if;
  if r.territories is not null then
    if p_territory is null then out := out || jsonb_build_object('code', 'territory_missing', 'detail', 'Territory of use was not given');
    elsif not (p_territory = any (r.territories)) then out := out || jsonb_build_object('code', 'territory', 'detail', 'Territory of use is outside the permitted territory');
    end if;
  end if;
  if (r.max_vehicle_value is not null or r.max_fleet_value is not null) and p_value is null then
    out := out || jsonb_build_object('code', 'value_missing', 'detail', 'Vehicle value was not given');
  end if;
  if r.max_vehicle_value is not null and p_value > r.max_vehicle_value then
    out := out || jsonb_build_object('code', 'vehicle_value', 'detail', 'Vehicle value ' || private.money(p_value) || ' is above the ' || private.money(r.max_vehicle_value) || ' limit');
  end if;
  if r.max_vehicle_age_years is not null then
    if p_year is null then out := out || jsonb_build_object('code', 'year_missing', 'detail', 'Year of manufacture was not given');
    elsif extract(year from v_date)::int - p_year > r.max_vehicle_age_years then
      out := out || jsonb_build_object('code', 'vehicle_age', 'detail', 'Vehicle is ' || (extract(year from v_date)::int - p_year) || ' years old, above the ' || r.max_vehicle_age_years || '-year limit');
    end if;
  end if;

  if r.max_fleet_vehicles is not null or r.max_fleet_value is not null or r.max_fleet_annual_premium is not null then
    -- Vehicles of this fleet on cover with this insurer at the moment cover would start, not counting this registration.
    select count(distinct cp.vehicle_id), coalesce(sum(v.declared_value), 0) into v_count, v_value
      from public.coverage_periods cp
      join public.policies p on p.id = cp.policy_id and p.insurer_id = v_policy.insurer_id
      join public.vehicles v on v.id = cp.vehicle_id
     where cp.fleet_id = v_policy.fleet_id and cp.voided_at is null and cp.cover_start <= p_effective_at
       and (cp.cover_end is null or cp.cover_end > p_effective_at) and v.registration <> coalesce(p_registration, '');
    if r.max_fleet_vehicles is not null and v_count + 1 > r.max_fleet_vehicles then
      out := out || jsonb_build_object('code', 'fleet_size', 'detail', 'Fleet would have ' || (v_count + 1) || ' vehicles on cover, above the ' || r.max_fleet_vehicles || '-vehicle limit');
    end if;
    if r.max_fleet_value is not null and p_value is not null and v_value + p_value > r.max_fleet_value then
      out := out || jsonb_build_object('code', 'fleet_value', 'detail', 'Total declared fleet value would be ' || private.money(v_value + p_value) || ', above the ' || private.money(r.max_fleet_value) || ' limit');
    end if;
    if r.max_fleet_annual_premium is not null then
      select rc.daily_rate into v_rate from public.rate_cards rc where rc.policy_id = p_policy and rc.effective_from <= v_date order by rc.effective_from desc limit 1;
      if v_rate is null then
        out := out || jsonb_build_object('code', 'premium_unknown', 'detail', 'No daily rate is set, so the fleet premium limit cannot be checked');
      elsif (v_count + 1) * v_rate * 365 > r.max_fleet_annual_premium then
        out := out || jsonb_build_object('code', 'fleet_premium', 'detail', 'Annual fleet premium would be about ' || private.money(round((v_count + 1) * v_rate * 365)) || ', above the ' || private.money(r.max_fleet_annual_premium) || ' limit');
      end if;
    end if;
  end if;
  return out;
end $$;

-- ---- set a new version of the rulebook (insurer admins). Leaving a limit empty means "no limit".
create or replace function public.set_authority_rules(
  p_insurer uuid, p_policy uuid, p_effective_from date, p_active boolean default true,
  p_vehicle_types text[] default null, p_vehicle_uses text[] default null, p_territories text[] default null,
  p_max_vehicle_value numeric default null, p_max_vehicle_age_years int default null,
  p_max_fleet_vehicles int default null, p_max_fleet_value numeric default null, p_max_fleet_annual_premium numeric default null,
  p_min_driver_age int default null, p_max_driver_age int default null, p_max_driver_points int default null,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_id uuid; v_tz text;
begin
  if not private.has_permission(p_insurer, 'rates.manage') or not exists (select 1 from public.organisations where id = p_insurer and kind = 'insurer') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_policy is not null and not exists (select 1 from public.policies where id = p_policy and insurer_id = p_insurer) then
    raise exception 'that policy is not with this insurer' using errcode = '23503';
  end if;
  v_tz := private.rules_timezone(p_insurer);
  if p_effective_from is null then raise exception 'choose the date this rulebook starts' using errcode = '22023'; end if;
  if p_effective_from < (now() at time zone v_tz)::date then raise exception 'a rulebook cannot start before today' using errcode = '22023'; end if;
  if p_vehicle_types is not null and not (p_vehicle_types <@ private.vehicle_types()) then raise exception 'unknown vehicle type' using errcode = '22023'; end if;
  if p_vehicle_uses is not null and not (p_vehicle_uses <@ private.vehicle_uses()) then raise exception 'unknown vehicle use' using errcode = '22023'; end if;
  if p_territories is not null and not (p_territories <@ private.territories()) then raise exception 'unknown territory' using errcode = '22023'; end if;
  begin
    insert into public.authority_rules (insurer_id, policy_id, effective_from, active, vehicle_types, vehicle_uses, territories,
      max_vehicle_value, max_vehicle_age_years, max_fleet_vehicles, max_fleet_value, max_fleet_annual_premium,
      min_driver_age, max_driver_age, max_driver_points, note, created_by)
    values (p_insurer, p_policy, p_effective_from, coalesce(p_active, true), p_vehicle_types, p_vehicle_uses, p_territories,
      p_max_vehicle_value, p_max_vehicle_age_years, p_max_fleet_vehicles, p_max_fleet_value, p_max_fleet_annual_premium,
      p_min_driver_age, p_max_driver_age, p_max_driver_points, nullif(btrim(coalesce(p_note, '')), ''), v_user)
    returning id into v_id;
  exception
    when unique_violation then raise exception 'a rulebook already starts on that date; choose a later date' using errcode = '23505';
    when check_violation then raise exception 'check the limits: amounts must be above 0, driver ages 16 to 120 with the minimum below the maximum, points 0 to 36' using errcode = '22023';
  end;
  perform private.write_audit(p_insurer, 'authority.rules_set', 'authority_rules', v_id, null,
    (select to_jsonb(r) - 'id' - 'created_at' - 'created_by' from public.authority_rules r where r.id = v_id), p_note);
  return v_id;
end $$;

-- ---- who holds authority
create or replace function public.grant_authority(p_insurer uuid, p_user uuid, p_action text, p_max_vehicle_value numeric default null, p_note text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_id uuid; v_old public.authority_grants;
begin
  if not private.has_permission(p_insurer, 'rates.manage') then raise exception 'permission denied' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('approve_referral', 'quote', 'amend', 'bind') then raise exception 'choose what they may do' using errcode = '22023'; end if;
  if p_max_vehicle_value is not null and p_max_vehicle_value <= 0 then raise exception 'the value limit must be above 0, or left empty for no limit' using errcode = '22023'; end if;
  if not exists (select 1 from public.memberships m join public.organisations o on o.id = m.organisation_id
                  where m.user_id = p_user and m.active and (m.organisation_id = p_insurer or o.kind = 'platform')) then
    raise exception 'authority can only be given to the insurer''s own staff or platform administrators' using errcode = '22023';
  end if;
  update public.authority_grants set revoked_at = now(), revoked_by = v_user
   where insurer_id = p_insurer and user_id = p_user and action = p_action and revoked_at is null returning * into v_old;
  insert into public.authority_grants (insurer_id, user_id, action, max_vehicle_value, note, granted_by)
  values (p_insurer, p_user, p_action, round(p_max_vehicle_value, 2), nullif(btrim(coalesce(p_note, '')), ''), v_user) returning id into v_id;
  perform private.write_audit(p_insurer, 'authority.granted', 'authority_grant', v_id,
    case when v_old.id is null then null else jsonb_build_object('max_vehicle_value', v_old.max_vehicle_value) end,
    jsonb_build_object('user_id', p_user, 'action', p_action, 'max_vehicle_value', round(p_max_vehicle_value, 2)), p_note);
  return v_id;
end $$;

create or replace function public.revoke_authority(p_grant uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); g public.authority_grants;
begin
  select * into g from public.authority_grants where id = p_grant for update;
  if not found or not private.has_permission(g.insurer_id, 'rates.manage') then raise exception 'permission denied' using errcode = '42501'; end if;
  if g.revoked_at is not null then raise exception 'this authority has already been removed' using errcode = '22023'; end if;
  update public.authority_grants set revoked_at = now(), revoked_by = v_user where id = g.id;
  perform private.write_audit(g.insurer_id, 'authority.revoked', 'authority_grant', g.id,
    jsonb_build_object('user_id', g.user_id, 'action', g.action, 'max_vehicle_value', g.max_vehicle_value), null);
end $$;

-- Current grants with the person's email, and the people who could be given authority. Insurer staff who can see rates only.
create or replace function public.authority_people(p_insurer uuid)
returns table (user_id uuid, email text, roles text[], grant_id uuid, action text, max_vehicle_value numeric, granted_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission(p_insurer, 'rates.read') then raise exception 'permission denied' using errcode = '42501'; end if;
  return query
  with people as (
    select m.user_id, array_agg(distinct m.role::text order by m.role::text) as roles
      from public.memberships m join public.organisations o on o.id = m.organisation_id
     where m.active and (m.organisation_id = p_insurer or (o.kind = 'platform' and m.role = 'platform_super_admin'))
     group by m.user_id
  )
  select p.user_id, u.email::text, p.roles, g.id, g.action, g.max_vehicle_value, g.granted_at
    from people p join auth.users u on u.id = p.user_id
    left join public.authority_grants g on g.user_id = p.user_id and g.insurer_id = p_insurer and g.revoked_at is null
   order by u.email, g.action;
end $$;

-- Drivers in this insurer's fleets who are outside the driver criteria of its insurer-wide rulebook. Runs with the caller's own
-- access, so it only ever shows drivers the caller can already see. Points come from the latest licence check, or else from the
-- convictions the driver declared in the last four years.
create or replace function public.authority_driver_exceptions(p_insurer uuid)
returns table (user_id uuid, full_name text, fleet_id uuid, age int, points int, points_source text, reasons text[])
language sql stable security invoker set search_path = '' as $$
  with r as (
    select * from public.authority_rules
     where insurer_id = p_insurer and policy_id is null and effective_from <= current_date
     order by effective_from desc limit 1
  ), d as (
    select p.user_id, p.full_name, p.fleet_id,
           case when p.date_of_birth is null then null else extract(year from age(current_date, p.date_of_birth))::int end as age,
           lc.points as check_points,
           (select sum(dr.points)::int from public.driver_records dr
             where dr.user_id = p.user_id and dr.kind = 'conviction' and dr.deleted_at is null and dr.start_date >= current_date - interval '4 years') as declared_points
      from public.driver_profiles p
      join public.organisations o on o.id = p.fleet_id and o.insurer_id = p_insurer
      left join lateral (select l.points from public.licence_checks l where l.user_id = p.user_id order by l.checked_at desc limit 1) lc on true
  ), x as (
    select d.user_id, d.full_name, d.fleet_id, d.age, coalesce(d.check_points, d.declared_points, 0) as points,
           case when d.check_points is not null then 'licence check' when d.declared_points is not null then 'declared' else 'none recorded' end as points_source,
           array_remove(array[
             case when r.min_driver_age is not null and d.age is null then 'Date of birth not recorded' end,
             case when r.min_driver_age is not null and d.age < r.min_driver_age then 'Younger than ' || r.min_driver_age end,
             case when r.max_driver_age is not null and d.age > r.max_driver_age then 'Older than ' || r.max_driver_age end,
             case when r.max_driver_points is not null and coalesce(d.check_points, d.declared_points, 0) > r.max_driver_points then 'More than ' || r.max_driver_points || ' points' end
           ], null) as reasons
      from d cross join r
     where r.active
  )
  select * from x where cardinality(reasons) > 0 order by full_name
$$;

-- ---- direct additions: refused where a rulebook or accepted-types list applies, unless they come through the referral path or the
-- caller decides referrals. Otherwise unchanged from the cover referrals version.
create or replace function public.add_vehicle_cover(
  p_fleet_id uuid, p_policy_id uuid, p_registration text, p_effective_at timestamptz,
  p_make_model text default null, p_note text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_fleet public.organisations;
  v_policy public.policies;
  v_reg text := private.normalise_registration(p_registration);
  v_tz text; v_eff_date date; v_vehicle uuid; v_period uuid; v_event uuid; v_rule public.authority_rules;
begin
  if not private.has_permission(p_fleet_id, 'coverage.add') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into v_fleet from public.organisations where id = p_fleet_id and kind = 'fleet';
  if not found then raise exception 'fleet not found' using errcode = 'P0002'; end if;
  if p_effective_at is null then raise exception 'effective date/time is required' using errcode = '22004'; end if;
  if not private.is_valid_registration(v_reg) then
    raise exception 'invalid registration number format: %', p_registration using errcode = '22023';
  end if;

  select * into v_policy from public.policies where id = p_policy_id and fleet_id = p_fleet_id;
  if not found then raise exception 'policy does not belong to this fleet' using errcode = '23503'; end if;

  v_tz := private.rules_timezone(v_fleet.insurer_id);
  v_eff_date := (p_effective_at at time zone v_tz)::date;
  if not v_policy.active or v_eff_date < v_policy.valid_from or (v_policy.valid_to is not null and v_eff_date > v_policy.valid_to) then
    raise exception 'policy is not active on %', v_eff_date using errcode = '23514';
  end if;
  if v_eff_date < (now() at time zone v_tz)::date and not private.has_permission(p_fleet_id, 'coverage.backdate') then
    raise exception 'backdated changes need the coverage.backdate permission (approval workflow not built yet)' using errcode = '42501';
  end if;
  if coalesce(current_setting('stratify.cover_ok', true), '') <> 'on'
     and not private.has_permission(v_fleet.insurer_id, 'referrals.decide') then
    v_rule := private.authority_rule_for(p_policy_id, v_eff_date);
    if (v_rule.id is not null and v_rule.active)
       or exists (select 1 from public.policy_terms t where t.policy_id = p_policy_id and t.effective_from <= v_eff_date and t.auto_accept_types is not null
                   and t.effective_from = (select max(t2.effective_from) from public.policy_terms t2 where t2.policy_id = p_policy_id and t2.effective_from <= v_eff_date)) then
      raise exception 'this policy checks each vehicle against the insurer''s rules; use the add vehicle form' using errcode = '42501';
    end if;
  end if;

  insert into public.vehicles (fleet_id, registration, make_model, created_by)
  values (p_fleet_id, v_reg, nullif(btrim(p_make_model), ''), v_user)
  on conflict (fleet_id, registration) do update
    set make_model = coalesce(public.vehicles.make_model, excluded.make_model)
  returning id into v_vehicle;

  begin
    insert into public.coverage_periods (vehicle_id, fleet_id, policy_id, cover_start, created_by)
    values (v_vehicle, p_fleet_id, p_policy_id, p_effective_at, v_user)
    returning id into v_period;
  exception when exclusion_violation then
    raise exception 'vehicle % already has cover overlapping that time', v_reg using errcode = '23P01';
  end;

  insert into public.coverage_events (fleet_id, vehicle_id, period_id, event_type, effective_at, actor_id, note, details)
  values (p_fleet_id, v_vehicle, v_period, 'cover_added', p_effective_at, v_user, p_note,
          jsonb_build_object('registration', v_reg, 'policy_id', p_policy_id))
  returning id into v_event;

  perform private.write_audit(p_fleet_id, 'coverage.added', 'coverage_period', v_period, null,
    jsonb_build_object('vehicle_id', v_vehicle, 'registration', v_reg, 'policy_id', p_policy_id, 'cover_start', p_effective_at), p_note);
  return v_period;
end $$;

-- Saves the rule details on the vehicle record. New values replace old ones; a value left out keeps what was there.
create or replace function private.save_vehicle_details(p_fleet uuid, p_reg text, p_type text, p_use text, p_territory text, p_value numeric, p_year int)
returns void language sql security definer set search_path = '' as $$
  update public.vehicles set vehicle_type = coalesce(p_type, vehicle_type), vehicle_use = coalesce(p_use, vehicle_use),
         territory = coalesce(p_territory, territory), declared_value = coalesce(p_value, declared_value),
         year_of_manufacture = coalesce(p_year, year_of_manufacture)
   where fleet_id = p_fleet and registration = p_reg
$$;

-- ---- the fleet's way to add a vehicle: straight on cover when inside authority, otherwise referred with the reasons.
-- Replaces the earlier version; calls that leave out the new details behave as before where no rulebook applies.
drop function if exists public.request_vehicle_cover(uuid, uuid, text, timestamptz, text, text, text);
create or replace function public.request_vehicle_cover(
  p_fleet_id uuid, p_policy_id uuid, p_registration text, p_effective_at timestamptz,
  p_make_model text, p_vehicle_type text, p_note text default null,
  p_vehicle_use text default null, p_territory text default null, p_vehicle_value numeric default null, p_year_of_manufacture int default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_fleet public.organisations; v_policy public.policies;
  v_reg text := private.normalise_registration(p_registration);
  v_tz text; v_eff_date date; v_id uuid; v_period uuid; v_breaches jsonb; v_rule public.authority_rules;
  v_value numeric := round(p_vehicle_value, 2);
begin
  if not private.has_permission(p_fleet_id, 'coverage.add') then raise exception 'permission denied' using errcode = '42501'; end if;
  select * into v_fleet from public.organisations where id = p_fleet_id and kind = 'fleet';
  if not found then raise exception 'fleet not found' using errcode = 'P0002'; end if;
  if p_effective_at is null then raise exception 'effective date/time is required' using errcode = '22004'; end if;
  if not private.is_valid_registration(v_reg) then raise exception 'invalid registration number format: %', p_registration using errcode = '22023'; end if;
  if p_vehicle_type is null or not (p_vehicle_type = any (private.vehicle_types())) then raise exception 'choose the vehicle type' using errcode = '22023'; end if;
  if p_vehicle_use is not null and not (p_vehicle_use = any (private.vehicle_uses())) then raise exception 'choose the vehicle use' using errcode = '22023'; end if;
  if p_territory is not null and not (p_territory = any (private.territories())) then raise exception 'choose where the vehicle is used' using errcode = '22023'; end if;
  if v_value is not null and (v_value < 0 or v_value > 10000000) then raise exception 'check the vehicle value' using errcode = '22023'; end if;
  if p_year_of_manufacture is not null and (p_year_of_manufacture < 1950 or p_year_of_manufacture > extract(year from now())::int + 1) then
    raise exception 'check the year of manufacture' using errcode = '22023';
  end if;
  select * into v_policy from public.policies where id = p_policy_id and fleet_id = p_fleet_id;
  if not found then raise exception 'policy does not belong to this fleet' using errcode = '23503'; end if;
  v_tz := private.rules_timezone(v_fleet.insurer_id);
  v_eff_date := (p_effective_at at time zone v_tz)::date;

  v_breaches := private.authority_breaches(p_policy_id, p_effective_at, v_reg, p_vehicle_type, p_vehicle_use, p_territory, v_value, p_year_of_manufacture);

  if jsonb_array_length(v_breaches) = 0 then
    perform set_config('stratify.cover_ok', 'on', true);
    v_period := public.add_vehicle_cover(p_fleet_id, p_policy_id, v_reg, p_effective_at, p_make_model, p_note);
    perform set_config('stratify.cover_ok', 'off', true);
    perform private.save_vehicle_details(p_fleet_id, v_reg, p_vehicle_type, p_vehicle_use, p_territory, v_value, p_year_of_manufacture);
    return jsonb_build_object('status', 'added', 'id', v_period);
  end if;

  if not v_policy.active or v_eff_date < v_policy.valid_from or (v_policy.valid_to is not null and v_eff_date > v_policy.valid_to) then
    raise exception 'policy is not active on %', v_eff_date using errcode = '23514';
  end if;
  if p_effective_at < now() - interval '2 minutes' then raise exception 'cover cannot start earlier than the moment it is requested' using errcode = '42501'; end if;
  if exists (select 1 from public.coverage_periods cp join public.vehicles v on v.id = cp.vehicle_id
              where v.registration = v_reg and cp.voided_at is null and (cp.cover_end is null or cp.cover_end > now())) then
    raise exception 'vehicle % already has cover', v_reg using errcode = '23P01';
  end if;
  v_rule := private.authority_rule_for(p_policy_id, v_eff_date);
  begin
    insert into public.cover_referrals (fleet_id, insurer_id, policy_id, registration, make_model, vehicle_type, requested_effective_at, request_note, created_by,
                                        vehicle_use, territory, declared_value, year_of_manufacture, breaches, rule_id)
    values (p_fleet_id, v_fleet.insurer_id, p_policy_id, v_reg, nullif(btrim(coalesce(p_make_model, '')), ''), p_vehicle_type, p_effective_at, nullif(btrim(coalesce(p_note, '')), ''), v_user,
            p_vehicle_use, p_territory, v_value, p_year_of_manufacture, v_breaches, v_rule.id)
    returning id into v_id;
  exception when unique_violation then raise exception 'vehicle % is already awaiting authorisation', v_reg using errcode = '23505';
  end;
  perform private.write_audit(p_fleet_id, 'cover.referred', 'cover_referral', v_id, null,
    jsonb_build_object('registration', v_reg, 'vehicle_type', p_vehicle_type, 'policy_id', p_policy_id, 'requested_effective_at', p_effective_at,
                       'breaches', v_breaches, 'rule_id', v_rule.id), p_note);
  return jsonb_build_object('status', 'referred', 'id', v_id, 'breaches', v_breaches);
end $$;

-- ---- the insurer's decision. Authorising a referral that broke a rule is an override and needs a reason. Where the insurer has named
-- who holds authority to authorise referrals, only those people can, and only up to their value limit. Every decision is kept.
drop function if exists public.decide_cover_referral(uuid, text, text, timestamptz, numeric);
create or replace function public.decide_cover_referral(p_referral uuid, p_decision text, p_message text default null, p_effective_at timestamptz default null,
  p_daily_rate numeric default null, p_reason text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user(); r public.cover_referrals; v_eff timestamptz; v_period uuid; v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_rate numeric := case when p_decision = 'approve' then p_daily_rate end; g public.authority_grants; v_override boolean;
begin
  select * into r from public.cover_referrals where id = p_referral for update;
  if not found or not private.has_permission(r.insurer_id, 'referrals.decide') then raise exception 'permission denied' using errcode = '42501'; end if;
  if r.status not in ('awaiting_authorisation', 'queried') then raise exception 'this request is already %', replace(r.status, '_', ' ') using errcode = '22023'; end if;
  if p_decision not in ('approve', 'query', 'decline') then raise exception 'choose approve, query or decline' using errcode = '22023'; end if;
  if p_decision in ('query', 'decline') and v_msg is null then raise exception 'write a message for the customer' using errcode = '22023'; end if;
  if v_rate is not null and (v_rate < 0 or v_rate > 10000) then raise exception 'check the daily rate' using errcode = '22023'; end if;
  if v_reason is not null and char_length(v_reason) > 2000 then raise exception 'keep the reason under 2000 characters' using errcode = '22023'; end if;
  v_override := p_decision = 'approve' and jsonb_array_length(coalesce(r.breaches, '[]'::jsonb)) > 0;

  if p_decision = 'approve' then
    if exists (select 1 from public.authority_grants where insurer_id = r.insurer_id and action = 'approve_referral' and revoked_at is null) then
      select * into g from public.authority_grants where insurer_id = r.insurer_id and user_id = v_user and action = 'approve_referral' and revoked_at is null;
      if g.id is null then raise exception 'you do not hold authority to authorise vehicles for this insurer; ask someone who does' using errcode = '42501'; end if;
      if g.max_vehicle_value is not null and (r.declared_value is null or r.declared_value > g.max_vehicle_value) then
        raise exception 'this vehicle is above your authority limit of %; ask someone with a higher limit', private.money(g.max_vehicle_value) using errcode = '42501';
      end if;
    end if;
    if v_override and v_reason is null then raise exception 'write the reason for authorising a vehicle outside the rulebook' using errcode = '22023'; end if;
    v_eff := coalesce(p_effective_at, greatest(r.requested_effective_at, now()));
    perform set_config('stratify.cover_ok', 'on', true);
    v_period := public.add_vehicle_cover(r.fleet_id, r.policy_id, r.registration, v_eff, r.make_model, 'Authorised by the insurer');
    perform set_config('stratify.cover_ok', 'off', true);
    perform private.save_vehicle_details(r.fleet_id, r.registration, r.vehicle_type, r.vehicle_use, r.territory, r.declared_value, r.year_of_manufacture);
    update public.cover_referrals set status = 'approved', decided_at = now(), decided_by = v_user, updated_at = now(), period_id = v_period,
           agreed_daily_rate = round(v_rate, 4) where id = r.id;
  elsif p_decision = 'query' then
    update public.cover_referrals set status = 'queried', updated_at = now() where id = r.id;
  else
    update public.cover_referrals set status = 'declined', decided_at = now(), decided_by = v_user, updated_at = now() where id = r.id;
  end if;
  if v_msg is not null then
    insert into public.cover_referral_messages (referral_id, fleet_id, side, author_id, body) values (r.id, r.fleet_id, 'insurer', v_user, v_msg);
  end if;
  insert into public.authority_decisions (referral_id, insurer_id, fleet_id, registration, decision, breaches, is_override, reason, agreed_daily_rate, rule_id, decided_by)
  values (r.id, r.insurer_id, r.fleet_id, r.registration, p_decision, coalesce(r.breaches, '[]'::jsonb), v_override, coalesce(v_reason, v_msg), round(v_rate, 4), r.rule_id, v_user);
  perform private.write_audit(r.fleet_id, 'cover.referral_' || case p_decision when 'approve' then 'approved' when 'query' then 'queried' else 'declined' end,
    'cover_referral', r.id, jsonb_build_object('status', r.status),
    jsonb_build_object('registration', r.registration, 'decision', p_decision, 'agreed_daily_rate', round(v_rate, 4), 'override', v_override, 'breaches', r.breaches),
    coalesce(v_reason, v_msg));
  if v_override then
    perform private.write_audit(r.insurer_id, 'authority.override', 'cover_referral', r.id, null,
      jsonb_build_object('registration', r.registration, 'breaches', r.breaches, 'rule_id', r.rule_id), v_reason);
  end if;
  return case p_decision when 'approve' then 'approved' when 'query' then 'queried' else 'declined' end;
end $$;

revoke all on function private.authority_rule_for(uuid, date), private.money(numeric),
  private.authority_breaches(uuid, timestamptz, text, text, text, text, numeric, int),
  private.save_vehicle_details(uuid, text, text, text, text, numeric, int), private.vehicle_uses(), private.territories() from public, anon, authenticated;
revoke all on function public.set_authority_rules(uuid, uuid, date, boolean, text[], text[], text[], numeric, int, int, numeric, numeric, int, int, int, text),
  public.grant_authority(uuid, uuid, text, numeric, text), public.revoke_authority(uuid), public.authority_people(uuid),
  public.authority_driver_exceptions(uuid), public.add_vehicle_cover(uuid, uuid, text, timestamptz, text, text),
  public.request_vehicle_cover(uuid, uuid, text, timestamptz, text, text, text, text, text, numeric, int),
  public.decide_cover_referral(uuid, text, text, timestamptz, numeric, text) from public, anon;
grant execute on function public.set_authority_rules(uuid, uuid, date, boolean, text[], text[], text[], numeric, int, int, numeric, numeric, int, int, int, text),
  public.grant_authority(uuid, uuid, text, numeric, text), public.revoke_authority(uuid), public.authority_people(uuid),
  public.authority_driver_exceptions(uuid), public.add_vehicle_cover(uuid, uuid, text, timestamptz, text, text),
  public.request_vehicle_cover(uuid, uuid, text, timestamptz, text, text, text, text, text, numeric, int),
  public.decide_cover_referral(uuid, text, text, timestamptz, numeric, text) to authenticated;

notify pgrst, 'reload schema';

commit;
