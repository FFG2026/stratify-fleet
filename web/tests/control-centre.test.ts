import { describe, expect, it } from 'vitest';
import { claimOwner, controlCentre, positions, previousMonth, thresholds, type CcClaim, type CcInput } from '@/lib/control-centre';
import { demoControlCentre } from '@/lib/control-centre-demo';

const now = new Date('2026-12-15T10:00:00Z');
const DAY = 86400000;
const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
const claim = (id: string, extra: Partial<CcClaim> = {}): CcClaim => ({
  id, reference: 'CLM-' + id, fleet_id: 'f1', registration: 'AB12 CDE', driver_name: 'Jo', status: 'under_review', anyone_injured: false,
  incident_at: ago(10), created_at: ago(9), submitted_at: ago(8), closed_at: null, on_cover_at_incident: true, handler_email: 'h@x.test', first_touched_at: ago(8), ...extra
});
const base = (over: Partial<CcInput> = {}): CcInput => ({
  now, fleets: [{ id: 'f1', name: 'Fleet One', on_cover: 10 }, { id: 'f2', name: 'Fleet Two', on_cover: 5 }],
  policies: [], burn: null, claims: [], costs: [], details: [], tpa: [], requests: [], referrals: [], reconciliations: [], ...over
});

describe('control centre', () => {
  it('works out the previous month in London time', () => {
    expect(previousMonth(now)).toBe('2026-11');
    expect(previousMonth(new Date('2027-01-01T00:30:00Z'))).toBe('2026-12');
  });

  it('takes the latest cost row as the position and measures reserve change in the window', () => {
    const p = positions([
      { claim_id: 'a', paid: 0, reserve: 1000, recorded_at: ago(60) },
      { claim_id: 'a', paid: 500, reserve: 4000, recorded_at: ago(5) }
    ], now).get('a')!;
    expect(p).toMatchObject({ paid: 500, reserve: 4000, incurred: 4500, reserveChange: 3000 });
    const old = positions([{ claim_id: 'b', paid: 0, reserve: 1000, recorded_at: ago(60) }], now).get('b')!;
    expect(old.reserveChange).toBe(0);
  });

  it('names who owns the next step', () => {
    expect(claimOwner(claim('a', { status: 'awaiting_information' }), undefined).who).toBe('customer');
    expect(claimOwner(claim('a'), { claim_id: 'a', tpa_name: 'TPA Co', recommendation: null }).label).toBe('TPA · TPA Co');
    expect(claimOwner(claim('a'), { claim_id: 'a', tpa_name: 'TPA Co', recommendation: 'settle' }).who).toBe('insurer');
    expect(claimOwner(claim('a', { handler_email: null }), undefined).label).toBe('Insurer · unassigned');
  });

  it('flags large losses, injuries, late cover, overdue replies and unassigned claims', () => {
    const cc = controlCentre(base({
      claims: [
        claim('big'), claim('inj', { anyone_injured: true }), claim('late', { on_cover_at_incident: false }),
        claim('wait', { status: 'awaiting_information' }), claim('new', { status: 'submitted', handler_email: null, submitted_at: ago(2) }),
        claim('shut', { status: 'closed', anyone_injured: true })
      ],
      costs: [{ claim_id: 'big', paid: 2000, reserve: thresholds.largeLoss, recorded_at: ago(3) }],
      requests: [{ claim_id: 'wait', due_on: '2026-12-10', requested_at: ago(8) }]
    }));
    const areas = cc.exceptions.map(e => e.key);
    expect(areas).toEqual(expect.arrayContaining(['large-big', 'inj-inj', 'cov-late', 'req-wait', 'un-new']));
    expect(areas).not.toContain('inj-shut');
    expect(cc.exceptions.find(e => e.key === 'un-new')!.severity).toBe('high');
    expect(cc.exceptions[cc.exceptions.length - 1].severity).toBe('medium');
    expect(cc.claims.open).toBe(5);
    expect(cc.claims.large.map(v => v.id)).toEqual(['big']);
  });

  it('measures incident to notification and late notifications', () => {
    const cc = controlCentre(base({ claims: [claim('a', { incident_at: ago(20), submitted_at: ago(18) }), claim('b', { incident_at: ago(30), submitted_at: ago(10) }), claim('c', { incident_at: ago(5), submitted_at: ago(1) })] }));
    expect(cc.claims.medianNotifiedDays).toBe(4);
    expect(cc.claims.lateNotified).toBe(1);
  });

  it('finds repeat incidents by vehicle and driver within a fleet', () => {
    const cc = controlCentre(base({ claims: [claim('a'), claim('b', { registration: 'ab12cde' }), claim('c', { fleet_id: 'f2' })] }));
    const vehicle = cc.claims.repeats.find(r => r.kind === 'vehicle')!;
    expect(vehicle.count).toBe(2);
    expect(vehicle.fleet_name).toBe('Fleet One');
  });

  it('flags a fleet with a high burn rate or rising incidents', () => {
    const burnRow = (fleet: string, earned: number, incurred: number) => ({ policy_id: 'p' + fleet, policy_number: 'P', fleet_id: fleet, fleet_name: fleet, period_from: '2026-01-01', vehicles: 1, daily_rate: 1, monthly_price: 30, earned_net: earned, claims: 1, paid: incurred, reserve: 0, incurred, burn_rate_pct: null });
    const cc = controlCentre(base({
      burn: [burnRow('f1', 1000, 900), burnRow('f2', 1000, 100)],
      claims: [claim('a', { fleet_id: 'f2', incident_at: ago(10) }), claim('b', { fleet_id: 'f2', incident_at: ago(20), registration: 'X1' }), claim('c', { fleet_id: 'f2', incident_at: ago(120), registration: 'X2' })]
    }));
    expect(cc.performance.ratio).toBe(50);
    expect(cc.deteriorating.map(f => f.fleet_id)).toEqual(['f1', 'f2']);
    expect(cc.fleets.find(f => f.fleet_id === 'f2')!.reasons[0]).toMatch(/2 incidents/);
  });

  it('lists renewals in the window and month-end reconciliations not locked', () => {
    const cc = controlCentre(base({
      policies: [
        { id: 'p1', policy_number: 'P1', fleet_id: 'f1', valid_from: '2026-01-01', valid_to: '2027-01-10', active: true },
        { id: 'p2', policy_number: 'P2', fleet_id: 'f2', valid_from: '2026-01-01', valid_to: '2027-06-01', active: true },
        { id: 'p3', policy_number: 'P3', fleet_id: 'f2', valid_from: '2026-12-01', valid_to: null, active: true }
      ],
      reconciliations: [{ fleet_id: 'f1', policy_id: 'p1', month_start: '2026-11-01', status: 'locked', premium_net: 100 }, { fleet_id: 'f2', policy_id: 'p2', month_start: '2026-11-01', status: 'provisional', premium_net: 50 }]
    }));
    expect(cc.renewals.map(r => [r.id, r.daysLeft])).toEqual([['p1', 26]]);
    expect(cc.reports.map(r => [r.policy_id, r.state])).toEqual([['p1', 'locked'], ['p2', 'provisional']]);
    expect(cc.performance.written).toBe(100);
    expect(cc.exceptions.some(e => e.key === 'rec-p2')).toBe(true);
    expect(cc.exceptions.some(e => e.key === 'ren-p1')).toBe(true);
  });

  it('marks authorisations waiting over the limit as overdue, and queried ones as with the customer', () => {
    const r = (id: string, status: string, hours: number) => ({ id, fleet_id: 'f1', registration: id, make_model: null, vehicle_type: 'hgv', status, created_at: new Date(now.getTime() - hours * 3600000).toISOString(), updated_at: ago(0), requested_effective_at: ago(-1) });
    const cc = controlCentre(base({ referrals: [r('A', 'awaiting_authorisation', 2), r('B', 'awaiting_authorisation', 30), r('C', 'queried', 50)] }));
    expect(cc.authorisations.map(a => [a.id, a.overdue, a.owner])).toEqual([['C', false, 'Customer (answering a query)'], ['B', true, 'Insurer underwriter'], ['A', false, 'Insurer underwriter']]);
    expect(cc.exceptions.filter(e => e.area === 'Authorisation')).toHaveLength(2);
  });

  it('builds a full demo screen', () => {
    const cc = controlCentre(demoControlCentre(now));
    expect(cc.exceptions.length).toBeGreaterThan(5);
    expect(cc.deteriorating.length).toBeGreaterThan(0);
    expect(cc.renewals.length).toBe(2);
    expect(cc.claims.repeats.length).toBeGreaterThan(0);
    expect(cc.performance.ratio).not.toBeNull();
  });
});
