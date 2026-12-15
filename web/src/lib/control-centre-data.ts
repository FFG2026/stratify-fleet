import 'server-only';
// Loads the rows the insurer control centre needs for one insurer. Every read goes through row-level security with the
// person's own token, so they only see what they could already see on the separate pages. A section the person cannot
// read (for example premium without rates access) comes back empty or null rather than failing the whole page.
import { rest, rpc } from '@/lib/rest';
import { checkedId } from '@/lib/ids';
import type { BurnRow } from '@/lib/burn';
import type { FleetOverviewRow } from '@/lib/types';
import type { CcClaim, CcCost, CcDetail, CcInput, CcPolicy, CcReconciliation, CcReferral, CcRequest, CcTpa } from '@/lib/control-centre';

type ClaimRow = Omit<CcClaim, 'handler_email' | 'first_touched_at'> & { claim_handling: { handler_email: string | null; first_touched_at: string | null } | null };

export async function loadControlCentre(insurerId: string, canSeePremium: boolean, now = new Date()): Promise<CcInput> {
  const insurer = checkedId(insurerId);
  const yearAgo = new Date(now.getTime() - 365 * 86400000).toISOString();
  const yearStart = `${now.getUTCFullYear() - 1}-12-01`;
  const [overview, policies] = await Promise.all([
    rest<FleetOverviewRow[]>('/rest/v1/fleet_overview?select=*&order=fleet_name.asc&limit=1000'),
    rest<CcPolicy[]>(`/rest/v1/policies?select=id,policy_number,fleet_id,valid_from,valid_to,active&insurer_id=eq.${insurer}&limit=1000`)
  ]);
  const fleetRows = overview.filter(f => f.insurer_id === insurer);
  const fleets = fleetRows.map(f => ({ id: f.fleet_id, name: f.fleet_name, on_cover: Number(f.vehicles_on_cover || 0) }));
  const fleetIds = new Set(fleets.map(f => f.id));
  const scope = fleets.length ? 'fleet_id=in.(' + fleets.map(f => checkedId(f.id)).join(',') + ')' : 'fleet_id=is.null';

  const [burn, claimRows, costs, referrals, reconciliations] = await Promise.all([
    canSeePremium ? rpc<BurnRow[]>('insurer_burn_rate', { p_insurer: insurer }).catch(() => null) : Promise.resolve(null),
    rest<ClaimRow[]>('/rest/v1/claims?' + new URLSearchParams({
      select: 'id,reference,fleet_id,registration,driver_name,status,anyone_injured,incident_at,created_at,submitted_at,closed_at,on_cover_at_incident,claim_handling(handler_email,first_touched_at)',
      insurer_id: 'eq.' + insurer, submitted_at: 'not.is.null', or: `(status.neq.closed,submitted_at.gte.${yearAgo})`, order: 'submitted_at.desc', limit: '2000'
    })).catch(() => [] as ClaimRow[]),
    rest<CcCost[]>(`/rest/v1/claim_costs?select=claim_id,paid,reserve,recorded_at&insurer_id=eq.${insurer}&order=recorded_at.asc&limit=10000`).catch(() => null),
    rest<CcReferral[]>(`/rest/v1/cover_referrals?select=id,fleet_id,registration,make_model,vehicle_type,status,created_at,updated_at,requested_effective_at&insurer_id=eq.${insurer}&status=in.(awaiting_authorisation,queried)&order=created_at.asc&limit=500`).catch(() => [] as CcReferral[]),
    rest<CcReconciliation[]>(`/rest/v1/reconciliations?select=fleet_id,policy_id,month_start,status,premium_net&month_start=gte.${yearStart}&${scope}&limit=2000`).catch(() => [] as CcReconciliation[])
  ]);
  const claims: CcClaim[] = claimRows.filter(c => fleetIds.has(c.fleet_id)).map(({ claim_handling: h, ...c }) => ({ ...c, handler_email: h?.handler_email ?? null, first_touched_at: h?.first_touched_at ?? null }));
  const ids = new Set(claims.map(c => c.id));
  const open = new Set(claims.filter(c => c.status !== 'closed').map(c => c.id));
  const [details, tpa, requests] = await Promise.all([
    // claim_details comes with the claims bordereau migration. Until it is applied, causes show as not coded.
    rest<CcDetail[]>(`/rest/v1/claim_details?select=claim_id,cause&insurer_id=eq.${insurer}&limit=5000`).catch(() => [] as CcDetail[]),
    open.size ? rest<{ claim_id: string; recommendation: string | null; tpas: { name: string } | null }[]>(`/rest/v1/claim_tpa?select=claim_id,recommendation,tpas(name)&insurer_id=eq.${insurer}&limit=5000`)
      .then(rows => rows.filter(r => open.has(r.claim_id)).map<CcTpa>(r => ({ claim_id: r.claim_id, recommendation: r.recommendation, tpa_name: r.tpas?.name ?? null }))).catch(() => [] as CcTpa[]) : Promise.resolve([] as CcTpa[]),
    open.size ? rest<CcRequest[]>('/rest/v1/claim_requests?select=claim_id,due_on,requested_at&answered_at=is.null&cancelled_at=is.null&order=requested_at.asc&limit=5000')
      .then(rows => rows.filter(r => open.has(r.claim_id))).catch(() => [] as CcRequest[]) : Promise.resolve([] as CcRequest[])
  ]);
  return {
    now, fleets, policies,
    burn: burn ? burn.filter(b => fleetIds.has(b.fleet_id)) : null,
    claims,
    costs: costs ? costs.filter(c => ids.has(c.claim_id)) : null,
    details: details.filter(d => ids.has(d.claim_id)), tpa, requests,
    referrals: referrals.filter(r => fleetIds.has(r.fleet_id)),
    reconciliations
  };
}
