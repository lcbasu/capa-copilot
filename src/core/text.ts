import type { Nonconformance, Severity } from './types';

/**
 * Structured description template. Each field is one "Label: value" line in the
 * Jira description, so no admin-only custom fields are needed.
 */
export const FIELD_LABELS = {
  part: 'Part',
  partFamily: 'Part family',
  line: 'Line',
  supplier: 'Supplier',
  supplierLot: 'Supplier lot',
  severity: 'Severity',
  quantity: 'Quantity affected',
  detectedAt: 'Detected at',
  defect: 'Defect',
  rootCause: 'Root cause',
  correctiveAction: 'Corrective action',
} as const;

export type StructuredField = keyof typeof FIELD_LABELS;
export type StructuredFields = Partial<Record<StructuredField, string>>;

const LABEL_TO_FIELD: Record<string, StructuredField> = Object.fromEntries(
  (Object.entries(FIELD_LABELS) as [StructuredField, string][]).map(([field, label]) => [label.toLowerCase(), field]),
);

/** Parse "Label: value" lines (case-insensitive labels, optional bullets/bold). */
export function parseStructuredFields(text: string): StructuredFields {
  const out: StructuredFields = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^[\s*\-•]+/, '').replace(/\*\*/g, '');
    const m = /^([A-Za-z ]{2,30}?)\s*:\s*(.+)$/.exec(line);
    if (!m) continue;
    const field = LABEL_TO_FIELD[m[1]!.trim().toLowerCase()];
    if (field && out[field] === undefined) out[field] = m[2]!.trim();
  }
  return out;
}

export function parseSeverity(value: string | undefined): Severity | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  if (v.startsWith('crit')) return 'Critical';
  if (v.startsWith('maj')) return 'Major';
  if (v.startsWith('min')) return 'Minor';
  return undefined;
}

/** Derive a part family from a part string like "H-220 Housing" when not given. */
export function inferPartFamily(part: string | undefined): string | undefined {
  if (!part) return undefined;
  const words = part.split(/\s+/).filter((w) => /^[A-Za-z]{3,}$/.test(w));
  return words.length ? words[words.length - 1] : undefined;
}

/** Part number token, e.g. "H-220" from "H-220 Housing". */
export function partNumber(part: string | undefined): string | undefined {
  if (!part) return undefined;
  const m = /[A-Za-z]{1,4}-?\d{2,5}[A-Za-z]?/.exec(part);
  return (m ? m[0] : part).toUpperCase();
}

export interface RawIssue {
  key: string;
  summary: string;
  descriptionText: string;
  resolved: boolean;
  created?: string;
  resolvedAt?: string;
  status?: string;
  reporter?: string;
}

/** Build a Nonconformance from a raw issue (summary + description text). */
export function toNonconformance(issue: RawIssue): Nonconformance {
  const f = parseStructuredFields(issue.descriptionText);
  const nc: Nonconformance = {
    key: issue.key,
    summary: issue.summary,
    description: issue.descriptionText,
    resolved: issue.resolved,
  };
  if (f.part) nc.part = f.part;
  const family = f.partFamily ?? inferPartFamily(f.part);
  if (family) nc.partFamily = family;
  if (f.line) nc.line = f.line;
  if (f.supplier) nc.supplier = f.supplier;
  if (f.supplierLot) nc.supplierLot = f.supplierLot;
  const sev = parseSeverity(f.severity);
  if (sev) nc.severity = sev;
  if (f.quantity) nc.quantity = f.quantity;
  if (f.detectedAt) nc.detectedAt = f.detectedAt;
  if (f.defect) nc.defect = f.defect;
  if (f.rootCause) nc.rootCause = f.rootCause;
  if (f.correctiveAction) nc.correctiveAction = f.correctiveAction;
  if (issue.created) nc.created = issue.created;
  if (issue.resolvedAt) nc.resolvedAt = issue.resolvedAt;
  if (issue.status) nc.status = issue.status;
  if (issue.reporter) nc.reporter = issue.reporter;
  return nc;
}

/** Render structured fields back to description lines (used by the sample loader). */
export function renderStructuredFields(fields: StructuredFields): string[] {
  return (Object.keys(FIELD_LABELS) as StructuredField[])
    .filter((k) => fields[k])
    .map((k) => `${FIELD_LABELS[k]}: ${fields[k]}`);
}
