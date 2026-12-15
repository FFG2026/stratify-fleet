-- Vehicle hire: bookings, double-booking, cover at check-out, condition reports, damage recharges, claim links and tenancy.
-- Self-contained: it creates its own fictional insurer, fleets, users, vehicles and cover.
-- Run inside a transaction that is rolled back. A passing run ends with: ERROR: VEHICLE HIRE TESTS PASSED (n checks).
do $$
declare
  I1 uuid := gen_random_uuid(); F1 uuid := gen_random_uuid(); F2 uuid := gen_random_uuid();
  FM uuid := gen_random_uuid(); FACC uuid := gen_random_uuid(); OTHER uuid := gen_random_uuid(); IA uuid := gen_random_uuid();
  P1 uuid; V1 uuid; V2 uuid; C1 uuid; C2 uuid; H1 uuid; H2 uuid; H3 uuid; ins uuid; cl uuid; cl_other uuid; d1 uuid;
  ts timestamptz; n int; s text; checks int := 0;
  photos jsonb;
begin
  insert into public.organisations (id, kind, name) values (I1, 'insurer', 'VH Test Insurer');
  insert into public.organisations (id, kind, name, insurer_id) values (F1, 'fleet', 'VH Test Hire Co', I1), (F2, 'fleet', 'VH Test Other Fleet', I1);
  insert into auth.users (id, instance_id, aud, role, email) values
    (FM, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vh-fm@x.test'),
    (FACC, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vh-facc@x.test'),
    (OTHER, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vh-other@x.test'),
    (IA, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vh-ia@x.test');
  insert into public.memberships (user_id, organisation_id, role) values (FM, F1, 'fleet_manager'), (FACC, F1, 'fleet_accounts'), (OTHER, F2, 'fleet_admin'), (IA, I1, 'insurer_admin');
  insert into public.policies (insurer_id, fleet_id, policy_number, valid_from) values (I1, F1, 'VH-POL-1', date '2026-01-01') returning id into P1;
  insert into public.vehicles (fleet_id, registration, make_model) values (F1, 'VH26AAA', 'Ford Transit') returning id into V1;
  insert into public.vehicles (fleet_id, registration, make_model) values (F1, 'VH26BBB', 'Ford Transit') returning id into V2;
  -- V1 is on cover; V2 is not.
  insert into public.coverage_periods (vehicle_id, fleet_id, policy_id, cover_start, created_by) values (V1, F1, P1, now() - interval '30 days', FM);
  photos := jsonb_build_array(jsonb_build_object('position','front','storage_path',F1::text||'/hire/'||gen_random_uuid()||'.jpg','content_type','image/jpeg','size_bytes',1000),
                              jsonb_build_object('position','signature','storage_path',F1::text||'/hire/'||gen_random_uuid()||'.png','content_type','image/png','size_bytes',500));

  perform set_config('request.jwt.claims', json_build_object('sub', FM, 'role', 'authenticated', 'aal', 'aal1')::text, true); set local role authenticated;
  insert into public.hire_customers (fleet_id, name, phone, licence_number) values (F1, 'Jamie Hirer', '07000 000000', 'HIRER901010JA9AB') returning id into C1;
  insert into public.hire_customers (fleet_id, name, blocked) values (F1, 'Blocked Person', true) returning id into C2;

  -- T1 booking gets a reference and starts as booked
  insert into public.hires (fleet_id, vehicle_id, customer_id, starts_at, ends_at, daily_rate, deposit, deposit_status)
    values (F1, V1, C1, now() - interval '1 hour', now() + interval '3 days', 45, 250, 'held') returning id, reference into H1, s;
  if s not like 'HIRE-%' then raise exception 'T1 reference not generated: %', s; end if; checks := checks + 1;
  -- T2 no double booking of the same vehicle
  begin insert into public.hires (fleet_id, vehicle_id, customer_id, starts_at, ends_at) values (F1, V1, C1, now() + interval '1 day', now() + interval '5 days');
    raise exception 'T2 double booking allowed'; exception when exclusion_violation then null; end; checks := checks + 1;
  -- T3 back-to-back booking is fine
  insert into public.hires (fleet_id, vehicle_id, customer_id, starts_at, ends_at) values (F1, V1, C1, now() + interval '3 days', now() + interval '4 days') returning id into H2; checks := checks + 1;
  -- T4 blocked customers cannot be booked
  begin insert into public.hires (fleet_id, vehicle_id, customer_id, starts_at, ends_at) values (F1, V2, C2, now() + interval '10 days', now() + interval '11 days');
    raise exception 'T4 blocked customer booked'; exception when sqlstate '22023' then null; end; checks := checks + 1;
  -- T5 cannot jump straight to on hire
  begin update public.hires set status = 'on_hire' where id = H1; raise exception 'T5 skipped check-out'; exception when sqlstate '22023' then null; end; checks := checks + 1;
  -- T6 vehicle with no cover cannot be checked out
  insert into public.hires (fleet_id, vehicle_id, customer_id, starts_at, ends_at) values (F1, V2, C1, now(), now() + interval '1 day') returning id into H3;
  select updated_at into ts from public.hires where id = H3;
  begin perform public.hire_check_out(H3, ts, '{"mileage":1000,"fuel_eighths":8,"signed_by":"Jamie Hirer"}', photos);
    raise exception 'T6 uninsured vehicle went out'; exception when sqlstate '22023' then null; end; checks := checks + 1;
  -- T7 check-out needs a vehicle photo
  select updated_at into ts from public.hires where id = H1;
  begin perform public.hire_check_out(H1, ts, '{"mileage":1000,"fuel_eighths":8,"signed_by":"Jamie Hirer"}', jsonb_build_array(photos->1));
    raise exception 'T7 check-out without photos'; exception when sqlstate '22023' then null; end; checks := checks + 1;
  -- T8 stale form is refused
  begin perform public.hire_check_out(H1, ts - interval '1 second', '{"mileage":1000,"fuel_eighths":8,"signed_by":"Jamie Hirer"}', photos);
    raise exception 'T8 stale check-out accepted'; exception when sqlstate '40001' then null; end; checks := checks + 1;
  -- T9 check-out records cover, photos and availability
  ins := public.hire_check_out(H1, ts, '{"mileage":1000,"fuel_eighths":8,"checklist":{"keys":true},"signed_by":"Jamie Hirer"}', photos);
  select count(*) into n from public.hires where id = H1 and status = 'on_hire' and coverage_period_id is not null and policy_id = P1 and checked_out_at is not null;
  if n <> 1 then raise exception 'T9 hire not on hire with cover'; end if;
  select count(*) into n from public.hire_photos where inspection_id = ins; if n <> 2 then raise exception 'T9 photos missing'; end if;
  select operational_status into s from public.crm_vehicle_availability where id = V1; if s <> 'on_hire' then raise exception 'T9 availability %', s; end if;
  checks := checks + 1;
  -- T10 signed reports and photos cannot be edited
  begin update public.hire_inspections set mileage = 1 where id = ins; raise exception 'T10 report edited'; exception when insufficient_privilege then null; end;
  begin update public.hire_photos set note = 'x' where inspection_id = ins; raise exception 'T10 photo edited'; exception when insufficient_privilege then null; end;
  checks := checks + 1;
  -- T11 check-out cover cannot be rewritten, customer locked
  begin update public.hires set coverage_period_id = null where id = H1; raise exception 'T11 cover rewritten'; exception when sqlstate '42501' then null; end;
  begin update public.hires set customer_id = C2 where id = H1; raise exception 'T11 customer swapped'; exception when sqlstate '22023' then null; end;
  checks := checks + 1;
  -- T12 return mileage below check-out is refused
  select updated_at into ts from public.hires where id = H1;
  begin perform public.hire_check_in(H1, ts, '{"mileage":900,"fuel_eighths":4,"signed_by":"Jamie Hirer"}', photos - 1, '[]');
    raise exception 'T12 mileage went backwards'; exception when sqlstate '22023' then null; end; checks := checks + 1;
  -- T13 check-in with damage creates recharges and updates mileage
  photos := jsonb_build_array(jsonb_build_object('position','damage','storage_path',F1::text||'/hire/'||gen_random_uuid()||'.jpg','content_type','image/jpeg','size_bytes',1000));
  perform public.hire_check_in(H1, ts, '{"mileage":1350,"fuel_eighths":4,"signed_by":"Jamie Hirer"}', photos,
    '[{"area":"Rear bumper","description":"Scuff 10cm","severity":"minor","repair_cost":"180","recharge_amount":"150"},{"area":"Wing mirror","description":"Cracked glass","repair_cost":"60"}]');
  select count(*) into n from public.hire_damage where hire_id = H1 and recharge_status = 'to_invoice'; if n <> 1 then raise exception 'T13 recharge missing'; end if;
  select count(*) into n from public.hire_damage where hire_id = H1 and recharge_status = 'not_recharged'; if n <> 1 then raise exception 'T13 non-recharge missing'; end if;
  select count(*) into n from public.crm_vehicle_profiles where vehicle_id = V1 and mileage = 1350; if n <> 1 then raise exception 'T13 mileage not updated'; end if;
  select count(*) into n from public.hires where id = H1 and status = 'returned' and returned_at is not null; if n <> 1 then raise exception 'T13 not returned'; end if;
  checks := checks + 1;
  -- T14 cannot close with deposit held or recharges open
  begin update public.hires set status = 'closed' where id = H1; raise exception 'T14 closed with deposit held'; exception when sqlstate '22023' then null; end;
  update public.hires set deposit_status = 'part_retained', deposit_retained = 150 where id = H1;
  begin update public.hires set status = 'closed' where id = H1; raise exception 'T14 closed with open recharge'; exception when sqlstate '22023' then null; end;
  update public.hire_damage set recharge_status = 'paid' where hire_id = H1 and recharge_status = 'to_invoice';
  update public.hires set status = 'closed' where id = H1;
  begin update public.hires set notes = 'late edit' where id = H1; raise exception 'T14 closed hire edited'; exception when sqlstate '22023' then null; end;
  checks := checks + 1;
  reset role;

  -- claims during and outside the hire
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, vehicle_id, registration, origin, reported_by, incident_at, location, description, anyone_injured)
    values ('VH-CL-1', F1, I1, P1, V1, 'VH26AAA', 'fleet', FM, now(), 'Kent', 'Hirer reversed into a post', false) returning id into cl;
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, vehicle_id, registration, origin, reported_by, incident_at, location, description, anyone_injured)
    values ('VH-CL-2', F1, I1, P1, V1, 'VH26AAA', 'fleet', FM, now() - interval '20 days', 'Kent', 'Happened before the hire', false) returning id into cl_other;
  perform set_config('request.jwt.claims', json_build_object('sub', FM, 'role', 'authenticated', 'aal', 'aal1')::text, true); set local role authenticated;
  -- T15 link a claim during the hire; refuse one from before it
  insert into public.hire_claims (fleet_id, hire_id, claim_id) values (F1, H1, cl);
  begin insert into public.hire_claims (fleet_id, hire_id, claim_id) values (F1, H1, cl_other); raise exception 'T15 claim outside hire linked'; exception when sqlstate '22023' then null; end;
  checks := checks + 1;
  -- T16 cancel a booking, then the slot is free again
  update public.hires set status = 'cancelled' where id = H2;
  insert into public.hires (fleet_id, vehicle_id, customer_id, starts_at, ends_at) values (F1, V1, C1, now() + interval '3 days', now() + interval '4 days');
  checks := checks + 1;
  -- T17 audit history recorded
  select count(*) into n from public.crm_events where entity_id = H1 and entity_type = 'hires'; if n < 4 then raise exception 'T17 audit rows %', n; end if;
  checks := checks + 1;
  reset role;

  -- T18 accounts role can read but not book
  perform set_config('request.jwt.claims', json_build_object('sub', FACC, 'role', 'authenticated', 'aal', 'aal1')::text, true); set local role authenticated;
  select count(*) into n from public.hires where fleet_id = F1; if n < 3 then raise exception 'T18 accounts cannot read hires'; end if;
  begin insert into public.hires (fleet_id, vehicle_id, customer_id, starts_at, ends_at) values (F1, V2, C1, now() + interval '20 days', now() + interval '21 days');
    raise exception 'T18 accounts booked a hire'; exception when insufficient_privilege then null; end;
  reset role; checks := checks + 1;
  -- T19 another fleet sees nothing and cannot check out
  perform set_config('request.jwt.claims', json_build_object('sub', OTHER, 'role', 'authenticated', 'aal', 'aal1')::text, true); set local role authenticated;
  select count(*) into n from public.hires; if n <> 0 then raise exception 'T19 other fleet sees hires'; end if;
  select count(*) into n from public.hire_customers; if n <> 0 then raise exception 'T19 other fleet sees hire customers'; end if;
  begin perform public.hire_check_out(H3, now(), '{}', '[]'); raise exception 'T19 other fleet checked out'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 1;

  raise exception 'VEHICLE HIRE TESTS PASSED (% checks)', checks;
end $$;
