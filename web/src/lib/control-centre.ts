// Insurer control centre: one screen that answers "what needs my attention, and how is this book performing?".
// Pure functions only, so the rules can be tested. The page loads the rows (control-centre-data.ts) and this file turns them
// into figures, exceptions and owners. Nothing here is an underwriting rule: the thresholds are guide levels to sort the list.
import { burnBand, type BurnRow } from './burn';

export const thresholds = {
  largeLoss: 10000,          // incurred at or above this is a large loss
  lateNotificationDays: 7,   // incident to notification to the insurer longer than this is late
  renewalWindowDays: 60,     // policies ending within this many days are upcoming renewals
  reserveWindowDays: 30,     // reserve changes in this many days are shown
  trendWindowDays: 90,       // claims in the latest window compared with the window before
  referralWaitHours: 24      // a vehicle waiting longer than this for authorisation is overdue
} as const;

const DAY = 86400000;
const HOUR = 3600000;

export type CcClaim = {
  id: string; reference: string; fleet_id: string; registration: string; driver_name: string | null; status: string;
  anyone_injured: boolean; incident_at: string; created_at: string; submitted_at: string | null; closed_at: string | null;
  on_cover_at_incident: boolean | null; handler_email: string | null; first_touched_at: string | null;
};
export type CcCost = { claim_id: string; paid: number | string; reserve: number | string; recorded_at: string };
export type CcDetail = { claim_id: string; cause: string | null };
export type CcTpa = { claim_id: string; tpa_name: string | null; recommendation: string | null };
export type CcRequest = { claim_id: string; due_on: string | null; requested_at: string };
export type CcReferral = { id: string; fleet_id: string; registration: string; make_model: string | null; vehicle_type: string; status: string; created_at: string; updated_at: string; requested_effective_at: string };
export type CcPolicy = { id: string; policy_number: string; fleet_id: string; valid_from: string; valid_to: string | null; active: boolean };
export type CcReconciliation = { fleet_id: string; policy_id: string | null; month_start: string; status: string; premium_net: number | string | null };
export type CcFleet = { id: string; name: string; on_cover: number };

export type CcInput = {
  now: Date;
  fleets: CcFleet[];
  policies: CcPolicy[];
  burn: BurnRow[] | null;          // null when the person cannot see premium (no rates access)
  claims: CcClaim[];               // claims sent to the insurer: open, or sent in the last 12 months
  costs: CcCost[] | null;          // null when costs cannot be read
  details: CcDetail[];
  tpa: CcTpa[];
  requests: CcRequest[];           // unanswered information requests
  referrals: CcReferral[];         // open authorisation requests
  reconciliations: CcReconciliation[];
};

export type Severity = 'high' | 'medium';
export type Exception = { key: string; severity: Severity; area: string; title: string; detail: string; owner: string; href: string; since: string | null };

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;
const londonDay = (d: Date | string) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const addDays = (isoDate: string, n: number) => new Date(Date.parse(isoDate + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
const daysBetween = (fromIso: string, toIso: string) => Math.round((Date.parse(toIso + 'T12:00:00Z') - Date.parse(fromIso + 'T12:00:00Z')) / DAY);

export function previousMonth(now: Date): string {
  const [y, m] = londonDay(now).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b), mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---- claim positions from the append-only cost history
export type Position = { paid: number; reserve: number; incurred: number; reserveThen: number; reserveChange: number; lastChange: string | null };
export function positions(costs: CcCost[], now: Date, windowDays: number = thresholds.reserveWindowDays): Map<string, Position> {
  const since = now.getTime() - windowDays * DAY;
  const by = new Map<string, CcCost[]>();
  for (const c of costs) { const list = by.get(c.claim_id) ?? []; list.push(c); by.set(c.claim_id, list); }
  const out = new Map<string, Position>();
  for (const [id, list] of by) {
    list.sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at));
    const last = list[list.length - 1];
    const before = [...list].reverse().find(c => Date.parse(c.recorded_at) < since);
    const inWindow = list.filter(c => Date.parse(c.recorded_at) >= since);
    const reserveThen = before ? num(before.reserve) : 0;
    out.set(id, {
      paid: num(last.paid), reserve: num(last.reserve), incurred: r2(num(last.paid) + num(last.reserve)), reserveThen,
      reserveChange: inWindow.length ? r2(num(last.reserve) - reserveThen) : 0,
      lastChange: inWindow.length ? inWindow[inWindow.length - 1].recorded_at : null
    });
  }
  return out;
}

