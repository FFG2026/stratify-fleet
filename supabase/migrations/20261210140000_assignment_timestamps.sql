-- Driver assignments get an exact start and end time, so a claim can show who had the vehicle at the moment of the incident.
-- The existing date columns stay and keep working; the times are added alongside them.

alter table public.vehicle_assignments add column started_at timestamptz, add column ended_at timestamptz;

-- Existing rows: the time the record was made if it started that day, otherwise the start of the chosen day (UK time).
update public.vehicle_assignments
   set started_at = case when assigned_from = (created_at at time zone 'Europe/London')::date then created_at
                         else (assigned_from::timestamp at time zone 'Europe/London') end;
alter table public.vehicle_assignments alter column started_at set not null, alter column started_at set default now();

create or replace function public.assign_driver(p_vehicle uuid, p_user uuid, p_from date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_fleet uuid; v_id uuid; v_start timestamptz;
begin
  perform private.require_user();
  select fleet_id into v_fleet from public.vehicles where id = p_vehicle;
  if v_fleet is null or not private.has_permission(v_fleet, 'coverage.add') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_from is null then raise exception 'choose the date the driver takes the vehicle' using errcode = '22023'; end if;
  if not exists (select 1 from public.memberships m where m.user_id = p_user and m.organisation_id = v_fleet and m.role = 'driver' and m.active) then
    raise exception 'that person is not an active driver in this fleet' using errcode = '22023';
  end if;
  if exists (select 1 from public.vehicle_assignments a where a.vehicle_id = p_vehicle and a.user_id = p_user
             and (a.assigned_to is null or a.assigned_to >= p_from)) then
    raise exception 'that driver already has this vehicle for those dates' using errcode = '23505';
  end if;
  -- Assigned today: the exact time it is done. Another day: the start of that day, UK time.
  v_start := case when p_from = (now() at time zone 'Europe/London')::date then clock_timestamp() else (p_from::timestamp at time zone 'Europe/London') end;
  insert into public.vehicle_assignments (fleet_id, vehicle_id, user_id, assigned_from, started_at, created_by)
  values (v_fleet, p_vehicle, p_user, p_from, v_start, (select auth.uid())) returning id into v_id;
  perform private.write_audit(v_fleet, 'driver.assigned', 'vehicle_assignment', v_id, null,
    jsonb_build_object('vehicle_id', p_vehicle, 'user_id', p_user, 'assigned_from', p_from, 'started_at', v_start));
  return v_id;
end $$;

create or replace function public.end_assignment(p_assignment uuid, p_to date) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.vehicle_assignments; v_end timestamptz;
begin
  perform private.require_user();
  select * into a from public.vehicle_assignments where id = p_assignment for update;
  if not found or not private.has_permission(a.fleet_id, 'coverage.add') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if a.assigned_to is not null then raise exception 'that assignment has already ended' using errcode = '22023'; end if;
  if p_to is null or p_to < a.assigned_from then raise exception 'the end date cannot be before the start date' using errcode = '22023'; end if;
  -- Ended today: the exact time. Another day: the end of that day, UK time.
  v_end := case when p_to = (now() at time zone 'Europe/London')::date then clock_timestamp() else ((p_to + 1)::timestamp at time zone 'Europe/London') - interval '1 second' end;
  update public.vehicle_assignments set assigned_to = p_to, ended_at = greatest(v_end, a.started_at) where id = a.id;
  perform private.write_audit(a.fleet_id, 'driver.unassigned', 'vehicle_assignment', a.id,
    jsonb_build_object('assigned_to', null), jsonb_build_object('assigned_to', p_to, 'ended_at', v_end));
end $$;
