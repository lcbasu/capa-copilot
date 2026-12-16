import type { Analysis, CapaAction, EightDSection, FishboneCategory, Nonconformance } from './types';
import { FISHBONE, isRelevant } from './fishbone';
import { capaActions } from './capa';

/** The nine 8D disciplines (Ford Global 8D, as used in IATF 16949 / AIAG CQI-20). */
export const EIGHT_D_SECTIONS: EightDSection[] = [
  { id: 'D0', title: 'Plan and emergency response' },
  { id: 'D1', title: 'Team' },
  { id: 'D2', title: 'Problem description (5W2H)' },
  { id: 'D3', title: 'Interim containment actions' },
  { id: 'D4', title: 'Root cause and escape point' },
  { id: 'D5', title: 'Permanent corrective actions' },
  { id: 'D6', title: 'Implement and verify corrective actions' },
  { id: 'D7', title: 'Prevent recurrence' },
  { id: 'D8', title: 'Recognize the team and close' },
];

export interface EightDReport {
  title: string;
  issueKey: string;
  /** Section id → storage-format XHTML body. */
  sections: { id: EightDSection['id']; title: string; body: string }[];
  actions: CapaAction[];
}

export interface EightDOptions {
  /** Browse URL of the Jira issue, linked from the page. */
  issueUrl?: string;
  /** Base URL of the Jira site for linking similar cases. */
  siteUrl?: string;
}

