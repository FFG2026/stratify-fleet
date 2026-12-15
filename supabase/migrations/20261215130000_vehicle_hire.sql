-- Vehicle hire for fleets that hire vehicles out to their own customers.
-- Hire customers, hires (bookings), check-out and check-in condition reports with photos,
-- damage found on return with recharges, and links from a hire to the cover in force and to claims.
-- Uses the existing CRM permissions (crm.read / crm.manage), audit trigger and private
-- fleet-documents bucket. Safe to re-run.

-- ---------------------------------------------------------------- tables
create table if not exists public.hire_customers (
 id uuid primary key default gen_random_uuid(), fleet_id uuid not null references public.organisations(id),
 kind text not null default 'person' check(kind in ('person','company')),
 name text not null check(length(btrim(name)) between 1 and 160),
 company text not null default '' check(length(company)<=160),
 email text not null default '' check(length(email)<=254), phone text not null default '' check(length(phone)<=40),
 address text not null default '' check(length(address)<=500),
 licence_number text not null default '' check(length(licence_number)<=40),
 licence_expires_on date,
 notes text not null default '' check(length(notes)<=4000),
 blocked boolean not null default false, active boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id), unique(id,fleet_id)
);

create table if not exists public.hires (
 id uuid primary key default gen_random_uuid(), fleet_id uuid not null references public.organisations(id),
 vehicle_id uuid not null, customer_id uuid not null,
 reference text not null default '' check(length(reference)<=40),
 status text not null default 'booked' check(status in ('booked','on_hire','returned','closed','cancelled')),
 starts_at timestamptz not null, ends_at timestamptz not null,
 named_drivers text not null default '' check(length(named_drivers)<=1000),
 daily_rate numeric(12,2) check(daily_rate between 0 and 1000000),
 deposit numeric(12,2) check(deposit between 0 and 1000000),
 deposit_status text not null default 'not_taken' check(deposit_status in ('not_taken','held','returned','part_retained','retained')),
 deposit_retained numeric(12,2) check(deposit_retained between 0 and 1000000),
 notes text not null default '' check(length(notes)<=4000),
 checked_out_at timestamptz, returned_at timestamptz,
 coverage_period_id uuid references public.coverage_periods(id), policy_id uuid references public.policies(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id),
 unique(id,fleet_id), unique(id,fleet_id,vehicle_id),
 foreign key(vehicle_id,fleet_id) references public.vehicles(id,fleet_id),
 foreign key(customer_id,fleet_id) references public.hire_customers(id,fleet_id),
 constraint hire_dates check(ends_at>starts_at),
 constraint hire_no_double_booking exclude using gist (vehicle_id with =, tstzrange(starts_at,ends_at,'[)') with &&)
  where (status in ('booked','on_hire'))
);

create table if not exists public.hire_inspections (
 id uuid primary key default gen_random_uuid(), fleet_id uuid not null references public.organisations(id),
 hire_id uuid not null, vehicle_id uuid not null,
 kind text not null check(kind in ('check_out','check_in')),
 mileage integer not null check(mileage between 0 and 5000000),
 fuel_eighths smallint not null check(fuel_eighths between 0 and 8),
 checklist jsonb not null default '{}'::jsonb check(jsonb_typeof(checklist)='object'),
 existing_damage text not null default '' check(length(existing_damage)<=4000),
 notes text not null default '' check(length(notes)<=4000),
 signed_by text not null check(length(btrim(signed_by)) between 1 and 160),
 inspected_at timestamptz not null default now(),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id),
 unique(hire_id,kind), unique(id,fleet_id,hire_id),
 foreign key(hire_id,fleet_id,vehicle_id) references public.hires(id,fleet_id,vehicle_id)
);

create table if not exists public.hire_photos (
 id uuid primary key default gen_random_uuid(), fleet_id uuid not null references public.organisations(id),
 hire_id uuid not null, inspection_id uuid not null, vehicle_id uuid not null,
 position text not null check(position in ('front','rear','driver_side','passenger_side','interior','dashboard','damage','signature','other')),
 storage_path text not null unique check(storage_path like fleet_id::text||'/hire/%'),
 content_type text not null check(content_type in ('image/jpeg','image/png','image/webp')),
 size_bytes integer not null check(size_bytes between 1 and 4194304),
 note text not null default '' check(length(note)<=300),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id),
 foreign key(inspection_id,fleet_id,hire_id) references public.hire_inspections(id,fleet_id,hire_id),
 foreign key(vehicle_id,fleet_id) references public.vehicles(id,fleet_id)
);

