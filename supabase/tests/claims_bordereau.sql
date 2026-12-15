-- Claims bordereau, cause/liability and recoveries. Self-contained: it creates its own fictional insurers, fleets, users and claims.
-- Run inside a transaction that is rolled back. A passing run ends with: ERROR: CLAIMS BORDEREAU TESTS PASSED (n checks).
do $$
declare
  I1 uuid := gen_random_uuid(); I2 uuid := gen_random_uuid(); F1 uuid := gen_random_uuid(); F2 uuid := gen_random_uuid();
  IA uuid := gen_random_uuid(); IC uuid := gen_random_uuid(); IACC uuid := gen_random_uuid(); FA uuid := gen_random_uuid(); IB uuid := gen_random_uuid();
  P1 uuid; P2 uuid; ca uuid; cb uuid; cc uuid; cd uuid; ce uuid; cf uuid; r record; n int; checks int := 0;
begin
  insert into public.organisations (id, kind, name) values (I1, 'insurer', 'CB Test Insurer One'), (I2, 'insurer', 'CB Test Insurer Two');
  insert into public.organisations (id, kind, name, insurer_id) values (F1, 'fleet', 'CB Test Fleet One', I1), (F2, 'fleet', 'CB Test Fleet Two', I2);
  insert into auth.users (id, instance_id, aud, role, email) values
    (IA, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cb-ia@x.test'),
    (IC, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cb-ic@x.test'),
    (IACC, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cb-iacc@x.test'),
    (FA, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cb-fa@x.test'),
    (IB, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cb-ib@x.test');
  insert into public.memberships (user_id, organisation_id, role) values
    (IA, I1, 'insurer_admin'), (IC, I1, 'insurer_claims'), (IACC, I1, 'insurer_accounts'), (FA, F1, 'fleet_admin'), (IB, I2, 'insurer_admin');
  insert into public.policies (insurer_id, fleet_id, policy_number, valid_from) values (I1, F1, 'CB-POL-1', date '2026-01-01') returning id into P1;
  insert into public.policies (insurer_id, fleet_id, policy_number, valid_from) values (I2, F2, 'CB-POL-2', date '2026-01-01') returning id into P2;

  -- A: open, figures move in September and October
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, registration, origin, reported_by, status, incident_at, location, description, anyone_injured, third_party_involved, created_at, submitted_at)
    values ('CB-A', F1, I1, P1, 'AB12CDE', 'fleet', FA, 'under_review', timestamptz '2026-09-01 08:00 Europe/London', 'Kent', 'Rear-ended at lights', false, true,
            timestamptz '2026-09-01 09:00 Europe/London', timestamptz '2026-09-05 10:00 Europe/London') returning id into ca;
  insert into public.claim_costs (claim_id, fleet_id, insurer_id, paid, reserve, recoveries, salvage, excess, recorded_at) values
    (ca, F1, I1, 0, 1000, 0, 0, 0, timestamptz '2026-09-10 12:00 Europe/London'),
    (ca, F1, I1, 400, 700, 0, 0, 0, timestamptz '2026-10-12 12:00 Europe/London'),
    (ca, F1, I1, 600, 300, 100, 50, 250, timestamptz '2026-10-20 12:00 Europe/London');
  -- B: settled and closed in September, a recovery arrives in October
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, registration, origin, reported_by, status, incident_at, location, description, anyone_injured, submitted_at, closed_at, outcome)
    values ('CB-B', F1, I1, P1, 'AB12CDE', 'fleet', FA, 'closed', timestamptz '2026-08-28 08:00 Europe/London', 'Kent', 'Hit a bollard reversing', false,
            timestamptz '2026-09-02 10:00 Europe/London', timestamptz '2026-09-20 10:00 Europe/London', 'settled') returning id into cb;
  insert into public.claim_events (claim_id, fleet_id, kind, side, visibility, created_at) values (cb, F1, 'closed', 'insurer', 'shared', timestamptz '2026-09-20 10:00 Europe/London');
  insert into public.claim_costs (claim_id, fleet_id, insurer_id, paid, reserve, recoveries, recorded_at) values
    (cb, F1, I1, 500, 0, 0, timestamptz '2026-09-18 12:00 Europe/London'),
    (cb, F1, I1, 500, 0, 200, timestamptz '2026-10-25 12:00 Europe/London');
  -- C: closed in September, reopened in October (open again today)
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, registration, origin, reported_by, status, incident_at, location, description, anyone_injured, submitted_at)
    values ('CB-C', F1, I1, P1, 'AB12CDE', 'fleet', FA, 'under_review', timestamptz '2026-09-02 08:00 Europe/London', 'Kent', 'Windscreen chip spread', false,
            timestamptz '2026-09-03 10:00 Europe/London') returning id into cc;
  insert into public.claim_events (claim_id, fleet_id, kind, side, visibility, created_at) values
    (cc, F1, 'closed', 'insurer', 'shared', timestamptz '2026-09-15 10:00 Europe/London'),
    (cc, F1, 'reopened', 'insurer', 'shared', timestamptz '2026-10-05 10:00 Europe/London');
  -- D: never sent to the insurer. E: sent in November. F: another insurer's claim.
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, registration, origin, reported_by, status, incident_at, location, description, anyone_injured)
    values ('CB-D', F1, I1, P1, 'AB12CDE', 'fleet', FA, 'reported', timestamptz '2026-09-04 08:00 Europe/London', 'Kent', 'Not yet sent claim', false) returning id into cd;
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, registration, origin, reported_by, status, incident_at, location, description, anyone_injured, submitted_at)
    values ('CB-E', F1, I1, P1, 'AB12CDE', 'fleet', FA, 'submitted', timestamptz '2026-10-30 08:00 Europe/London', 'Kent', 'Sent in November', false, timestamptz '2026-11-02 10:00 Europe/London') returning id into ce;
  insert into public.claims (reference, fleet_id, insurer_id, policy_id, registration, origin, reported_by, status, incident_at, location, description, anyone_injured, submitted_at)
    values ('CB-F', F2, I2, P2, 'XY12ZZZ', 'fleet', FA, 'submitted', timestamptz '2026-09-04 08:00 Europe/London', 'Leeds', 'Other insurer claim', false, timestamptz '2026-09-05 10:00 Europe/London') returning id into cf;

  -- who may run it
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform * from public.insurer_claims_bordereau(I1, date '2026-10-01'); raise exception 'T1 fleet ran claims bordereau'; exception when sqlstate '42501' then null; end;
  begin perform public.set_claim_details(ca, 'rear_end', 'non_fault'); raise exception 'T2 fleet set claim details'; exception when sqlstate '42501' then null; end;
  begin perform public.set_claim_cost(ca, 1, 1); raise exception 'T3 fleet set cost'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 3;
  perform set_config('request.jwt.claims', json_build_object('sub', IACC, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform * from public.insurer_claims_bordereau(I1, date '2026-10-01'); raise exception 'T4 accounts role ran claims bordereau'; exception when sqlstate '42501' then null; end;
  reset role; checks := checks + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', IB, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform * from public.insurer_claims_bordereau(I1, date '2026-10-01'); raise exception 'T5 other insurer ran our bordereau'; exception when sqlstate '42501' then null; end;
  select count(*) into n from public.insurer_claims_bordereau(I2, date '2026-09-01');
  if n <> 1 then raise exception 'T6 other insurer sees % rows of its own, expected 1', n; end if;
  reset role; checks := checks + 2;

  -- September
  perform set_config('request.jwt.claims', json_build_object('sub', IC, 'role', 'authenticated')::text, true); set local role authenticated;
  select string_agg(reference, ',' order by reference) into r from public.insurer_claims_bordereau(I1, date '2026-09-01');
  if r.string_agg <> 'CB-A,CB-B,CB-C' then raise exception 'T7 September claims %', r.string_agg; end if;
  select * into r from public.insurer_claims_bordereau(I1, date '2026-09-01') where reference = 'CB-A';
  if not r.new_this_month or r.paid_to_date <> 0 or r.reserve <> 1000 or r.incurred <> 1000 or r.incurred_movement <> 1000 or r.status_at_month_end <> 'open' then
    raise exception 'T8 Sept A new % paid % reserve % incurred % move % status %', r.new_this_month, r.paid_to_date, r.reserve, r.incurred, r.incurred_movement, r.status_at_month_end; end if;
  select * into r from public.insurer_claims_bordereau(I1, date '2026-09-01') where reference = 'CB-B';
  if r.status_at_month_end <> 'closed' or not r.closed_this_month or r.closed_date <> date '2026-09-20' or r.outcome <> 'settled' or r.paid_this_month <> 500 then
    raise exception 'T9 Sept B % % % % %', r.status_at_month_end, r.closed_this_month, r.closed_date, r.outcome, r.paid_this_month; end if;
  select * into r from public.insurer_claims_bordereau(I1, date '2026-09-01') where reference = 'CB-C';
  if r.status_at_month_end <> 'closed' or r.closed_date <> date '2026-09-15' then raise exception 'T10 Sept C should be closed: % %', r.status_at_month_end, r.closed_date; end if;
  checks := checks + 4;

  -- October
  select string_agg(reference, ',' order by reference) into r from public.insurer_claims_bordereau(I1, date '2026-10-01');
  if r.string_agg <> 'CB-A,CB-B,CB-C' then raise exception 'T11 October claims % (B moved, C reopened, D unsent, E November)', r.string_agg; end if;
  select * into r from public.insurer_claims_bordereau(I1, date '2026-10-01') where reference = 'CB-A';
  if r.new_this_month or r.paid_previous <> 0 or r.paid_this_month <> 600 or r.paid_to_date <> 600 or r.reserve_previous <> 1000 or r.reserve <> 300 then
    raise exception 'T12 Oct A paid % % % reserve % %', r.paid_previous, r.paid_this_month, r.paid_to_date, r.reserve_previous, r.reserve; end if;
  if r.incurred_previous <> 1000 or r.incurred <> 900 or r.incurred_movement <> -100 or r.recoveries_this_month <> 100 or r.salvage_to_date <> 50 or r.excess <> 250 or r.net_incurred <> 750 then
    raise exception 'T13 Oct A incurred % % % rec % sal % exc % net %', r.incurred_previous, r.incurred, r.incurred_movement, r.recoveries_this_month, r.salvage_to_date, r.excess, r.net_incurred; end if;
  select * into r from public.insurer_claims_bordereau(I1, date '2026-10-01') where reference = 'CB-B';
  if r.status_at_month_end <> 'closed' or r.closed_this_month or r.recoveries_this_month <> 200 or r.paid_this_month <> 0 or r.net_incurred <> 300 then
    raise exception 'T14 Oct B % % rec % paid % net %', r.status_at_month_end, r.closed_this_month, r.recoveries_this_month, r.paid_this_month, r.net_incurred; end if;
  select * into r from public.insurer_claims_bordereau(I1, date '2026-10-01') where reference = 'CB-C';
  if r.status_at_month_end <> 'reopened' or r.closed_date is not null then raise exception 'T15 Oct C % %', r.status_at_month_end, r.closed_date; end if;
  -- November: B is closed with no movement, so it drops off; E arrives
  select string_agg(reference, ',' order by reference) into r from public.insurer_claims_bordereau(I1, date '2026-11-01');
  if r.string_agg <> 'CB-A,CB-C,CB-E' then raise exception 'T16 November claims %', r.string_agg; end if;
  checks := checks + 6;

  -- cause and liability
  perform public.set_claim_details(ca, 'rear_end', 'non_fault');
  begin perform public.set_claim_details(ca, 'banana', null); raise exception 'T17 accepted an unknown cause'; exception when sqlstate '22023' then null; end;
  begin perform public.set_claim_details(ca, null, 'mostly'); raise exception 'T18 accepted an unknown liability'; exception when sqlstate '22023' then null; end;
  begin perform public.set_claim_details(cd, 'theft', null); raise exception 'T19 set details on an unsent claim'; exception when sqlstate '42501' then null; end;
  select * into r from public.insurer_claims_bordereau(I1, date '2026-10-01') where reference = 'CB-A';
  if r.cause <> 'rear_end' or r.liability <> 'non_fault' then raise exception 'T20 details on bordereau % %', r.cause, r.liability; end if;
  perform public.set_claim_details(ca, 'collision_vehicle', 'split');
  select count(*) into n from public.claim_details where claim_id = ca and cause = 'collision_vehicle' and liability = 'split';
  if n <> 1 then raise exception 'T21 details not updated in place'; end if;
  checks := checks + 5;

  -- recoveries, salvage and excess carry forward when left out
  perform public.set_claim_cost(ca, 700, 200);
  select * into r from public.claim_costs where claim_id = ca order by recorded_at desc limit 1;
  if r.paid <> 700 or r.reserve <> 200 or r.recoveries <> 100 or r.salvage <> 50 or r.excess <> 250 then raise exception 'T22 carry forward % % % % %', r.paid, r.reserve, r.recoveries, r.salvage, r.excess; end if;
  perform public.set_claim_cost(ca, 700, 200, 'TP insurer paid', 150, 50, 250);
  select * into r from public.claim_costs where claim_id = ca order by recorded_at desc limit 1;
  if r.recoveries <> 150 or r.note <> 'TP insurer paid' then raise exception 'T23 recoveries % note %', r.recoveries, r.note; end if;
  begin perform public.set_claim_cost(ca, 1, 1, null, -5); raise exception 'T24 negative recovery accepted'; exception when sqlstate '22023' then null; end;
  -- the burn rate still counts gross incurred (paid + reserve)
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', IA, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.insurer_burn_rate(I1) where policy_id = P1;
  if r.paid <> 1200 or r.reserve <> 200 then raise exception 'T25 burn rate paid % reserve %', r.paid, r.reserve; end if;
  reset role; checks := checks + 4;

  -- the fleet cannot read cause, liability or costs; the insurer can; every change is audited
  perform set_config('request.jwt.claims', json_build_object('sub', FA, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.claim_details; if n <> 0 then raise exception 'T26 fleet read % detail rows', n; end if;
  select count(*) into n from public.claim_costs; if n <> 0 then raise exception 'T27 fleet read % cost rows', n; end if;
  begin insert into public.claim_details (claim_id, insurer_id, cause) values (ca, I1, 'fire'); raise exception 'T28 direct write allowed'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', IC, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.claim_details where claim_id = ca; if n <> 1 then raise exception 'T29 insurer cannot read details'; end if;
  reset role;
  select count(*) into n from public.audit_logs where entity_id = ca and action in ('claim.details_set', 'claim.cost_set');
  if n <> 4 then raise exception 'T30 expected 4 audit rows, found %', n; end if;
  checks := checks + 5;

  raise exception 'CLAIMS BORDEREAU TESTS PASSED (% checks)', checks;
end $$;