// ---- who owns the next step on an open claim
export function claimOwner(c: CcClaim, tpa: CcTpa | undefined): { who: 'customer' | 'tpa' | 'insurer'; label: string } {
  if (c.status === 'awaiting_information') return { who: 'customer', label: 'Customer (answering a request)' };
  if (tpa && !tpa.recommendation) return { who: 'tpa', label: 'TPA · ' + (tpa.tpa_name ?? 'appointed administrator') };
  if (tpa && tpa.recommendation) return { who: 'insurer', label: 'Insurer decision on TPA recommendation' + (c.handler_email ? ' · ' + c.handler_email : '') };
  return { who: 'insurer', label: c.handler_email ? 'Insurer · ' + c.handler_email : 'Insurer · unassigned' };
}

export const notificationDays = (c: CcClaim) => (c.submitted_at ? Math.max(0, (Date.parse(c.submitted_at) - Date.parse(c.incident_at)) / DAY) : null);

export const ageBuckets = [
  { key: '0-7', label: 'Up to 7 days', min: 0, max: 7 },
  { key: '8-30', label: '8 to 30 days', min: 8, max: 30 },
  { key: '31-90', label: '31 to 90 days', min: 31, max: 90 },
  { key: '90+', label: 'Over 90 days', min: 91, max: Infinity }
] as const;

export type ClaimView = CcClaim & { fleet_name: string; ageDays: number; owner: ReturnType<typeof claimOwner>; cause: string | null; position: Position | null; notifiedDays: number | null; overdueRequest: CcRequest | null; large: boolean };
export type FleetTrend = { fleet_id: string; fleet_name: string; on_cover: number; burn_pct: number | null; band: ReturnType<typeof burnBand>; recent: number; prior: number; open: number; incurred: number; reasons: string[] };
export type Repeat = { kind: 'vehicle' | 'driver'; label: string; fleet_name: string; count: number; references: string[] };

