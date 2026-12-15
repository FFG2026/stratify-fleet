-- Delegated authority rulebook. Self-contained: it creates its own fictional insurers, fleets, users and policies.
-- Run inside a transaction that is rolled back. A passing run ends with: ERROR: AUTHORITY RULEBOOK TESTS PASSED (n checks).
do $$
declare
  I1 uuid := gen_random_uuid(); I2 uuid := gen_random_uuid(); F1 uuid := gen_random_uuid(); F2 uuid := gen_random_uuid();
  IA uuid := gen_random_uuid(); IA2 uuid := gen_random_uuid(); IACC uuid := gen_random_uuid(); FA uuid := gen_random_uuid(); IB uuid := gen_random_uuid(); FB uuid := gen_random_uuid();
  P1 uuid; P2 uuid; P3 uuid; r jsonb; rid uuid; rid2 uuid; rid3 uuid; gid uuid; n int; t text; checks int := 0;
  yr int := extract(year from now())::int;
begin
  insert into public.organisations (id, kind, name) values (I1, 'insurer', 'AR Test Insurer One'), (I2, 'insurer', 'AR Test Insurer Two');
  insert into public.organisations (id, kind, name, insurer_id) values (F1, 'fleet', 'AR Test Fleet One', I1), (F2, 'fleet', 'AR Test Fleet Two', I2);
  insert into auth.users (id, instance_id, aud, role, email) values
    (IA, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-ia@x.test'),
    (IA2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-ia2@x.test'),
    (IACC, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-iacc@x.test'),
    (FA, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-fa@x.test'),
    (IB, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-ib@x.test'),
    (FB, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-fb@x.test');
  insert into public.memberships (user_id, organisation_id, role) values
    (IA, I1, 'insurer_admin'), (IA2, I1, 'insurer_admin'), (IACC, I1, 'insurer_accounts'), (FA, F1, 'fleet_admin'), (IB, I2, 'insurer_admin'), (FB, F2, 'fleet_admin');
  insert into public.policies (insurer_id, fleet_id, policy_number, valid_from) values (I1, F1, 'AR-POL-1', date '2026-01-01') returning id into P1;
  insert into public.policies (insurer_id, fleet_id, policy_number, valid_from) values (I1, F1, 'AR-POL-3', date '2026-01-01') returning id into P3;
  insert into public.policies (insurer_id, fleet_id, policy_number, valid_from) values (I2, F2, 'AR-POL-2', date '2026-01-01') returning id into P2;
  insert into public.rate_cards (policy_id, fleet_id, effective_from, daily_rate) values (P1, F1, date '2026-01-01', 10), (P3, F1, date '2026-01-01', 10);

  -- With no rulebook, additions behave as before
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.request_vehicle_cover(F1, P1, 'AR01AAA', now(), 'Ford Transit', 'van_3_5t');
  if r->>'status' <> 'added' then raise exception 'T1 no rulebook should add, got %', r; end if;
  perform public.add_vehicle_cover(F1, P1, 'AR02AAA', now(), 'Ford Transit');
  -- Only the insurer may set the rulebook
  begin perform public.set_authority_rules(I1, null, current_date); raise exception 'T2 fleet set rulebook'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 3;

  perform set_config('request.jwt.claims', json_build_object('sub', IACC, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.set_authority_rules(I1, null, current_date); raise exception 'T3 accounts role set rulebook'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', IB, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.set_authority_rules(I1, null, current_date); raise exception 'T4 other insurer set rulebook'; exception when sqlstate '42501' then null; end;
  begin perform public.set_authority_rules(I2, P1, current_date); raise exception 'T5 used another insurer''s policy'; exception when sqlstate '23503' then null; end;
  reset role; checks := checks + 2;

  -- Insurer-wide rulebook: vans and cars, own goods or courier, GB only, up to £40,000 and 10 years old, at most 4 vehicles, £120,000 fleet value
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.set_authority_rules(I1, null, current_date - 1); raise exception 'T6 backdated rulebook'; exception when sqlstate '22023' then null; end;
  begin perform public.set_authority_rules(I1, null, current_date, true, array['spaceship']); raise exception 'T7 unknown type'; exception when sqlstate '22023' then null; end;
  begin perform public.set_authority_rules(I1, null, current_date, p_min_driver_age => 30, p_max_driver_age => 25); raise exception 'T8 min age above max'; exception when sqlstate '22023' then null; end;
  perform public.set_authority_rules(I1, null, current_date, true, array['van_3_5t', 'car'], array['own_goods', 'courier'], array['gb'],
    40000, 10, 4, 120000, null, 21, 75, 6, 'Standard courier appetite');
  begin perform public.set_authority_rules(I1, null, current_date, true); raise exception 'T9 two rulebooks on one day'; exception when sqlstate '23505' then null; end;
  select count(*) into n from public.authority_rules where insurer_id = I1; if n <> 1 then raise exception 'T10 insurer sees % rulebooks', n; end if;
  reset role; checks := checks + 5;

  -- Other insurer and the fleet cannot read it
  perform set_config('request.jwt.claims', json_build_object('sub', IB, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.authority_rules; if n <> 0 then raise exception 'T11 other insurer saw % rulebooks', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.authority_rules; if n <> 0 then raise exception 'T12 fleet saw % rulebooks', n; end if;
  checks := checks + 2;

  -- Inside authority: straight on cover, details saved on the vehicle
  r := public.request_vehicle_cover(F1, P1, 'AR03AAA', now(), 'Ford Transit', 'van_3_5t', null, 'courier', 'gb', 25000, yr - 2);
  if r->>'status' <> 'added' then raise exception 'T13 standard courier van should be added, got %', r; end if;
  select count(*) into n from public.vehicles where registration = 'AR03AAA' and vehicle_use = 'courier' and declared_value = 25000 and territory = 'gb';
  if n <> 1 then raise exception 'T14 vehicle details not saved'; end if;
  -- Outside: value too high and used in the EU → referred with both reasons, not on cover
  r := public.request_vehicle_cover(F1, P1, 'AR04AAA', now(), 'Mercedes Sprinter', 'van_3_5t', null, 'courier', 'uk_eu', 55000, yr - 1);
  if r->>'status' <> 'referred' then raise exception 'T15 high value EU van should be referred, got %', r; end if;
  rid := (r->>'id')::uuid;
  select string_agg(b->>'code', ',' order by b->>'code') into t from jsonb_array_elements(r->'breaches') b;
  if t <> 'territory,vehicle_value' then raise exception 'T16 expected territory and value breaches, got %', t; end if;
  select count(*) into n from public.coverage_periods cp join public.vehicles v on v.id = cp.vehicle_id where v.registration = 'AR04AAA';
  if n <> 0 then raise exception 'T17 referred vehicle has cover'; end if;
  -- Missing details a limit needs → referred
  r := public.request_vehicle_cover(F1, P1, 'AR05AAA', now(), 'Ford Transit', 'van_3_5t');
  select string_agg(b->>'code', ',' order by b->>'code') into t from jsonb_array_elements(r->'breaches') b;
  if r->>'status' <> 'referred' or t <> 'territory_missing,use_missing,value_missing,year_missing' then raise exception 'T18 missing details should refer, got % %', r->>'status', t; end if;
  rid2 := (r->>'id')::uuid;
  -- Too old, wrong type and wrong use
  r := public.request_vehicle_cover(F1, P1, 'AR06AAA', now(), 'DAF CF', 'hgv', null, 'haulage', 'gb', 30000, yr - 15);
  select string_agg(b->>'code', ',' order by b->>'code') into t from jsonb_array_elements(r->'breaches') b;
  if t <> 'vehicle_age,vehicle_type,vehicle_use' then raise exception 'T19 expected age, type and use breaches, got %', t; end if;
  rid3 := (r->>'id')::uuid;
  -- Direct add cannot bypass the rulebook
  begin perform public.add_vehicle_cover(F1, P1, 'AR07AAA', now(), 'x'); raise exception 'T20 direct add bypassed rulebook'; exception when sqlstate '42501' then null; end;
  -- Fleet size: 3 on cover now (AR01, AR02, AR03); a 4th is fine, a 5th is over the limit
  r := public.request_vehicle_cover(F1, P3, 'AR08AAA', now(), 'Ford Transit', 'van_3_5t', null, 'own_goods', 'gb', 20000, yr);
  if r->>'status' <> 'added' then raise exception 'T21 fourth vehicle should be added, got %', r; end if;
  r := public.request_vehicle_cover(F1, P3, 'AR09AAA', now(), 'Ford Transit', 'van_3_5t', null, 'own_goods', 'gb', 20000, yr);
  select string_agg(b->>'code', ',' order by b->>'code') into t from jsonb_array_elements(r->'breaches') b;
  if t <> 'fleet_size' then raise exception 'T22 expected fleet size breach, got %', t; end if;
  -- The fleet cannot decide
  begin perform public.decide_cover_referral(rid, 'approve'); raise exception 'T23 fleet decided'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 11;

  -- A policy's own rulebook replaces the insurer-wide one for that policy
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_authority_rules(I1, P3, current_date, true, null, null, null, null, null, 10, null, 50000);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.request_vehicle_cover(F1, P3, 'AR10AAA', now(), 'DAF CF', 'hgv');
  if r->>'status' <> 'added' then raise exception 'T24 policy rulebook should allow, got %', r; end if;
  -- 6 on cover now, 7 x £10 x 365 = £25,550: inside £50,000. Lower the limit to test the premium check.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_authority_rules(I1, P3, current_date + 1, true, null, null, null, null, null, null, null, 20000);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.request_vehicle_cover(F1, P3, 'AR11AAA', now() + interval '2 days', 'DAF CF', 'hgv');
  select string_agg(b->>'code', ',' order by b->>'code') into t from jsonb_array_elements(r->'breaches') b;
  if t <> 'fleet_premium' then raise exception 'T25 expected fleet premium breach, got % %', t, r; end if;
  reset role; checks := checks + 2;

  -- Override: authorising outside the rulebook needs a reason, and is recorded
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.decide_cover_referral(rid, 'approve'); raise exception 'T26 override without reason'; exception when sqlstate '22023' then null; end;
  perform public.decide_cover_referral(rid, 'approve', 'Welcome aboard', null, 22.5, 'Known customer, tracker fitted, EU trips agreed by underwriter');
  select count(*) into n from public.authority_decisions where referral_id = rid and is_override and decided_by = IA and reason like 'Known customer%' and jsonb_array_length(breaches) = 2;
  if n <> 1 then raise exception 'T27 override not recorded'; end if;
  select count(*) into n from public.vehicles where registration = 'AR04AAA' and declared_value = 55000 and territory = 'uk_eu';
  if n <> 1 then raise exception 'T28 authorised vehicle details not saved'; end if;
  begin update public.authority_decisions set reason = 'x'; raise exception 'T29 decisions editable'; exception when sqlstate '42501' then null; end;
  -- A query is a decision too, but not an override
  perform public.decide_cover_referral(rid3, 'query', 'What will the HGV carry?');
  select count(*) into n from public.authority_decisions where referral_id = rid3 and decision = 'query' and not is_override;
  if n <> 1 then raise exception 'T30 query not recorded'; end if;
  reset role; checks := checks + 5;

  -- Named authority holders: once any are named, only they may authorise, up to their limit
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.grant_authority(I1, FA, 'approve_referral'); raise exception 'T31 fleet user given authority'; exception when sqlstate '22023' then null; end;
  gid := public.grant_authority(I1, IA2, 'approve_referral', 30000, 'Senior underwriter');
  select count(*) into n from public.authority_people(I1) where user_id = IA2 and action = 'approve_referral' and max_vehicle_value = 30000;
  if n <> 1 then raise exception 'T32 grant not listed'; end if;
  begin perform public.decide_cover_referral(rid2, 'approve', null, null, null, 'Fine'); raise exception 'T33 unnamed person authorised'; exception when sqlstate '42501' then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', IA2, 'role', 'authenticated')::text, true); set local role authenticated;
  -- AR05 has no declared value, so a value-limited holder cannot authorise it
  begin perform public.decide_cover_referral(rid2, 'approve', null, null, null, 'Fine'); raise exception 'T34 authorised above limit'; exception when sqlstate '42501' then null; end;
  perform public.decide_cover_referral(rid2, 'decline', 'Please send the vehicle details');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.revoke_authority(gid);
  begin perform public.revoke_authority(gid); raise exception 'T35 revoked twice'; exception when sqlstate '22023' then null; end;
  select count(*) into n from public.authority_grants where id = gid and revoked_by = IA; if n <> 1 then raise exception 'T36 revoke not kept'; end if;
  reset role; checks := checks + 6;

  -- Accounts role can read the rulebook and decisions; the other insurer cannot see decisions
  perform set_config('request.jwt.claims', json_build_object('sub', IACC, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.authority_decisions; if n <> 3 then raise exception 'T37 accounts saw % decisions', n; end if;
  begin perform public.grant_authority(I1, IACC, 'quote'); raise exception 'T38 accounts granted authority'; exception when sqlstate '42501' then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', IB, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.authority_decisions; if n <> 0 then raise exception 'T39 other insurer saw decisions'; end if;
  begin perform * from public.authority_people(I1); raise exception 'T40 other insurer listed people'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 4;

  -- Other insurer's fleet is unaffected
  perform set_config('request.jwt.claims', json_build_object('sub', FB, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.request_vehicle_cover(F2, P2, 'AR12AAA', now(), 'DAF CF', 'hgv');
  if r->>'status' <> 'added' then raise exception 'T41 other insurer fleet should add, got %', r; end if;
  reset role; checks := checks + 1;

  -- Driver criteria: a 19-year-old and a driver with 9 points are flagged
  insert into auth.users (id, instance_id, aud, role, email) values
    ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-d1@x.test'),
    ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-d2@x.test'),
    ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ar-d3@x.test');
  insert into public.driver_profiles (user_id, fleet_id, full_name, date_of_birth) values
    ('00000000-0000-4000-8000-0000000000d1', F1, 'Young Driver', current_date - interval '19 years'),
    ('00000000-0000-4000-8000-0000000000d2', F1, 'Points Driver', current_date - interval '40 years'),
    ('00000000-0000-4000-8000-0000000000d3', F1, 'Fine Driver', current_date - interval '40 years');
  insert into public.licence_checks (user_id, fleet_id, checked_by, status, points) values
    ('00000000-0000-4000-8000-0000000000d2', F1, IA, 'valid', 9), ('00000000-0000-4000-8000-0000000000d3', F1, IA, 'valid', 3);
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  select string_agg(full_name, ',' order by full_name) into t from public.authority_driver_exceptions(I1);
  if t <> 'Points Driver,Young Driver' then raise exception 'T42 driver exceptions wrong: %', t; end if;
  reset role; checks := checks + 1;

  -- Audit trail
  select count(*) into n from public.audit_logs where action in ('authority.rules_set', 'authority.override', 'authority.granted', 'authority.revoked') and organisation_id = I1;
  if n <> 6 then raise exception 'T43 expected 6 authority audit rows, found %', n; end if;
  checks := checks + 1;

  raise exception 'AUTHORITY RULEBOOK TESTS PASSED (% checks)', checks;
end $$;
