'use client';
import { useAction } from './useAction';
import { setClaimDetails } from '@/app/(app)/claim-actions';
import { causes, liabilities } from '@/lib/claims-bordereau';

export function ClaimDetailsForm({ id, cause, liability }: { id: string; cause: string | null; liability: string | null }) {
  const { pending, result, onSubmit } = useAction(setClaimDetails, false);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        <label>Cause of loss<select name="cause" defaultValue={cause ?? ''}><option value="">Not coded yet</option>{Object.entries(causes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Liability<select name="liability" defaultValue={liability ?? ''}><option value="">Not set</option>{Object.entries(liabilities).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <p className="subtext">Used in the claims bordereau and loss reporting. Insurer side only: the customer and driver never see it.</p>
      <div className="actions"><button className="primary" disabled={pending}>{pending ? 'Saving…' : 'Save coding'}</button></div>
      <div role="status" aria-live="polite" className={result?.ok === false ? 'form-error' : 'form-note'}>{result?.message}</div>
    </form>
  );
}
