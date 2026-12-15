-- Claims bordereau: the monthly claims report an insurer or capacity provider expects alongside the premium bordereau.
-- Adds the claim fields it needs (cause of loss, liability, recoveries, salvage, excess) and one report function.
-- Everything here is insurer side only. The fleet and the driver never see costs, cause coding or liability.
--
-- How the figures work:
--   * claim_costs already keeps every save (append-only). Each row is the position "to date": paid so far, reserve outstanding,
--     and now recoveries so far, salvage so far and the policyholder excess. The latest row before a moment is the position then.
--   * Month figures compare the position at the end of the month with the position at the end of the month before, so
--     "paid this month" is paid to date at month end minus paid to date at the previous month end.
--   * Incurred = paid + reserve (the same gross figure the burn rate uses). Net incurred = incurred - recoveries - salvage.
--   * Open or closed at month end comes from the claim's own closed / reopened history, so a claim reopened later still shows as
--     closed in the month it was closed.

-- ---- recoveries, salvage and excess on the cost history
alter table public.claim_costs
  add column recoveries numeric(12,2) not null default 0 check (recoveries >= 0),
  add column salvage    numeric(12,2) not null default 0 check (salvage >= 0),
  add column excess     numeric(12,2) not null default 0 check (excess >= 0);

-- Replaces the earlier version. Leaving recoveries, salvage or excess out keeps the last recorded figure.
drop function public.set_claim_cost(uuid, numeric, numeric, text);
create function public.set_claim_cost(p_claim uuid, p_paid numeric, p_reserve numeric, p_note text default null,
  p_recoveries numeric default null, p_salvage numeric default null, p_excess numeric default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); c public.claims; v_id uuid; prev public.claim_costs; v_rec numeric; v_sal numeric; v_exc numeric;
begin
  c := private.insurer_claim(p_claim);
  if p_paid is null or p_reserve is null or p_paid < 0 or p_reserve < 0 then raise exception 'enter paid and reserve as amounts of 0 or more' using errcode = '22023'; end if;
  if coalesce(p_recoveries, 0) < 0 or coalesce(p_salvage, 0) < 0 or coalesce(p_excess, 0) < 0 then raise exception 'enter recoveries, salvage and excess as amounts of 0 or more' using errcode = '22023'; end if;
  select * into prev from public.claim_costs where claim_id = c.id order by recorded_at desc limit 1;
  v_rec := round(coalesce(p_recoveries, prev.recoveries, 0), 2); v_sal := round(coalesce(p_salvage, prev.salvage, 0), 2); v_exc := round(coalesce(p_excess, prev.excess, 0), 2);
  insert into public.claim_costs (claim_id, fleet_id, insurer_id, paid, reserve, recoveries, salvage, excess, note, recorded_by)
  values (c.id, c.fleet_id, c.insurer_id, round(p_paid, 2), round(p_reserve, 2), v_rec, v_sal, v_exc, nullif(btrim(coalesce(p_note, '')), ''), v_user) returning id into v_id;
  perform private.write_audit(c.insurer_id, 'claim.cost_set', 'claim', c.id, null,
    jsonb_build_object('paid', round(p_paid, 2), 'reserve', round(p_reserve, 2), 'recoveries', v_rec, 'salvage', v_sal, 'excess', v_exc), p_note);
  return v_id;
end $$;