/** Escape text for Confluence storage format (XHTML). */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const p = (s: string): string => `<p>${esc(s)}</p>`;
const ul = (items: string[]): string => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
const table = (head: string[], rows: string[][]): string =>
  `<table><tbody><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
const tbd = '<em>To be completed by the team</em>';

function issueLink(key: string, opts: EightDOptions): string {
  return opts.siteUrl ? `<a href="${esc(`${opts.siteUrl}/browse/${key}`)}">${esc(key)}</a>` : esc(key);
}

/** Build a draft 8D report for an NC from its analysis. Pure and deterministic. */
export function buildEightD(nc: Nonconformance, analysis: Analysis, opts: EightDOptions = {}): EightDReport {
  const actions = capaActions(nc, analysis);
  const body: Record<EightDSection['id'], string> = {
    D0: [
      p(`Symptom: ${nc.summary}.`),
      p(`Severity ${analysis.containment.severity}. ${analysis.containment.headline}.`),
      p('An 8D is required: the problem is repeatable or customer-affecting and the root cause is not yet verified.'),
    ].join(''),
    D1: table(
      ['Role', 'Who', 'Responsibility'],
      [
        ['Champion', tbd, 'Owns resources and approves closure'],
        ['Team leader (quality engineer)', tbd, 'Runs the 8D and keeps this page current'],
        [`Production lead${nc.line ? `, ${esc(nc.line)}` : ''}`, tbd, 'Containment on the line, operator input'],
        ['Process / manufacturing engineer', tbd, 'Root cause analysis and corrective action'],
        ...(nc.supplier ? [[`Supplier quality engineer (${esc(nc.supplier)})`, tbd, 'Supplier containment and SCAR']] : []),
        ['Maintenance / tooling', tbd, 'Machine and tooling checks'],
      ],
    ),
    D2: table(
      ['5W2H', 'Answer'],
      [
        ['What (object and defect)', esc(`${nc.part ?? 'Part not recorded'}: ${nc.defect ?? nc.summary}`)],
        ['Where (line, process)', esc(nc.line ?? 'Not recorded')],
        ['When (first seen)', esc(nc.created ? nc.created.slice(0, 10) : 'Not recorded')],
        ['Who (found it)', esc([nc.reporter, nc.detectedAt].filter(Boolean).join(', ') || 'Not recorded')],
        ['Why it matters', esc(`Severity ${analysis.containment.severity}`)],
        ['How (detected)', esc(nc.detectedAt ?? 'Not recorded')],
        ['How many', esc(nc.quantity ?? 'Not recorded')],
      ],
    ) + p(`Supplier: ${nc.supplier ?? 'none recorded'}${nc.supplierLot ? `, lot ${nc.supplierLot}` : ''}. Jira: ${nc.key}.`),
    D3: `${ul(analysis.containment.actions.map((a) => a.text))}${p(
      `Due ${analysis.containment.dueAt ? analysis.containment.dueAt.replace('T', ' ').slice(0, 16) + ' UTC' : `within ${analysis.containment.dueHours} h`}. Record quantities sorted, found and scrapped.`,
    )}`,
    D4: d4(nc, analysis, opts),
    D5: d5(analysis, opts),
    D6: ul([
      'Implement the chosen corrective actions and record the date of the change (lot / serial cut-in).',
      `Verify effectiveness: zero repeats over 3 consecutive lots or 30 days${nc.part ? ` on ${nc.part}` : ''}.`,
      'Capability on the affected characteristic: Cpk at least 1.33.',
      'Remove containment only after verification is recorded.',
    ]),
    D7: ul([
      'Update the PFMEA (occurrence and detection ratings) and the control plan.',
      'Update work instructions and setup sheets; train affected operators.',
      `Read across: apply the fix to the ${nc.partFamily ?? 'same'} part family${nc.line ? ` and lines like ${nc.line}` : ''}.`,
      'Add the case to lessons learned so the next search finds it.',
    ]),
    D8: p('Recognize the team, confirm every action is closed and verified, and close the 8D with the champion’s sign-off.') + `<p>Closure date: ${tbd}</p>`,
  };
  return {
    title: `8D ${nc.key}: ${nc.summary}`.slice(0, 250),
    issueKey: nc.key,
    sections: EIGHT_D_SECTIONS.map((s) => ({ id: s.id, title: s.title, body: body[s.id] })),
    actions,
  };
}

function d4(nc: Nonconformance, analysis: Analysis, opts: EightDOptions): string {
  const parts: string[] = [];
  if (analysis.likelyRootCauses.length) {
    parts.push(p(`Likely root causes, ranked from ${analysis.likelyRootCauses.length} similar case(s). Verify before acting.`));
    parts.push(
      table(
        ['Rank', 'Fishbone category', 'Root cause in the similar case', 'From', 'Match'],
        analysis.likelyRootCauses.map((h, i) => [String(i + 1), esc(h.category), esc(h.cause), issueLink(h.fromKey, opts), `${h.matchPercent}%`]),
      ),
    );
  } else {
    parts.push(p('No similar closed case with a recorded root cause. Start from the 5 Whys and the fishbone below.'));
  }
  parts.push('<h3>5 Whys</h3>');
  const why1 = nc.defect ?? nc.summary;
  const top = analysis.likelyRootCauses[0];
  parts.push(
    table(
      ['Why', 'Answer'],
      [
        ['1. Why did the defect occur?', esc(why1)],
        ['2. Why?', top ? `<em>Hypothesis: ${esc(top.cause)}</em>` : tbd],
        ['3. Why?', tbd],
        ['4. Why?', tbd],
        ['5. Why? (root cause)', tbd],
      ],
    ),
  );
  parts.push('<h3>Fishbone (6M)</h3>');
  const byCat = new Map<FishboneCategory, string[]>();
  for (const h of analysis.likelyRootCauses) byCat.set(h.category, [...(byCat.get(h.category) ?? []), `${h.cause} (${h.fromKey})`]);
  parts.push(
    table(
      ['Category', 'Candidate causes'],
      FISHBONE.map(({ category }) => [esc(category), byCat.has(category) ? esc(byCat.get(category)!.join('; ')) : tbd]),
    ),
  );
  parts.push('<h3>Escape point</h3>');
  parts.push(p(`Where should this have been caught, and why was it not? Detected at: ${nc.detectedAt ?? 'not recorded'}.`));
  return parts.join('');
}

function d5(analysis: Analysis, opts: EightDOptions): string {
  const fixes = analysis.matches.filter((m) => m.correctiveAction && isRelevant(m));
  const rows = fixes.map((m) => [esc(m.correctiveAction!), issueLink(m.key, opts), `${m.matchPercent}%`, tbd, tbd]);
  return (
    (rows.length
      ? table(['Proposed corrective action', 'Proven on', 'Match', 'Owner', 'Due'], rows)
      : p('No proven fix in similar cases. Define an action that removes the verified root cause; prefer error-proofing (poka-yoke) over added inspection.')) +
    p('Use “Create CAPA tasks” in the Jira panel to turn these into tracked sub-tasks.')
  );
}

/** Render the report as one Confluence storage-format page body. */
export function renderEightDStorage(report: EightDReport, opts: EightDOptions = {}): string {
  const header = `<p><strong>Draft generated by CAPA Copilot</strong> from ${opts.issueUrl ? `<a href="${esc(opts.issueUrl)}">${esc(report.issueKey)}</a>` : esc(report.issueKey)}. Review every section before approval.</p>`;
  const sections = report.sections.map((s) => `<h2>${esc(s.id)} ${esc(s.title)}</h2>${s.body}`).join('');
  return header + sections;
}
