-- Vehicle colour. Self-contained: it creates its own fictional insurer, fleets, users and policy.
-- Run inside a transaction that is rolled back. A passing run ends with: ERROR: VEHICLE COLOUR TESTS PASSED (n checks).
do $$
declare
  I1 uuid := gen_random_uuid(); F1 uuid := gen_random_uuid(); F2 uuid := gen_random_uuid();
  IA uuid := gen_random_uuid(); FA uuid := gen_random_uuid(); FB uuid := gen_random_uuid();
  P1 uuid; ref uuid; c text; checks int := 0;
begin
  insert into public.organisations (id, kind, name) values (I1, 'insurer', 'VC Test Insurer');
  insert into public.organisations (id, kind, name, insurer_id) values (F1, 'fleet', 'VC Test Fleet One', I1), (F2, 'fleet', 'VC Test Fleet Two', I1);
  insert into auth.users (id, instance_id, aud, role, email) values
    (IA, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vc-ia@x.test'),
    (FA, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vc-fa@x.test'),
    (FB, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vc-fb@x.test');
  insert into public.memberships (user_id, organisation_id, role) values (IA, I1, 'insurer_admin'), (FA, F1, 'fleet_admin'), (FB, F2, 'fleet_admin');
  insert into public.policies (insurer_id, fleet_id, policy_number, valid_from) values (I1, F1, 'VC-POL-1', date '2026-01-01') returning id into P1;

  -- straight on cover, then colour saved on the vehicle
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.request_vehicle_cover(F1, P1, 'AB12 CDE', now(), 'Ford Transit', 'van_3_5t');
  perform public.save_vehicle_colour(F1, 'ab12cde', ' White ');
  reset role;
  select colour into c from public.vehicles where fleet_id = F1 and registration = 'AB12CDE';
  if c is distinct from 'White' then raise exception 'T1 colour not saved on vehicle: %', c; end if; checks := checks + 1;

  -- empty colour changes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_vehicle_colour(F1, 'AB12CDE', '  ');
  reset role;
  select colour into c from public.vehicles where fleet_id = F1 and registration = 'AB12CDE';
  if c is distinct from 'White' then raise exception 'T2 empty colour overwrote: %', c; end if; checks := checks + 1;

  -- another fleet cannot set it
  perform set_config('request.jwt.claims', json_build_object('sub', FB, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.save_vehicle_colour(F1, 'AB12CDE', 'Red'); raise exception 'T3 other fleet set colour'; exception when sqlstate '42501' then null; end;
  begin perform public.save_vehicle_colour(F1, 'AB12CDE', repeat('x', 41)); raise exception 'T4 other fleet reached length check'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 2;

  -- too long is refused for the right fleet
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.save_vehicle_colour(F1, 'AB12CDE', repeat('x', 41)); raise exception 'T5 long colour accepted'; exception when sqlstate '22023' then null; end;
  reset role; checks := checks + 1;

  -- referred vehicle: colour waits on the referral and moves to the vehicle when authorised
  insert into public.cover_referrals (fleet_id, insurer_id, policy_id, registration, make_model, vehicle_type, requested_effective_at, created_by)
    values (F1, I1, P1, 'XY12ZZZ', 'Tesla Model Y', 'car', now() + interval '1 day', FA) returning id into ref;
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_vehicle_colour(F1, 'XY12ZZZ', 'Grey');
  reset role;
  select colour into c from public.cover_referrals where id = ref;
  if c is distinct from 'Grey' then raise exception 'T6 colour not on referral: %', c; end if; checks := checks + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.decide_cover_referral(ref, 'approve');
  reset role;
  select colour into c from public.vehicles where fleet_id = F1 and registration = 'XY12ZZZ';
  if c is distinct from 'Grey' then raise exception 'T7 colour not carried to vehicle on approval: %', c; end if; checks := checks + 1;

  -- anon cannot call it
  set local role anon;
  begin perform public.save_vehicle_colour(F1, 'AB12CDE', 'Red'); raise exception 'T8 anon called it'; exception when insufficient_privilege then null; end;
  reset role; checks := checks + 1;

  raise exception 'VEHICLE COLOUR TESTS PASSED (% checks)', checks;
end $$;
