/** Domain types for CAPA Copilot. Plain TypeScript: no Forge imports in src/core. */

export type Severity = 'Critical' | 'Major' | 'Minor';

/** A nonconformance (NC) as read from a Jira issue and its structured description. */
export interface Nonconformance {
  key: string;
  summary: string;
  /** Free text of the description (all lines, including the structured ones). */
  description: string;
  part?: string;
  partFamily?: string;
  line?: string;
  supplier?: string;
  supplierLot?: string;
  severity?: Severity;
  quantity?: string;
  detectedAt?: string;
  defect?: string;
  rootCause?: string;
  correctiveAction?: string;
  /** True when the issue has a resolution (closed). */
  resolved: boolean;
  /** ISO timestamp the issue was created. */
  created?: string;
  /** ISO timestamp the issue was resolved. */
  resolvedAt?: string;
  status?: string;
  reporter?: string;
}

export interface SignalScores {
  /** 1 same part number, 0.6 same family, 0 otherwise. */
  part: number;
  /** TF-IDF cosine similarity of defect words, 0..1. */
  text: number;
  /** 1 same supplier lot, 0.5 same supplier, 0 otherwise. */
  supplier: number;
  /** 1 if resolved with a recorded root cause. */
  rootCause: number;
}

export interface SimilarCase {
  key: string;
  summary: string;
  /** Weighted score 0..1. */
  score: number;
  /** Rounded percentage shown to users. */
  matchPercent: number;
  signals: SignalScores;
  /** Plain-language reasons, e.g. "same part H-220". */
  reasons: string[];
  rootCause?: string;
  correctiveAction?: string;
  resolved: boolean;
  part?: string;
  supplierLot?: string;
}

export interface ContainmentAction {
  id: string;
  text: string;
}

export interface ContainmentPlan {
  severity: Severity;
  dueHours: number;
  /** ISO timestamp containment is due (created + dueHours). */
  dueAt?: string;
  /** Short headline, e.g. "Containment due in 24 h: quarantine lot L-0912, 100% inspect WIP". */
  headline: string;
  actions: ContainmentAction[];
}

export interface Analysis {
  issueKey: string;
  computedAt: string;
  corpusSize: number;
  matches: SimilarCase[];
  containment: ContainmentPlan;
  /** Root-cause hypotheses grouped by fishbone category, from similar cases. */
  likelyRootCauses: RootCauseHypothesis[];
}

export type FishboneCategory = 'Machine' | 'Method' | 'Material' | 'Measurement' | 'Man' | 'Environment';

export interface RootCauseHypothesis {
  category: FishboneCategory;
  cause: string;
  fromKey: string;
  matchPercent: number;
}

export interface CapaAction {
  /** 8D discipline the action belongs to. */
  discipline: 'D3' | 'D4' | 'D5' | 'D6' | 'D7';
  type: 'Containment' | 'Root cause' | 'Corrective' | 'Verification' | 'Prevention';
  summary: string;
  detail: string;
  /** Days from now the action is due. */
  dueInDays: number;
}

export interface EightDSection {
  id: 'D0' | 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6' | 'D7' | 'D8';
  title: string;
}

export interface SupplierHistory {
  supplier?: string;
  supplierLot?: string;
  total: number;
  open: number;
  closed: number;
  issues: { key: string; summary: string; resolved: boolean; supplierLot?: string; rootCause?: string }[];
  recommendation: string;
}
