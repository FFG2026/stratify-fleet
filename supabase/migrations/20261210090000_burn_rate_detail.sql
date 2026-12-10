-- Burn rate drill-down: what makes up one policy's premium and claims figures. Insurer side only, same rules as insurer_burn_rate.

create function public.insurer_burn_months(p_insurer uuid, p_policy uuid)
returns table (month_start date, earned_net numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_this date := date_trunc('month', now() at time zone 'Europe/London')::date;
  pol public.policies; v_from date; m date;
begin
  perform private.require_user();
  if p_insurer is null or not private.has_permission(p_insurer, 'rates.read') or not private.has_permission(p_insurer, 'claim.read') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into pol from public.policies where id = p_policy and insurer_id = p_insurer;
  if not found then raise exception 'permission denied' using errcode = '42501'; end if;
  v_from := greatest(pol.valid_from, (v_this - interval '11 months')::date);
  m := date_trunc('month', v_from)::date;
  while m <= v_this loop
    month_start := m; earned_net := private.month_net(p_insurer, pol.fleet_id, pol.id, m); return next;
    m := (m + interval '1 month')::date;
  end loop;
end $$;

create function public.insurer_burn_claims(p_insurer uuid, p_policy uuid)
returns table (claim_id uuid, reference text, incident_at timestamptz, registration text, driver_name text, status text, counted boolean, paid numeric, reserve numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_this date := date_trunc('month', now() at time zone 'Europe/London')::date;
  pol public.policies; v_from date;
begin
  perform private.require_user();
  if p_insurer is null or not private.has_permission(p_insurer, 'rates.read') or not private.has_permission(p_insurer, 'claim.read') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into pol from public.policies where id = p_policy and insurer_id = p_insurer;
  if not found then raise exception 'permission denied' using errcode = '42501'; end if;
  v_from := greatest(pol.valid_from, (v_this - interval '11 months')::date);
  return query
    select c.id, c.reference, c.incident_at, c.registration, c.driver_name, c.status,
           (c.status <> 'reported' and (c.incident_at at time zone 'Europe/London')::date >= v_from),
           coalesce(lc.paid, 0), coalesce(lc.reserve, 0)
      from public.claims c
      left join lateral (select cc.paid, cc.reserve from public.claim_costs cc where cc.claim_id = c.id order by cc.recorded_at desc limit 1) lc on true
     where c.policy_id = p_policy
     order by c.incident_at desc;
end $$;

revoke all on function public.insurer_burn_months(uuid, uuid), public.insurer_burn_claims(uuid, uuid) from public, anon;
grant execute on function public.insurer_burn_months(uuid, uuid), public.insurer_burn_claims(uuid, uuid) to authenticated;
