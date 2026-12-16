import type { Nonconformance, SupplierHistory } from './types';
import { keyOrder } from './similarity';

const norm = (s: string | undefined): string => (s ?? '').trim().toLowerCase();

/** Every NC for a supplier lot (or supplier), newest key first, with a SCAR recommendation. */
export function supplierHistory(corpus: Nonconformance[], query: { supplier?: string; supplierLot?: string; excludeKey?: string }): SupplierHistory {
  const lot = norm(query.supplierLot);
  const sup = norm(query.supplier);
  const hits = corpus
    .filter((nc) => nc.key !== query.excludeKey)
    .filter((nc) => (lot ? norm(nc.supplierLot) === lot : false) || (!lot && sup ? norm(nc.supplier) === sup : false))
    .sort((a, b) => keyOrder(b.key, a.key));
  const open = hits.filter((h) => !h.resolved).length;
  const subject = query.supplierLot ? `lot ${query.supplierLot}` : query.supplier ? `supplier ${query.supplier}` : 'this supplier';
  let recommendation: string;
  if (!lot && !sup) recommendation = 'No supplier or lot recorded on this nonconformance.';
  else if (hits.length === 0) recommendation = `No other nonconformances found for ${subject}.`;
  else if (hits.length >= 2 || open > 0)
    recommendation = `Repeat problems on ${subject}: issue a supplier corrective action request (SCAR) and tighten incoming inspection until it closes.`;
  else recommendation = `One earlier nonconformance on ${subject}: check whether its corrective action held.`;
  const out: SupplierHistory = {
    total: hits.length,
    open,
    closed: hits.length - open,
    issues: hits.map((h) => {
      const i: SupplierHistory['issues'][number] = { key: h.key, summary: h.summary, resolved: h.resolved };
      if (h.supplierLot) i.supplierLot = h.supplierLot;
      if (h.rootCause) i.rootCause = h.rootCause;
      return i;
    }),
    recommendation,
  };
  if (query.supplier) out.supplier = query.supplier;
  if (query.supplierLot) out.supplierLot = query.supplierLot;
  return out;
}
