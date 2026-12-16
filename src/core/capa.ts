import type { Analysis, CapaAction, Nonconformance } from './types';
import { isRelevant } from './fishbone';

/** CAPA tasks for an NC, built from its analysis. Due days follow the 8D cadence. */
export function capaActions(nc: Nonconformance, analysis: Analysis): CapaAction[] {
  const actions: CapaAction[] = [];
  const c = analysis.containment;
  actions.push({
    discipline: 'D3',
    type: 'Containment',
    summary: `Containment: ${c.actions[0]?.text ?? 'quarantine suspect material'}`,
    detail: c.actions.map((a) => `- ${a.text}`).join('\n'),
    dueInDays: Math.max(1, Math.ceil(c.dueHours / 24)),
  });
  const top = analysis.likelyRootCauses[0];
  actions.push({
    discipline: 'D4',
    type: 'Root cause',
    summary: top ? `Verify root cause: ${top.category.toLowerCase()} (${truncate(top.cause, 60)})` : 'Find and verify the root cause (5 Whys + fishbone)',
    detail: [
      'Run 5 Whys and a fishbone (6M) review with the team; confirm the cause by turning it on and off.',
      ...analysis.likelyRootCauses.map((h) => `- Hypothesis from ${h.fromKey} (${h.matchPercent}% match), ${h.category}: ${h.cause}`),
      'Also record the escape point: why inspection did not catch it.',
    ].join('\n'),
    dueInDays: 7,
  });
  const fixes = uniqueBy(
    analysis.matches.filter((m) => m.correctiveAction && isRelevant(m)),
    (m) => m.correctiveAction!.toLowerCase(),
  ).slice(0, 2);
  if (fixes.length === 0) {
    actions.push({ discipline: 'D5', type: 'Corrective', summary: 'Define the permanent corrective action', detail: 'Choose a corrective action that removes the verified root cause; prefer error-proofing over inspection.', dueInDays: 14 });
  }
  for (const m of fixes) {
    actions.push({
      discipline: 'D5',
      type: 'Corrective',
      summary: `Corrective action: ${truncate(m.correctiveAction!, 80)}`,
      detail: `Proven on ${m.key} (${m.matchPercent}% match). Confirm it addresses the verified root cause for ${nc.key} before rollout.`,
      dueInDays: 14,
    });
  }
  actions.push({
    discipline: 'D6',
    type: 'Verification',
    summary: 'Verify effectiveness of the corrective action',
    detail: `Zero repeats over 3 consecutive lots or 30 days${nc.part ? ` on ${nc.part}` : ''}; capability (Cpk) at least 1.33 on the affected characteristic.`,
    dueInDays: 30,
  });
  actions.push({
    discipline: 'D7',
    type: 'Prevention',
    summary: 'Prevent recurrence: update PFMEA, control plan and work instructions',
    detail: `Update the PFMEA and control plan${nc.partFamily ? `; apply the fix across the ${nc.partFamily} family` : ''}${nc.line ? ` and lines like ${nc.line}` : ''}; share as a lesson learned.`,
    dueInDays: 45,
  });
  return actions;
}

export function truncate(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

function uniqueBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((t) => {
    const k = key(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
