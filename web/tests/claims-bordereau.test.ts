import { describe, it, expect } from 'vitest';
import { claimsTotals, claimsBordereauCsv, lloydsClaimsCsv, lloydsHead, causeLabel, liabilityLabel, isCause, isLiability, monthEnd, claimsBordereauRef, type ClaimsBordereauRow } from '../src/lib/claims-bordereau';
import { burnCsv, type BurnRow } from '../src/lib/burn';
import { csv } from '../src/lib/dates';

const row = (o: Partial<ClaimsBordereauRow>): ClaimsBordereauRow => ({
  claim_id: 'c', reference: 'CLM-1', insurer_reference: null, policy_number: 'POL-1', policy_from: '2026-01-01', policy_to: null, fleet_name: 'Fleet', registration: 'AB12CDE', driver_name: null,
  incident_date: '2026-10-01', location: 'Kent', description: 'Rear-ended', reported_date: '2026-10-01', notified_date: '2026-10-02', cause: 'rear_end', liability: 'non_fault',
  anyone_injured: false, third_party_involved: true, status_at_month_end: 'open', closed_date: null, outcome: null, new_this_month: true, closed_this_month: false,
  paid_previous: 0, paid_this_month: 600, paid_to_date: 600, reserve_previous: 1000, reserve: 300, incurred_previous: 1000, incurred: 900, incurred_movement: -100,
  recoveries_this_month: 100, recoveries_to_date: 100, salvage_to_date: 50, excess: 250, net_incurred: 750, ...o });

describe('claims bordereau', () => {
  it('totals and counts', () => {
    const t = claimsTotals([row({}), row({ claim_id: 'd', status_at_month_end: 'closed', new_this_month: false, closed_this_month: true, paid_this_month: 0.1, incurred_movement: 0.2 })]);
    expect(t.claims).toBe(2); expect(t.open).toBe(1); expect(t.newClaims).toBe(1); expect(t.closed).toBe(1);
    expect(t.paid_this_month).toBe(600.1); expect(t.incurred_movement).toBe(-99.8); expect(t.net_incurred).toBe(1500);
  });
  it('reopened counts as open', () => { expect(claimsTotals([row({ status_at_month_end: 'reopened' })]).open).toBe(1); });
  it('labels', () => {
    expect(causeLabel('rear_end')).toBe('Rear-end collision'); expect(causeLabel(null)).toBe('Not coded'); expect(causeLabel('nonsense')).toBe('Not coded');
    expect(liabilityLabel('non_fault')).toBe('Non-fault'); expect(liabilityLabel(null)).toBe('Not set');
    expect(isCause('fire')).toBe(true); expect(isCause('toString')).toBe(false); expect(isLiability('split')).toBe(true); expect(isLiability('')).toBe(false);
  });
  it('month end and reference', () => {
    expect(monthEnd('2026-02')).toBe('2026-02-28'); expect(monthEnd('2028-02')).toBe('2028-02-29'); expect(monthEnd('2026-12')).toBe('2026-12-31');
    expect(claimsBordereauRef('Example Mutual', '2026-10')).toBe('CLMBDX-EXAMPL-10-2026');
  });
  it('standard CSV has a header block, one line per claim and a total', () => {
    const out = claimsBordereauCsv('2026-10', 'Insurer', [row({})]);
    expect(out[0][0]).toBe('Claims bordereau'); expect(out[2][1]).toBe('Claim reference');
    expect(out[3]).toHaveLength(out[2].length); expect(out[4]).toHaveLength(out[2].length);
    expect(out[3][out[2].indexOf('Movement in incurred this month')]).toBe(-100);
    expect(out[3][out[2].indexOf('Cause of loss')]).toBe('Rear-end collision');
    expect(out[4][0]).toBe('TOTAL'); expect(out[4][out[2].length - 1]).toBe(750);
  });
  it("Lloyd's-style CSV lines up with its header and leaves UMR blank", () => {
    const out = lloydsClaimsCsv('2026-10', 'Insurer', [row({})]);
    expect(out[0]).toEqual(lloydsHead); expect(out[1]).toHaveLength(lloydsHead.length);
    expect(out[1][0]).toBe(''); expect(out[1][lloydsHead.indexOf('Reporting Period End Date')]).toBe('2026-10-31');
    expect(out[1][lloydsHead.indexOf('Total Incurred Net of Recoveries')]).toBe(750);
    expect(out[1][lloydsHead.indexOf('Currency')]).toBe('GBP');
  });
  it('negative numbers stay numbers in the CSV, but text formulas are still neutralised', () => {
    expect(csv([[-100, '-100', '=1']])).toBe(`"-100","'-100","'=1"`);
  });
});

describe('burn rate CSV', () => {
  const b: BurnRow = { policy_id: 'p', policy_number: 'P', fleet_id: 'f', fleet_name: 'F', period_from: '2026-01-01', vehicles: 1, daily_rate: 10, monthly_price: 304.17,
    earned_net: 1000, claims: 1, paid: 300, reserve: 200, incurred: 500, burn_rate_pct: 50 };
  it('policy table, total and claims section', () => {
    const out = burnCsv('Insurer', '2026-12-15', [b], [{ claim_id: 'c', reference: 'CLM-1', incident_at: '2026-06-30T23:30:00Z', registration: 'AB12CDE', driver_name: null, status: 'under_review', counted: true, paid: 300, reserve: 200, policy_number: 'P', fleet_name: 'F' }]);
    expect(out[3][11]).toBe(50); expect(out[4][0]).toBe('TOTAL'); expect(out[4][11]).toBe(50);
    const claimLine = out[out.length - 1];
    expect(claimLine[2]).toBe('CLM-1'); expect(claimLine[3]).toBe('2026-07-01'); expect(claimLine[10]).toBe(500);
  });
});