create table if not exists public.hire_damage (
 id uuid primary key default gen_random_uuid(), fleet_id uuid not null references public.organisations(id),
 hire_id uuid not null, vehicle_id uuid not null,
 area text not null check(length(btrim(area)) between 1 and 80),
 description text not null check(length(btrim(description)) between 1 and 2000),
 severity text not null default 'minor' check(severity in ('minor','moderate','major')),
 repair_cost numeric(12,2) check(repair_cost between 0 and 10000000),
 recharge_amount numeric(12,2) check(recharge_amount between 0 and 10000000),
 recharge_status text not null default 'to_invoice' check(recharge_status in ('not_recharged','to_invoice','invoiced','paid','disputed','written_off')),
 claim_id uuid references public.claims(id),
 notes text not null default '' check(length(notes)<=2000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id),
 foreign key(hire_id,fleet_id,vehicle_id) references public.hires(id,fleet_id,vehicle_id)
);

create table if not exists public.hire_claims (
 id uuid primary key default gen_random_uuid(), fleet_id uuid not null references public.organisations(id),
 hire_id uuid not null, claim_id uuid not null unique references public.claims(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id),
 foreign key(hire_id,fleet_id) references public.hires(id,fleet_id)
);

create index if not exists hire_customers_fleet on public.hire_customers(fleet_id,name);
create index if not exists hires_fleet_status on public.hires(fleet_id,status,starts_at);
create index if not exists hires_vehicle on public.hires(vehicle_id,starts_at desc);
create index if not exists hires_customer on public.hires(customer_id);
create index if not exists hire_inspections_hire on public.hire_inspections(hire_id);
create index if not exists hire_photos_hire on public.hire_photos(hire_id,inspection_id);
create index if not exists hire_damage_hire on public.hire_damage(hire_id);
create index if not exists hire_damage_fleet_status on public.hire_damage(fleet_id,recharge_status);
create index if not exists hire_damage_claim on public.hire_damage(claim_id) where claim_id is not null;
create index if not exists hire_claims_hire on public.hire_claims(hire_id);

-- ---------------------------------------------------------------- cover helper
-- The live cover period for a vehicle at a moment. Definer so a fleet user's view of cover
-- cannot hide a period; it returns nothing for vehicles the caller cannot manage.
create or replace function private.hire_cover_at(p_vehicle uuid,p_at timestamptz)
returns table(coverage_period_id uuid,policy_id uuid)
language sql stable security definer set search_path='' as $$
 select cp.id,cp.policy_id from public.coverage_periods cp
 where cp.vehicle_id=p_vehicle and cp.voided_at is null and cp.cover_start<=p_at and (cp.cover_end is null or cp.cover_end>p_at)
  and private.has_permission(cp.fleet_id,'crm.manage')
 limit 1
$$;
revoke all on function private.hire_cover_at(uuid,timestamptz) from public,anon;
grant execute on function private.hire_cover_at(uuid,timestamptz) to authenticated;

-- ---------------------------------------------------------------- guards
create or replace function private.hire_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.status<>'booked' then raise exception 'New hires start as booked. Check the vehicle out to start the hire.' using errcode='22023';end if;
  new.checked_out_at:=null;new.returned_at:=null;new.coverage_period_id:=null;new.policy_id:=null;
  if exists(select 1 from public.hire_customers c where c.id=new.customer_id and (c.blocked or not c.active)) then
   raise exception 'This hire customer is blocked or archived.' using errcode='22023';end if;
  if new.reference='' then new.reference:='HIRE-'||to_char(now() at time zone 'Europe/London','YYMMDD')||'-'||upper(substr(replace(new.id::text,'-',''),1,5));end if;
  return new;
 end if;
 if new.vehicle_id<>old.vehicle_id or new.reference<>old.reference then
  raise exception 'A hire cannot move to another vehicle. Cancel it and book again.' using errcode='22023';end if;
 if old.status in ('closed','cancelled') and new is distinct from old then
  raise exception 'This hire is closed.' using errcode='22023';end if;
 if old.status<>'booked' and (new.starts_at<>old.starts_at or new.customer_id<>old.customer_id) then
  raise exception 'The customer and start cannot change once the vehicle has gone out.' using errcode='22023';end if;
 if new.status<>old.status and not (
  (old.status='booked' and new.status in ('on_hire','cancelled')) or
  (old.status='on_hire' and new.status='returned') or
  (old.status='returned' and new.status='closed')
 ) then raise exception 'Move the hire through check-out, return and close in order.' using errcode='22023';end if;
 if new.status='on_hire' and old.status='booked' then
  if not exists(select 1 from public.hire_inspections i where i.hire_id=new.id and i.kind='check_out') then
   raise exception 'Complete the check-out report first.' using errcode='22023';end if;
  if new.coverage_period_id is null then raise exception 'This vehicle is not on cover. Put it on cover before it goes out on hire.' using errcode='22023';end if;
 end if;
 if new.status='returned' and old.status='on_hire' and not exists(select 1 from public.hire_inspections i where i.hire_id=new.id and i.kind='check_in') then
  raise exception 'Complete the check-in report first.' using errcode='22023';end if;
 if old.status<>'booked' and (new.coverage_period_id is distinct from old.coverage_period_id or new.policy_id is distinct from old.policy_id or new.checked_out_at is distinct from old.checked_out_at) then
  raise exception 'Check-out details cannot be changed.' using errcode='42501';end if;
 if old.status in ('returned','closed') and new.returned_at is distinct from old.returned_at then
  raise exception 'Return details cannot be changed.' using errcode='42501';end if;
 if new.status='closed' then
  if new.deposit_status='held' then raise exception 'Return or retain the deposit before closing the hire.' using errcode='22023';end if;
  if exists(select 1 from public.hire_damage d where d.hire_id=new.id and d.recharge_status in ('to_invoice','invoiced','disputed')) then
   raise exception 'Settle or write off damage recharges before closing the hire.' using errcode='22023';end if;
 end if;
 if new.deposit_status in ('part_retained','retained') and new.deposit_retained is null then
  raise exception 'Enter how much of the deposit was kept.' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.hire_guard() from public,anon,authenticated;

