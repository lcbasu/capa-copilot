import type { ContainmentAction, ContainmentPlan, Nonconformance, Severity } from './types';

/** Hours to put containment in place, by severity (common automotive / IATF practice: 24 h for major). */
export const CONTAINMENT_HOURS: Record<Severity, number> = { Critical: 4, Major: 24, Minor: 72 };

export function containmentPlan(nc: Nonconformance): ContainmentPlan {
  const severity: Severity = nc.severity ?? 'Major';
  const dueHours = CONTAINMENT_HOURS[severity];
  const actions: ContainmentAction[] = [];
  const add = (id: string, text: string): void => {
    actions.push({ id, text });
  };

  if (severity === 'Critical') add('stop', `Stop and hold production${nc.line ? ` on ${nc.line}` : ''} until containment is verified`);
  if (nc.supplierLot) add('quarantine', `Quarantine supplier lot ${nc.supplierLot}${nc.supplier ? ` (${nc.supplier})` : ''} and tag it on hold`);
  else add('quarantine', 'Quarantine suspect material and tag it on hold');
  add('inspect-wip', `100% inspect WIP${nc.part ? ` for ${nc.part}` : ''}`);
  if (severity !== 'Minor') add('finished-goods', 'Sort finished goods and stock in the warehouse; record quantities found');
  if (severity === 'Critical') add('customer', 'Notify the customer and check parts in transit or at the customer site');
  if (nc.supplierLot || nc.supplier) add('supplier', `Notify ${nc.supplier ?? 'the supplier'} and request their containment for the same lot`);
  add('verify', 'Verify containment works: first-off inspection of the next production run, recorded');

  const head: string[] = [];
  if (severity === 'Critical') head.push(`stop ${nc.line ?? 'the line'}`);
  head.push(nc.supplierLot ? `quarantine lot ${nc.supplierLot}` : 'quarantine suspect material');
  if (head.length < 2) head.push('100% inspect WIP');
  const headline = `Containment due in ${dueHours} h: ${head.join(', ')}`;
  const plan: ContainmentPlan = { severity, dueHours, headline, actions };
  if (nc.created) {
    const t = Date.parse(nc.created);
    if (!Number.isNaN(t)) plan.dueAt = new Date(t + dueHours * 3600_000).toISOString();
  }
  return plan;
}
