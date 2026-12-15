import { describe, it, expect } from 'vitest';
import {
  asBreaches, customerReasons, currentRule, describeRules, parseAmount, parseChoice, parseUses, parseTerritories, parseWhole, parseYear,
  useLabel, territoryLabel, actionLabel, isAuthorityAction, type AuthorityRules
} from '../src/lib/authority';
import { typeLabel } from '../src/lib/referrals';
import { parseVehicleCsv } from '../src/lib/bulk-vehicles';

const rule = (over: Partial<AuthorityRules> = {}): AuthorityRules => ({
  id: 'r', insurer_id: 'i', policy_id: null, effective_from: '2026-12-15', active: true, vehicle_types: null, vehicle_uses: null, territories: null,
  max_vehicle_value: null, max_vehicle_age_years: null, max_fleet_vehicles: null, max_fleet_value: null, max_fleet_annual_premium: null,
  min_driver_age: null, max_driver_age: null, max_driver_points: null, note: null, created_at: '2026-12-15T09:00:00Z', ...over
});

describe('authority rulebook helpers', () => {
  it('reads amounts with pound signs and commas, blank is no limit', () => {
    expect(parseAmount('£40,000')).toEqual({ ok: true, value: 40000 });
    expect(parseAmount('  ')).toEqual({ ok: true, value: null });
    for (const v of ['0', '-5', 'abc', '1.234']) expect(parseAmount(v).ok).toBe(false);
  });
  it('reads whole numbers within a range', () => {
    expect(parseWhole('21', 16, 99)).toEqual({ ok: true, value: 21 });
    expect(parseWhole('', 16, 99)).toEqual({ ok: true, value: null });
    for (const v of ['15', '100', '2.5', 'x']) expect(parseWhole(v, 16, 99).ok).toBe(false);
  });
  it('checks the year of manufacture', () => {
    const now = new Date('2026-12-15');
    expect(parseYear('2027', now)).toEqual({ ok: true, value: 2027 });
    expect(parseYear('2028', now).ok).toBe(false);
    expect(parseYear('1949', now).ok).toBe(false);
  });
  it('"any" is no restriction, "list" keeps only known values', () => {
    expect(parseChoice('any', ['courier'], parseUses)).toBeNull();
    expect(parseChoice('list', ['courier', 'moon'], parseUses)).toEqual(['courier']);
    expect(parseChoice('list', [], parseTerritories)).toEqual([]);
  });
  it('picks the version in force on a date', () => {
    const rows = [rule({ id: 'a', effective_from: '2026-12-01' }), rule({ id: 'c', effective_from: '2027-01-01' }), rule({ id: 'b', effective_from: '2026-12-10' })];
    expect(currentRule(rows, '2026-12-15')?.id).toBe('b');
    expect(currentRule(rows, '2026-11-30')).toBeNull();
    expect(currentRule(rows, '2027-01-01')?.id).toBe('c');
  });
  it('describes limits in plain words', () => {
    const lines = Object.fromEntries(describeRules(rule({ vehicle_types: ['van_3_5t'], vehicle_uses: [], max_vehicle_value: '40000', min_driver_age: 21 }), typeLabel).map(l => [l.label, l.value]));
    expect(lines['Vehicle types']).toBe('Van (up to 3.5t)');
    expect(lines['Vehicle uses']).toBe('None: everything is referred');
    expect(lines['Territory']).toBe('Any');
    expect(lines['Maximum vehicle value']).toBe('£40,000');
    expect(lines['Maximum vehicles per fleet']).toBe('No limit');
    expect(lines['Driver age']).toBe('21 to any age');
    expect(describeRules(rule({ active: false }), typeLabel)).toHaveLength(1);
  });
  it('tells the customer only which area was outside, not the limit', () => {
    const b = asBreaches([{ code: 'vehicle_value', detail: 'Vehicle value £55,000 is above the £40,000 limit' }, { code: 'territory', detail: 'x' }, { code: 'value_missing' }, 'junk', null]);
    expect(b).toHaveLength(3);
    expect(customerReasons(b)).toEqual(['Vehicle value', 'Territory of use', 'Vehicle value not given']);
    expect(customerReasons(b).join(' ')).not.toContain('£');
    expect(asBreaches('nope')).toEqual([]);
  });
  it('labels uses, territories and actions', () => {
    expect(useLabel('courier')).toBe('Courier and parcel delivery');
    expect(territoryLabel('uk_eu')).toBe('UK and EU trips');
    expect(actionLabel('approve_referral')).toBe('Authorise referred vehicles');
    expect(isAuthorityAction('bind')).toBe(true); expect(isAuthorityAction('delete')).toBe(false);
  });
});

describe('bulk csv value and year', () => {
  it('reads optional value and year columns', () => {
    const p = parseVehicleCsv('Registration,Make,Model,Value,Year\nAB26CDE,Ford,Transit,"£32,000",2024\nAB26CDF,Ford,Transit,,');
    expect(p.rows[0]).toMatchObject({ value: 32000, year: 2024, error: null });
    expect(p.rows[1]).toMatchObject({ value: null, year: null, error: null });
  });
  it('rejects a bad value or year', () => {
    const p = parseVehicleCsv('Registration,Make,Model,Value,Year\nAB26CDE,Ford,Transit,lots,2024\nAB26CDF,Ford,Transit,1000,24');
    expect(p.rows[0].error).toContain('Value');
    expect(p.rows[1].error).toContain('Year');
  });
  it('still reads files without the new columns', () => {
    expect(parseVehicleCsv('Registration,Make,Model\nAB26CDE,Ford,Transit').rows[0]).toMatchObject({ value: null, year: null, error: null });
  });
});