create or replace function private.hire_child_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare h public.hires;
begin
 select * into h from public.hires where id=new.hire_id;
 if not found then raise exception 'Hire not found.' using errcode='22023';end if;
 if tg_table_name='hire_inspections' then
  if tg_op='UPDATE' then raise exception 'Condition reports are fixed once signed.' using errcode='42501';end if;
  if new.kind='check_out' and h.status<>'booked' then raise exception 'This hire has already gone out.' using errcode='22023';end if;
  if new.kind='check_in' then
   if h.status<>'on_hire' then raise exception 'Only a vehicle on hire can be checked in.' using errcode='22023';end if;
   if exists(select 1 from public.hire_inspections i where i.hire_id=new.hire_id and i.kind='check_out' and i.mileage>new.mileage) then
    raise exception 'Return mileage is below the check-out mileage.' using errcode='22023';end if;
  end if;
  new.inspected_at:=now();
 elsif tg_table_name='hire_photos' then
  if tg_op='UPDATE' then raise exception 'Photos are fixed once added.' using errcode='42501';end if;
 elsif tg_table_name='hire_damage' then
  if tg_op='INSERT' and h.status not in ('on_hire','returned') then raise exception 'Record damage at or after check-in.' using errcode='22023';end if;
  if tg_op='UPDATE' and (new.hire_id<>old.hire_id or new.vehicle_id<>old.vehicle_id) then raise exception 'Damage cannot move to another hire.' using errcode='22023';end if;
  if h.status in ('closed','cancelled') and tg_op='UPDATE' and new is distinct from old then raise exception 'This hire is closed.' using errcode='22023';end if;
  if new.claim_id is not null and not exists(select 1 from public.claims c where c.id=new.claim_id and c.fleet_id=new.fleet_id and c.vehicle_id=new.vehicle_id) then
   raise exception 'Link a claim for this vehicle.' using errcode='22023';end if;
 elsif tg_table_name='hire_claims' then
  if tg_op='UPDATE' then raise exception 'Remove and re-add the claim link instead.' using errcode='42501';end if;
  if not exists(select 1 from public.claims c where c.id=new.claim_id and c.fleet_id=h.fleet_id and c.vehicle_id=h.vehicle_id
    and c.incident_at>=coalesce(h.checked_out_at,h.starts_at) and c.incident_at<=coalesce(h.returned_at,greatest(h.ends_at,now()))) then
   raise exception 'The claim must be for this vehicle and happen during the hire.' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function private.hire_child_guard() from public,anon,authenticated;

