'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/rest';
import { requireContext, messageOf } from '@/lib/session';
import { checkedId } from '@/lib/ids';
import { parseDate } from '@/lib/dates';
import { isAuthorityAction, parseAmount, parseChoice, parseRuleTypes, parseTerritories, parseUses, parseWhole } from '@/lib/authority';
import type { ActionResult } from '@/components/useAction';

const fail = (error: unknown): ActionResult => ({ ok: false, message: messageOf(error) });
const refresh = () => { revalidatePath('/authority'); revalidatePath('/referrals'); };

// The database checks who may set the rulebook and validates every limit again. These actions only read the form.
export async function saveAuthorityRules(form: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  if (ctx.demo) return { ok: false, message: 'The demo account is read-only.' };
  try {
    const from = String(form.get('from') ?? '');
    parseDate(from);
    const policy = String(form.get('policy') ?? '');
    const active = form.get('active') !== 'off';
    const nums = {
      max_vehicle_value: parseAmount(form.get('max_vehicle_value')),
      max_vehicle_age_years: parseWhole(form.get('max_vehicle_age_years'), 0, 60),
      max_fleet_vehicles: parseWhole(form.get('max_fleet_vehicles'), 1, 100000),
      max_fleet_value: parseAmount(form.get('max_fleet_value')),
      max_fleet_annual_premium: parseAmount(form.get('max_fleet_annual_premium')),
      min_driver_age: parseWhole(form.get('min_driver_age'), 16, 99),
      max_driver_age: parseWhole(form.get('max_driver_age'), 16, 120),
      max_driver_points: parseWhole(form.get('max_driver_points'), 0, 36)
    };
    const labels: Record<keyof typeof nums, string> = {
      max_vehicle_value: 'maximum vehicle value', max_vehicle_age_years: 'maximum vehicle age (0 to 60 years)', max_fleet_vehicles: 'maximum vehicles per fleet',
      max_fleet_value: 'maximum fleet value', max_fleet_annual_premium: 'maximum annual fleet premium', min_driver_age: 'minimum driver age (16 to 99)',
      max_driver_age: 'maximum driver age (16 to 120)', max_driver_points: 'maximum licence points (0 to 36)'
    };
    for (const k of Object.keys(nums) as (keyof typeof nums)[]) if (!nums[k].ok) return { ok: false, message: `Check the ${labels[k]}, or leave it empty for no limit.` };
    const val = (k: keyof typeof nums) => { const n = nums[k]; return n.ok ? n.value : null; };
    await rpc('set_authority_rules', {
      p_insurer: checkedId(form.get('insurer')), p_policy: policy ? checkedId(policy) : null, p_effective_from: from, p_active: active,
      p_vehicle_types: parseChoice(form.get('types_mode'), form.getAll('types'), parseRuleTypes),
      p_vehicle_uses: parseChoice(form.get('uses_mode'), form.getAll('uses'), parseUses),
      p_territories: parseChoice(form.get('territories_mode'), form.getAll('territories'), parseTerritories),
      p_max_vehicle_value: val('max_vehicle_value'), p_max_vehicle_age_years: val('max_vehicle_age_years'), p_max_fleet_vehicles: val('max_fleet_vehicles'),
      p_max_fleet_value: val('max_fleet_value'), p_max_fleet_annual_premium: val('max_fleet_annual_premium'),
      p_min_driver_age: val('min_driver_age'), p_max_driver_age: val('max_driver_age'), p_max_driver_points: val('max_driver_points'),
      p_note: String(form.get('note') ?? '').trim().slice(0, 1000) || null
    });
    refresh();
    return { ok: true, message: active ? 'Rulebook saved. It applies to vehicles added from that date.' : 'Saved. The rulebook is switched off from that date.' };
  } catch (error) { return fail(error); }
}

export async function grantAuthority(form: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  if (ctx.demo) return { ok: false, message: 'The demo account is read-only.' };
  try {
    const action = form.get('action');
    if (!isAuthorityAction(action)) return { ok: false, message: 'Choose what they may do.' };
    const limit = parseAmount(form.get('limit'), 10_000_000);
    if (!limit.ok) return { ok: false, message: 'Enter the value limit as an amount such as 40000, or leave it empty for no limit.' };
    await rpc('grant_authority', {
      p_insurer: checkedId(form.get('insurer')), p_user: checkedId(form.get('user')), p_action: action,
      p_max_vehicle_value: limit.value, p_note: String(form.get('note') ?? '').trim().slice(0, 500) || null
    });
    refresh();
    return { ok: true, message: 'Authority saved.' };
  } catch (error) { return fail(error); }
}

export async function revokeAuthority(form: FormData): Promise<ActionResult> {
  const ctx = await requireContext();
  if (ctx.demo) return { ok: false, message: 'The demo account is read-only.' };
  try {
    await rpc('revoke_authority', { p_grant: checkedId(form.get('grant')) });
    refresh();
    return { ok: true, message: 'Authority removed.' };
  } catch (error) { return fail(error); }
}