export function controlCentre(input: CcInput) {
  const { now } = input;
  const nowMs = now.getTime();
  const todayIso = londonDay(now);
  const fleetName = new Map(input.fleets.map(f => [f.id, f.name]));
  const nameOf = (id: string) => fleetName.get(id) ?? 'Unknown customer';
  const pos = input.costs ? positions(input.costs, now) : new Map<string, Position>();
  const tpaBy = new Map(input.tpa.map(t => [t.claim_id, t]));
  const causeBy = new Map(input.details.map(d => [d.claim_id, d.cause]));
  const overdueReq = new Map<string, CcRequest>();
  for (const r of input.requests) {
    const due = r.due_on ?? addDays(londonDay(r.requested_at), 5);
    if (due < todayIso && !overdueReq.has(r.claim_id)) overdueReq.set(r.claim_id, r);
  }

  const views: ClaimView[] = input.claims.map(c => {
    const p = pos.get(c.id) ?? null;
    return {
      ...c, fleet_name: nameOf(c.fleet_id), ageDays: Math.max(0, Math.floor((nowMs - Date.parse(c.submitted_at ?? c.created_at)) / DAY)),
      owner: claimOwner(c, tpaBy.get(c.id)), cause: causeBy.get(c.id) ?? null, position: p, notifiedDays: notificationDays(c),
      overdueRequest: c.status === 'awaiting_information' ? overdueReq.get(c.id) ?? null : null, large: !!p && p.incurred >= thresholds.largeLoss
    };
  });
  const open = views.filter(v => v.status !== 'closed');

  // ---- performance
  const burn = input.burn;
  const earned = burn ? r2(burn.reduce((s, b) => s + num(b.earned_net), 0)) : null;
  const incurredBurn = burn ? r2(burn.reduce((s, b) => s + num(b.incurred), 0)) : null;
  const year = todayIso.slice(0, 4);
  const lockedYtd = input.reconciliations.filter(r => r.status === 'locked' && r.month_start.startsWith(year));
  const written = lockedYtd.length ? r2(lockedYtd.reduce((s, r) => s + num(r.premium_net), 0)) : null;
  const allPos = [...pos.values()];
  const performance = {
    earned, written, writtenMonths: new Set(lockedYtd.map(r => r.month_start)).size,
    incurred: incurredBurn, ratio: earned && incurredBurn !== null ? Math.round(incurredBurn / earned * 1000) / 10 : null,
    paid: input.costs ? r2(allPos.reduce((s, p) => s + p.paid, 0)) : null,
    reserve: input.costs ? r2(open.reduce((s, v) => s + (v.position?.reserve ?? 0), 0)) : null,
    periodFrom: burn && burn.length ? burn.map(b => b.period_from).sort()[0] : null,
    onCover: input.fleets.reduce((s, f) => s + f.on_cover, 0)
  };

  // ---- fleets with deteriorating experience
  const win = thresholds.trendWindowDays * DAY;
  const fleets: FleetTrend[] = input.fleets.map(f => {
    const mine = views.filter(v => v.fleet_id === f.id);
    const policyRows = (burn ?? []).filter(b => b.fleet_id === f.id);
    const e = policyRows.reduce((s, b) => s + num(b.earned_net), 0), inc = policyRows.reduce((s, b) => s + num(b.incurred), 0);
    const pct = e > 0 ? Math.round(inc / e * 1000) / 10 : null;
    const recent = mine.filter(v => nowMs - Date.parse(v.incident_at) <= win).length;
    const prior = mine.filter(v => { const a = nowMs - Date.parse(v.incident_at); return a > win && a <= 2 * win; }).length;
    const band = burnBand(pct);
    const reasons: string[] = [];
    if (band === 'high') reasons.push(`Burn rate ${pct}%`);
    else if (band === 'watch') reasons.push(`Burn rate ${pct}% (watch)`);
    if (recent >= 2 && recent > prior) reasons.push(`${recent} incidents in the last ${thresholds.trendWindowDays} days, up from ${prior}`);
    const large = mine.filter(v => v.large && v.status !== 'closed').length;
    if (large) reasons.push(`${large} open large loss${large === 1 ? '' : 'es'}`);
    return { fleet_id: f.id, fleet_name: f.name, on_cover: f.on_cover, burn_pct: pct, band, recent, prior, open: mine.filter(v => v.status !== 'closed').length, incurred: r2(mine.reduce((s, v) => s + (v.position?.incurred ?? 0), 0)), reasons };
  }).sort((a, b) => b.reasons.length - a.reasons.length || (b.burn_pct ?? -1) - (a.burn_pct ?? -1));
  const deteriorating = fleets.filter(f => f.reasons.length);

  // ---- authorisations
  const authorisations = input.referrals.map(r => ({
    ...r, fleet_name: nameOf(r.fleet_id), waitingMs: nowMs - Date.parse(r.created_at),
    owner: r.status === 'queried' ? 'Customer (answering a query)' : 'Insurer underwriter',
    overdue: r.status === 'awaiting_authorisation' && nowMs - Date.parse(r.created_at) > thresholds.referralWaitHours * HOUR
  })).sort((a, b) => b.waitingMs - a.waitingMs);

  // ---- renewals
  const renewalEnd = addDays(todayIso, thresholds.renewalWindowDays);
  const renewals = input.policies.filter(p => p.active && p.valid_to && p.valid_to >= todayIso && p.valid_to <= renewalEnd)
    .map(p => ({ ...p, fleet_name: nameOf(p.fleet_id), daysLeft: daysBetween(todayIso, p.valid_to!), trend: fleets.find(f => f.fleet_id === p.fleet_id) ?? null }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  // ---- reports: last month's reconciliation for each policy in force during it
  const month = previousMonth(now), monthStart = month + '-01', monthEnd = addDays(addDays(monthStart, 32).slice(0, 7) + '-01', -1);
  const inForce = input.policies.filter(p => p.valid_from <= monthEnd && (!p.valid_to || p.valid_to >= monthStart));
  const reports = inForce.map(p => {
    const rec = input.reconciliations.filter(r => r.month_start === monthStart && (r.policy_id === p.id || (r.policy_id === null && r.fleet_id === p.fleet_id)));
    const state: 'locked' | 'provisional' | 'missing' = rec.some(r => r.status === 'locked') ? 'locked' : rec.length ? 'provisional' : 'missing';
    return { policy_id: p.id, policy_number: p.policy_number, fleet_id: p.fleet_id, fleet_name: nameOf(p.fleet_id), state };
  });

  // ---- claims oversight
  const sent12m = views.filter(v => v.submitted_at && nowMs - Date.parse(v.submitted_at) <= 365 * DAY);
  const lags = sent12m.map(v => v.notifiedDays).filter((d): d is number => d !== null);
  const byKey = <K extends string>(list: ClaimView[], key: (v: ClaimView) => K) => {
    const m = new Map<K, { count: number; reserve: number }>();
    for (const v of list) { const k = key(v); const e = m.get(k) ?? { count: 0, reserve: 0 }; e.count++; e.reserve = r2(e.reserve + (v.position?.reserve ?? 0)); m.set(k, e); }
    return [...m.entries()].map(([k, e]) => ({ key: k, ...e })).sort((a, b) => b.count - a.count);
  };
  const repeats: Repeat[] = [];
  const group = (kind: Repeat['kind'], key: (v: ClaimView) => string | null) => {
    const m = new Map<string, ClaimView[]>();
    for (const v of views) { if (Date.parse(v.incident_at) < nowMs - 365 * DAY) continue; const k = key(v); if (!k) continue; const list = m.get(k) ?? []; list.push(v); m.set(k, list); }
    for (const [, list] of m) if (list.length >= 2) repeats.push({ kind, label: kind === 'vehicle' ? list[0].registration : list[0].driver_name!, fleet_name: list[0].fleet_name, count: list.length, references: list.map(v => v.reference) });
  };
  group('vehicle', v => v.fleet_id + '|' + v.registration.replace(/\s/g, '').toUpperCase());
  group('driver', v => (v.driver_name ? v.fleet_id + '|' + v.driver_name.trim().toLowerCase() : null));
  repeats.sort((a, b) => b.count - a.count);
  const reserveMoves = views.filter(v => v.position && v.position.reserveChange !== 0).sort((a, b) => Math.abs(b.position!.reserveChange) - Math.abs(a.position!.reserveChange));
  const claims = {
    open: open.length,
    medianNotifiedDays: median(lags),
    lateNotified: sent12m.filter(v => (v.notifiedDays ?? 0) > thresholds.lateNotificationDays).length,
    sent12m: sent12m.length,
    byStatus: byKey(open, v => v.status),
    byAge: ageBuckets.map(b => ({ ...b, count: open.filter(v => v.ageDays >= b.min && v.ageDays <= b.max).length })),
    byFleet: byKey(open, v => v.fleet_name),
    byCause: byKey(open, v => v.cause ?? 'not_coded'),
    byOwner: byKey(open, v => v.owner.who),
    reserveMoves,
    reserveMovement: r2(reserveMoves.reduce((s, v) => s + v.position!.reserveChange, 0)),
    large: views.filter(v => v.large).sort((a, b) => b.position!.incurred - a.position!.incurred),
    repeats,
    list: [...open].sort((a, b) => b.ageDays - a.ageDays)
  };

  // ---- the exceptions list, most serious first
  const ex: Exception[] = [];
  for (const a of authorisations) if (a.status === 'awaiting_authorisation')
    ex.push({ key: 'ref-' + a.id, severity: a.overdue ? 'high' : 'medium', area: 'Authorisation', title: `${a.registration} awaiting authorisation`, detail: `${a.fleet_name} · cover requested from ${londonDay(a.requested_effective_at)}`, owner: a.owner, href: '/referrals', since: a.created_at });
  for (const v of open) {
    if (v.anyone_injured) ex.push({ key: 'inj-' + v.id, severity: 'high', area: 'Significant incident', title: `${v.reference} · injury reported`, detail: `${v.fleet_name} · ${v.registration}`, owner: v.owner.label, href: '/claims/' + v.id, since: v.submitted_at });
    if (v.large) ex.push({ key: 'large-' + v.id, severity: 'high', area: 'Large loss', title: `${v.reference} · incurred £${Math.round(v.position!.incurred).toLocaleString('en-GB')}`, detail: `${v.fleet_name} · ${v.registration}`, owner: v.owner.label, href: '/claims/' + v.id, since: v.submitted_at });
    if (v.on_cover_at_incident === false) ex.push({ key: 'cov-' + v.id, severity: 'high', area: 'Cover check', title: `${v.reference} · cover recorded after the incident`, detail: `${v.fleet_name} · ${v.registration}`, owner: v.owner.label, href: '/claims/' + v.id, since: v.submitted_at });
    if (v.overdueRequest) ex.push({ key: 'req-' + v.id, severity: 'medium', area: 'Overdue claim information', title: `${v.reference} · customer reply overdue`, detail: `${v.fleet_name} · asked ${londonDay(v.overdueRequest.requested_at)}`, owner: 'Customer', href: '/claims/' + v.id, since: v.overdueRequest.requested_at });
    if (v.status === 'submitted' && !v.handler_email && !tpaBy.get(v.id)) ex.push({ key: 'un-' + v.id, severity: v.ageDays >= 1 ? 'high' : 'medium', area: 'Claim not picked up', title: `${v.reference} · no handler`, detail: `${v.fleet_name} · sent ${v.submitted_at ? londonDay(v.submitted_at) : ''}`, owner: 'Insurer · unassigned', href: '/claims?queue=unassigned', since: v.submitted_at });
  }
  for (const f of deteriorating) ex.push({ key: 'fleet-' + f.fleet_id, severity: f.band === 'high' ? 'high' : 'medium', area: 'Deteriorating fleet', title: f.fleet_name, detail: f.reasons.join(' · '), owner: 'Insurer underwriter', href: '#fleets', since: null });
  for (const r of reports) if (r.state !== 'locked') ex.push({ key: 'rec-' + r.policy_id, severity: 'medium', area: 'Month-end report', title: `${r.fleet_name} · ${month} reconciliation ${r.state === 'missing' ? 'not run' : 'not locked'}`, detail: `Policy ${r.policy_number}`, owner: 'Accounts', href: '/reconciliation', since: null });
  for (const p of renewals) if (p.daysLeft <= 30) ex.push({ key: 'ren-' + p.id, severity: 'medium', area: 'Renewal', title: `${p.fleet_name} renews in ${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'}`, detail: `Policy ${p.policy_number} ends ${p.valid_to}`, owner: 'Insurer underwriter', href: '/organisations', since: null });
  ex.sort((a, b) => (a.severity === b.severity ? (a.since ?? '9').localeCompare(b.since ?? '9') : a.severity === 'high' ? -1 : 1));

  return { performance, exceptions: ex, fleets, deteriorating, authorisations, renewals, reports, reportMonth: month, claims };
}
export type ControlCentre = ReturnType<typeof controlCentre>;
