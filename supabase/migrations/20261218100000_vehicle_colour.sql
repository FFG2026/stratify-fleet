-- Vehicle colour, filled in by the DVLA lookup on Add vehicle (or typed by hand).
-- Kept on the vehicle, and on a referral while it waits so it carries over when the insurer authorises it.
-- Adds two columns, one function and one trigger. Deletes nothing and does not change any existing function. Safe to run more than once.

begin;

alter table public.vehicles        add column if not exists colour text;
alter table public.cover_referrals add column if not exists colour text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'vehicles_colour_length') then
    alter table public.vehicles add constraint vehicles_colour_length check (colour is null or char_length(colour) between 1 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cover_referrals_colour_length') then
    alter table public.cover_referrals add constraint cover_referrals_colour_length check (colour is null or char_length(colour) between 1 and 40);
  end if;
end $$;

-- Called straight after request_vehicle_cover. Saves the colour on the vehicle if it went on cover, or on the open referral if it was referred.
-- Needs the same permission as adding the vehicle. An empty colour changes nothing.
create or replace function public.save_vehicle_colour(p_fleet_id uuid, p_registration text, p_colour text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reg text := private.normalise_registration(p_registration);
  v_colour text := nullif(btrim(coalesce(p_colour, '')), '');
begin
  if not private.has_permission(p_fleet_id, 'coverage.add') then raise exception 'permission denied' using errcode = '42501'; end if;
  if v_colour is null then return; end if;
  if char_length(v_colour) > 40 then raise exception 'keep the colour under 40 characters' using errcode = '22023'; end if;
  update public.vehicles set colour = v_colour where fleet_id = p_fleet_id and registration = v_reg;
  update public.cover_referrals set colour = v_colour
   where fleet_id = p_fleet_id and registration = v_reg and status in ('awaiting_authorisation', 'queried');
end $$;

-- When the insurer authorises a referral, copy its colour onto the vehicle record.
create or replace function private.referral_colour_to_vehicle()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and new.colour is not null then
    update public.vehicles set colour = new.colour where fleet_id = new.fleet_id and registration = new.registration;
  end if;
  return new;
end $$;

drop trigger if exists referral_colour_to_vehicle on public.cover_referrals;
create trigger referral_colour_to_vehicle after update of status on public.cover_referrals
  for each row execute function private.referral_colour_to_vehicle();

revoke all on function private.referral_colour_to_vehicle() from public, anon, authenticated;
revoke all on function public.save_vehicle_colour(uuid, text, text) from public, anon;
grant execute on function public.save_vehicle_colour(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
