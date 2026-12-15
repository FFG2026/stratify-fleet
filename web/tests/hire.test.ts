import { describe, expect, it } from 'vitest';
import { hireDays, hireCharge, isLate, dueBackToday, closeBlockers, missingShots, outstandingRecharge, bookingSchema, damageUpdateSchema, settleSchema, photoPathPattern, contentTypeOf, fuelLabel } from '@/lib/hire';

const F = '11111111-1111-4111-8111-111111111111', H = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333';

describe('vehicle hire', () => {
  it('counts part days as whole hire days', () => {
    expect(hireDays('2026-12-01T09:00:00Z', '2026-12-02T09:00:00Z')).toBe(1);
    expect(hireDays('2026-12-01T09:00:00Z', '2026-12-02T10:00:00Z')).toBe(2);
    expect(hireDays('2026-12-01T09:00:00Z', '2026-12-01T09:00:00Z')).toBe(0);
  });
  it('charges late returns up to the return time', () => {
    const h = { daily_rate: 45, starts_at: '2026-12-01T09:00:00Z', ends_at: '2026-12-03T09:00:00Z', returned_at: null };
    expect(hireCharge(h)).toBe(90);
    expect(hireCharge({ ...h, returned_at: '2026-12-03T12:00:00Z' })).toBe(135);
    expect(hireCharge({ ...h, returned_at: '2026-12-02T12:00:00Z' })).toBe(90);
    expect(hireCharge({ ...h, daily_rate: null })).toBeNull();
  });
  it('spots overdue and due-today hires', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    expect(isLate({ status: 'on_hire', ends_at: '2026-12-15T11:00:00Z' }, now)).toBe(true);
    expect(isLate({ status: 'returned', ends_at: '2026-12-15T11:00:00Z' }, now)).toBe(false);
    expect(dueBackToday({ status: 'on_hire', ends_at: '2026-12-15T23:30:00Z' }, '2026-12-15')).toBe(true);
  });
  it('explains what stops a hire closing', () => {
    expect(closeBlockers({ status: 'returned', deposit_status: 'returned' }, [{ recharge_status: 'paid' }])).toEqual([]);
    expect(closeBlockers({ status: 'returned', deposit_status: 'held' }, [{ recharge_status: 'disputed' }])).toHaveLength(2);
    expect(closeBlockers({ status: 'on_hire', deposit_status: 'not_taken' }, [])).toHaveLength(1);
  });
  it('totals only recharges still to collect', () => {
    expect(outstandingRecharge({ recharge_status: 'invoiced', recharge_amount: 150 })).toBe(150);
    expect(outstandingRecharge({ recharge_status: 'paid', recharge_amount: 150 })).toBe(0);
  });
  it('lists the guided shots still missing', () => {
    expect(missingShots(['front', 'rear', 'damage'])).toEqual(['driver_side', 'passenger_side', 'interior', 'dashboard']);
  });
  it('validates bookings', () => {
    const base = { fleet_id: F, customer_id: C, starts_at: '2026-12-16T09:00:00.000Z', ends_at: '2026-12-18T09:00:00.000Z', named_drivers: '', daily_rate: '45', deposit: '', deposit_status: 'not_taken', notes: '' };
    expect(bookingSchema.safeParse(base).success).toBe(true);
    expect(bookingSchema.safeParse({ ...base, ends_at: base.starts_at }).success).toBe(false);
    expect(bookingSchema.safeParse({ ...base, deposit_status: 'held' }).success).toBe(false);
    expect(bookingSchema.safeParse({ ...base, deposit_status: 'held', deposit: '250' }).success).toBe(true);
  });
  it('needs an amount to invoice a recharge, and the amount kept from a deposit', () => {
    expect(damageUpdateSchema.safeParse({ repair_cost: '', recharge_amount: '', recharge_status: 'invoiced', notes: '' }).success).toBe(false);
    expect(damageUpdateSchema.safeParse({ repair_cost: '', recharge_amount: '', recharge_status: 'written_off', notes: '' }).success).toBe(true);
    expect(settleSchema.safeParse({ deposit_status: 'part_retained', deposit_retained: '', close: false }).success).toBe(false);
    expect(settleSchema.safeParse({ deposit_status: 'part_retained', deposit_retained: '50', close: true }).success).toBe(true);
  });
  it('accepts only photo paths inside this hire', () => {
    const re = photoPathPattern(F, H);
    expect(re.test(`${F}/hire/${H}/44444444-4444-4444-8444-444444444444.jpg`)).toBe(true);
    expect(re.test(`${F}/hire/${C}/44444444-4444-4444-8444-444444444444.jpg`)).toBe(false);
    expect(re.test(`${F}/hire/${H}/../x.jpg`)).toBe(false);
    expect(re.test(`${F}/hire/${H}/44444444-4444-4444-8444-444444444444.pdf`)).toBe(false);
    expect(contentTypeOf('a.png')).toBe('image/png');
  });
  it('labels fuel levels', () => { expect(fuelLabel(8)).toBe('Full'); expect(fuelLabel(4)).toBe('Half'); expect(fuelLabel(3)).toBe('3/8'); });
});