-- ---------------------------------------------------------------- RLS, grants, audit
do $$ declare t text; begin
 foreach t in array array['hire_customers','hires','hire_inspections','hire_photos','hire_damage','hire_claims'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('drop policy if exists crm_read on public.%I',t);
  execute format('drop policy if exists crm_insert on public.%I',t);
  execute format('drop policy if exists crm_update on public.%I',t);
  execute format('create policy crm_read on public.%I for select to authenticated using (fleet_id in (select private.accessible_orgs(''crm.read'')))',t);
  execute format('create policy crm_insert on public.%I for insert to authenticated with check (fleet_id in (select private.accessible_orgs(''crm.manage'')))',t);
  execute format('create policy crm_update on public.%I for update to authenticated using (fleet_id in (select private.accessible_orgs(''crm.manage''))) with check (fleet_id in (select private.accessible_orgs(''crm.manage'')))',t);
  execute format('revoke all on public.%I from anon,authenticated',t);
  execute format('grant select,insert,update on public.%I to authenticated',t);
  execute format('drop trigger if exists crm_audit on public.%I',t);
  execute format('create trigger crm_audit before insert or update on public.%I for each row execute function private.crm_audit()',t);
 end loop;
 foreach t in array array['hire_inspections','hire_photos','hire_damage','hire_claims'] loop
  execute format('drop trigger if exists a_hire_child_guard on public.%I',t);
  execute format('create trigger a_hire_child_guard before insert or update on public.%I for each row execute function private.hire_child_guard()',t);
 end loop;
end $$;
-- Photos and inspections are append-only; claim links can be removed.
revoke update on public.hire_photos, public.hire_inspections, public.hire_claims from authenticated;
drop policy if exists hire_claims_delete on public.hire_claims;
create policy hire_claims_delete on public.hire_claims for delete to authenticated using (fleet_id in (select private.accessible_orgs('crm.manage')));
grant delete on public.hire_claims to authenticated;
drop trigger if exists a_hire_guard on public.hires;
create trigger a_hire_guard before insert or update on public.hires for each row execute function private.hire_guard();

-- Uploaders may clean up a file only while no CRM document or hire photo points at it.
drop policy if exists crm_files_cleanup on storage.objects;
create policy crm_files_cleanup on storage.objects for delete to authenticated using(bucket_id='fleet-documents' and owner_id=(select auth.uid())::text
 and private.crm_storage_permission(name,'crm.manage')
 and not exists(select 1 from public.crm_documents d where d.storage_path=name)
 and not exists(select 1 from public.hire_photos p where p.storage_path=name));

-- ---------------------------------------------------------------- check-out / check-in
-- p_report: {mileage, fuel_eighths, checklist{}, existing_damage, notes, signed_by}
-- p_photos: [{position, storage_path, content_type, size_bytes, note}]
create or replace function public.hire_check_out(p_hire uuid,p_expected_updated_at timestamptz,p_report jsonb,p_photos jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare h public.hires; v_inspection uuid; v_cover record; p jsonb;
begin
 select * into h from public.hires where id=p_hire for update;
 if not found or not private.has_permission(h.fleet_id,'crm.manage') then raise exception 'Hire not found or not editable.' using errcode='42501';end if;
 if h.updated_at is distinct from p_expected_updated_at then raise exception 'This hire changed. Refresh the page before saving.' using errcode='40001';end if;
 if h.status<>'booked' then raise exception 'Only a booked hire can be checked out.' using errcode='22023';end if;
 select * into v_cover from private.hire_cover_at(h.vehicle_id,now());
 if v_cover.coverage_period_id is null then raise exception 'This vehicle is not on cover. Put it on cover before it goes out on hire.' using errcode='22023';end if;
 if not exists(select 1 from jsonb_array_elements(coalesce(p_photos,'[]'::jsonb)) e where e->>'position'<>'signature') then
  raise exception 'Add at least one photo of the vehicle.' using errcode='22023';end if;
 insert into public.hire_inspections(fleet_id,hire_id,vehicle_id,kind,mileage,fuel_eighths,checklist,existing_damage,notes,signed_by)
 values(h.fleet_id,h.id,h.vehicle_id,'check_out',(p_report->>'mileage')::integer,(p_report->>'fuel_eighths')::smallint,
  coalesce(p_report->'checklist','{}'::jsonb),coalesce(p_report->>'existing_damage',''),coalesce(p_report->>'notes',''),p_report->>'signed_by')
 returning id into v_inspection;
 for p in select * from jsonb_array_elements(coalesce(p_photos,'[]'::jsonb)) loop
  insert into public.hire_photos(fleet_id,hire_id,inspection_id,vehicle_id,position,storage_path,content_type,size_bytes,note)
  values(h.fleet_id,h.id,v_inspection,h.vehicle_id,p->>'position',p->>'storage_path',p->>'content_type',(p->>'size_bytes')::integer,coalesce(p->>'note',''));
 end loop;
 update public.hires set status='on_hire',checked_out_at=now(),coverage_period_id=v_cover.coverage_period_id,policy_id=v_cover.policy_id where id=h.id;
 return v_inspection;
end $$;
revoke all on function public.hire_check_out(uuid,timestamptz,jsonb,jsonb) from public,anon;
grant execute on function public.hire_check_out(uuid,timestamptz,jsonb,jsonb) to authenticated;

-- p_damage: [{area, description, severity, repair_cost, recharge_amount}]
create or replace function public.hire_check_in(p_hire uuid,p_expected_updated_at timestamptz,p_report jsonb,p_photos jsonb,p_damage jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare h public.hires; v_inspection uuid; p jsonb; v_mileage integer:=(p_report->>'mileage')::integer;
begin
 select * into h from public.hires where id=p_hire for update;
 if not found or not private.has_permission(h.fleet_id,'crm.manage') then raise exception 'Hire not found or not editable.' using errcode='42501';end if;
 if h.updated_at is distinct from p_expected_updated_at then raise exception 'This hire changed. Refresh the page before saving.' using errcode='40001';end if;
 if h.status<>'on_hire' then raise exception 'Only a vehicle on hire can be checked in.' using errcode='22023';end if;
 if not exists(select 1 from jsonb_array_elements(coalesce(p_photos,'[]'::jsonb)) e where e->>'position'<>'signature') then
  raise exception 'Add at least one photo of the vehicle.' using errcode='22023';end if;
 insert into public.hire_inspections(fleet_id,hire_id,vehicle_id,kind,mileage,fuel_eighths,checklist,existing_damage,notes,signed_by)
 values(h.fleet_id,h.id,h.vehicle_id,'check_in',v_mileage,(p_report->>'fuel_eighths')::smallint,
  coalesce(p_report->'checklist','{}'::jsonb),'',coalesce(p_report->>'notes',''),p_report->>'signed_by')
 returning id into v_inspection;
 for p in select * from jsonb_array_elements(coalesce(p_photos,'[]'::jsonb)) loop
  insert into public.hire_photos(fleet_id,hire_id,inspection_id,vehicle_id,position,storage_path,content_type,size_bytes,note)
  values(h.fleet_id,h.id,v_inspection,h.vehicle_id,p->>'position',p->>'storage_path',p->>'content_type',(p->>'size_bytes')::integer,coalesce(p->>'note',''));
 end loop;
 for p in select * from jsonb_array_elements(coalesce(p_damage,'[]'::jsonb)) loop
  insert into public.hire_damage(fleet_id,hire_id,vehicle_id,area,description,severity,repair_cost,recharge_amount,recharge_status)
  values(h.fleet_id,h.id,h.vehicle_id,p->>'area',p->>'description',coalesce(p->>'severity','minor'),
   nullif(p->>'repair_cost','')::numeric,nullif(p->>'recharge_amount','')::numeric,
   case when coalesce(nullif(p->>'recharge_amount','')::numeric,0)>0 then 'to_invoice' else 'not_recharged' end);
 end loop;
 update public.hires set status='returned',returned_at=now() where id=h.id;
 -- Keep the CRM mileage current, never moving it backwards.
 insert into public.crm_vehicle_profiles(fleet_id,vehicle_id,mileage,mileage_recorded_on)
 values(h.fleet_id,h.vehicle_id,v_mileage,(now() at time zone 'Europe/London')::date)
 on conflict(vehicle_id) do update set mileage=excluded.mileage,mileage_recorded_on=excluded.mileage_recorded_on
  where crm_vehicle_profiles.mileage is null or crm_vehicle_profiles.mileage<=excluded.mileage;
 return v_inspection;
end $$;
revoke all on function public.hire_check_in(uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.hire_check_in(uuid,timestamptz,jsonb,jsonb,jsonb) to authenticated;

-- ---------------------------------------------------------------- availability shows "on hire"
create or replace view public.crm_vehicle_availability with (security_invoker=true) as
select v.id,v.fleet_id,case
 when p.operational_status in ('off_road','disposed') then p.operational_status
 when exists(select 1 from public.hires h where h.vehicle_id=v.id and h.fleet_id=v.fleet_id and h.status='on_hire') then 'on_hire'
 when exists(select 1 from public.crm_tasks t where t.vehicle_id=v.id and t.fleet_id=v.fleet_id and t.category<>'task' and t.status not in ('completed','cancelled')
  and (t.booking_stage is null or t.taken_off_road or t.booking_stage in ('checked_in','work_underway','ready_to_collect'))) then 'maintenance'
 else p.operational_status end as operational_status
from public.vehicles v left join public.crm_vehicle_profiles p on p.vehicle_id=v.id and p.fleet_id=v.fleet_id
where v.fleet_id in (select private.accessible_orgs('crm.read'));
revoke all on public.crm_vehicle_availability from public,anon,authenticated;
grant select on public.crm_vehicle_availability to authenticated;