-- ---- cause of loss and liability (insurer only; one current row per claim, every change audited)
create table public.claim_details (
  claim_id   uuid primary key references public.claims (id) on delete cascade,
  insurer_id uuid not null references public.organisations (id),
  cause      text check (cause in ('collision_vehicle', 'collision_object', 'rear_end', 'reversing', 'parked', 'pedestrian_cyclist', 'animal',
                                   'theft', 'attempted_theft', 'vandalism', 'fire', 'windscreen', 'weather', 'other')),
  liability  text check (liability in ('fault', 'non_fault', 'split', 'disputed', 'unknown')),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.claim_details enable row level security;
create policy claim_details_read on public.claim_details for select to authenticated
  using ('insurer' = any (private.claim_sides(claim_id)));
revoke all on public.claim_details from anon;
revoke insert, update, delete, truncate on public.claim_details from authenticated;
grant select on public.claim_details to authenticated;

create function public.set_claim_details(p_claim uuid, p_cause text, p_liability text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); c public.claims; old public.claim_details;
begin
  c := private.insurer_claim(p_claim);
  p_cause := nullif(btrim(coalesce(p_cause, '')), ''); p_liability := nullif(btrim(coalesce(p_liability, '')), '');
  if p_cause is not null and p_cause not in ('collision_vehicle', 'collision_object', 'rear_end', 'reversing', 'parked', 'pedestrian_cyclist', 'animal',
                                              'theft', 'attempted_theft', 'vandalism', 'fire', 'windscreen', 'weather', 'other') then
    raise exception 'choose a cause of loss from the list' using errcode = '22023'; end if;
  if p_liability is not null and p_liability not in ('fault', 'non_fault', 'split', 'disputed', 'unknown') then
    raise exception 'choose a liability from the list' using errcode = '22023'; end if;
  select * into old from public.claim_details where claim_id = c.id;
  insert into public.claim_details (claim_id, insurer_id, cause, liability, updated_by, updated_at)
    values (c.id, c.insurer_id, p_cause, p_liability, v_user, now())
  on conflict (claim_id) do update set cause = excluded.cause, liability = excluded.liability, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.write_audit(c.insurer_id, 'claim.details_set', 'claim', c.id,
    case when old.claim_id is null then null else jsonb_build_object('cause', old.cause, 'liability', old.liability) end,
    jsonb_build_object('cause', p_cause, 'liability', p_liability));
end $$;

-- ---- the claims bordereau for one insurer and one month
-- A claim is on the month's bordereau when it had been sent to the insurer by the end of the month and it was open at some point
-- in the month (not closed before the month began), or its figures moved in the month.
create function public.insurer_claims_bordereau(p_insurer uuid, p_month date)
returns table (
  claim_id uuid, reference text, insurer_reference text, policy_number text, policy_from date, policy_to date, fleet_name text,
  registration text, driver_name text, incident_date date, location text, description text,
  reported_date date, notified_date date, cause text, liability text, anyone_injured boolean, third_party_involved boolean,
  status_at_month_end text, closed_date date, outcome text, new_this_month boolean, closed_this_month boolean,
  paid_previous numeric, paid_this_month numeric, paid_to_date numeric,
  reserve_previous numeric, reserve numeric, incurred_previous numeric, incurred numeric, incurred_movement numeric,
  recoveries_this_month numeric, recoveries_to_date numeric, salvage_to_date numeric, excess numeric, net_incurred numeric
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ms date; v_from timestamptz; v_to timestamptz;
begin
  perform private.require_user();
  if p_insurer is null or p_month is null or not private.has_permission(p_insurer, 'claim.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  v_ms := date_trunc('month', p_month)::date;
  v_from := v_ms::timestamp at time zone 'Europe/London';
  v_to := (v_ms + interval '1 month')::timestamp at time zone 'Europe/London';
  return query
    with base as (
      select c.*, pol.policy_number as pol_number, pol.valid_from as pol_from, pol.valid_to as pol_to, o.name as org_name,
             -- latest closed / reopened event before month end decides open or closed at month end
             (select e.kind from public.claim_events e where e.claim_id = c.id and e.kind in ('closed', 'reopened') and e.created_at < v_to order by e.created_at desc limit 1) as last_kind,
             (select e.created_at from public.claim_events e where e.claim_id = c.id and e.kind = 'closed' and e.created_at < v_to order by e.created_at desc limit 1) as last_closed,
             exists (select 1 from public.claim_events e where e.claim_id = c.id and e.kind = 'reopened' and e.created_at < v_to) as was_reopened
        from public.claims c
        join public.organisations o on o.id = c.fleet_id
        left join public.policies pol on pol.id = c.policy_id
       where c.insurer_id = p_insurer and c.submitted_at is not null and c.submitted_at < v_to
    ), pos as (
      select b.*,
             coalesce(now_c.paid, 0) as p_now, coalesce(now_c.reserve, 0) as r_now, coalesce(now_c.recoveries, 0) as rec_now,
             coalesce(now_c.salvage, 0) as sal_now, coalesce(now_c.excess, 0) as exc_now,
             coalesce(prev_c.paid, 0) as p_prev, coalesce(prev_c.reserve, 0) as r_prev, coalesce(prev_c.recoveries, 0) as rec_prev,
             coalesce(prev_c.salvage, 0) as sal_prev,
             exists (select 1 from public.claim_costs cc where cc.claim_id = b.id and cc.recorded_at >= v_from and cc.recorded_at < v_to) as moved,
             -- closed at month end: event history when there is any, otherwise the claim's own closed date
             case when b.last_kind is not null then b.last_kind = 'closed' else b.closed_at is not null and b.closed_at < v_to end as is_closed,
             case when b.last_kind is not null then b.last_closed else case when b.closed_at < v_to then b.closed_at end end as closed_ts
        from base b
        left join lateral (select cc.* from public.claim_costs cc where cc.claim_id = b.id and cc.recorded_at < v_to order by cc.recorded_at desc limit 1) now_c on true
        left join lateral (select cc.* from public.claim_costs cc where cc.claim_id = b.id and cc.recorded_at < v_from order by cc.recorded_at desc limit 1) prev_c on true
    )
    select p.id, p.reference, p.insurer_reference, p.pol_number, p.pol_from, p.pol_to, p.org_name,
           p.registration, p.driver_name, (p.incident_at at time zone 'Europe/London')::date, p.location, left(p.description, 250),
           (p.created_at at time zone 'Europe/London')::date, (p.submitted_at at time zone 'Europe/London')::date,
           d.cause, d.liability, p.anyone_injured, p.third_party_involved,
           case when p.is_closed then 'closed' when p.was_reopened then 'reopened' else 'open' end,
           case when p.is_closed then (p.closed_ts at time zone 'Europe/London')::date end,
           case when p.is_closed and p.closed_at is not null then p.outcome end,
           p.submitted_at >= v_from,
           p.is_closed and p.closed_ts >= v_from,
           p.p_prev, p.p_now - p.p_prev, p.p_now,
           p.r_prev, p.r_now, p.p_prev + p.r_prev, p.p_now + p.r_now, (p.p_now + p.r_now) - (p.p_prev + p.r_prev),
           p.rec_now - p.rec_prev, p.rec_now, p.sal_now, p.exc_now, p.p_now + p.r_now - p.rec_now - p.sal_now
      from pos p
      left join public.claim_details d on d.claim_id = p.id
     where not (p.is_closed and p.closed_ts < v_from) or p.moved
     order by p.org_name, p.pol_number, p.incident_at, p.reference;
end $$;

revoke all on function public.set_claim_cost(uuid, numeric, numeric, text, numeric, numeric, numeric), public.set_claim_details(uuid, text, text),
  public.insurer_claims_bordereau(uuid, date) from public, anon;
grant execute on function public.set_claim_cost(uuid, numeric, numeric, text, numeric, numeric, numeric), public.set_claim_details(uuid, text, text),
  public.insurer_claims_bordereau(uuid, date) to authenticated;
