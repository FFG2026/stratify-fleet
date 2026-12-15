'use client';
import { useAction } from './useAction';
import { setClaimCost } from '@/app/(app)/claim-actions';

export function ClaimCostForm({ id, paid, reserve, recoveries = 0, salvage = 0, excess = 0 }: { id: string; paid: number; reserve: number; recoveries?: number; salvage?: number; excess?: number }) {
  const { pending, result, onSubmit } = useAction(setClaimCost, false);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        <label>Paid so far (£)<input name="paid" inputMode="decimal" defaultValue={paid ? String(paid) : ''} placeholder="0" autoComplete="off" /></label>
        <label>Reserve still to pay (£)<input name="reserve" inputMode="decimal" defaultValue={reserve ? String(reserve) : ''} placeholder="0" autoComplete="off" /></label>
        <label>Recovered so far (£)<input name="recoveries" inputMode="decimal" defaultValue={recoveries ? String(recoveries) : ''} placeholder="0" autoComplete="off" /></label>
        <label>Salvage so far (£)<input name="salvage" inputMode="decimal" defaultValue={salvage ? String(salvage) : ''} placeholder="0" autoComplete="off" /></label>
        <label>Policyholder excess (£)<input name="excess" inputMode="decimal" defaultValue={excess ? String(excess) : ''} placeholder="0" autoComplete="off" /></label>
        <label>Note (optional)<input name="note" maxLength={500} autoComplete="off" /></label>
      </div>
      <p className="subtext">Incurred cost is paid plus reserve; net incurred also takes off recoveries (for example from a third-party insurer) and salvage. Enter figures to date, not this month&rsquo;s change. Each save is kept as history: the latest figures feed the burn rate, and the claims bordereau works out each month&rsquo;s movement from it. The customer never sees these.</p>
      <div className="actions"><button className="primary" disabled={pending}>{pending ? 'Saving…' : 'Save claim cost'}</button></div>
      <div role="status" aria-live="polite" className={result?.ok === false ? 'form-error' : 'form-note'}>{result?.message}</div>
    </form>
  );
}
