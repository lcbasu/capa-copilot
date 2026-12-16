import type { Nonconformance, SignalScores, SimilarCase } from './types';
import { partNumber } from './text';

/** Signal weights from the approved plan (sum to 1). */
export const WEIGHTS = { part: 0.35, text: 0.35, supplier: 0.2, rootCause: 0.1 } as const;

/** Cases below this score are not shown. */
export const MIN_SCORE = 0.25;
export const DEFAULT_LIMIT = 3;

const STOPWORDS = new Set(
  (
    'a an and are as at be been but by for from has have in into is it its of on or per that the this to was were ' +
    'with within without after before during found part parts line lot supplier defect nonconformance issue ' +
    'measured observed detected reported than out over under not no all one two three our we'
  ).split(' '),
);

/** Light stemmer: enough to match "burrs"/"burr", "cracked"/"crack", "scratching"/"scratch". */
export function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('es') && /(ss|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOPWORDS.has(w))
    .map(stem);
}

/** Defect text for an NC: summary + defect line. Root cause and fix are excluded on purpose. */
export function defectText(nc: Nonconformance): string {
  return [nc.summary, nc.defect ?? ''].join(' ');
}

export type Vector = Map<string, number>;

export interface TfIdfModel {
  idf: Map<string, number>;
  vectorize(text: string): Vector;
}

/** Fit IDF over a document set (smoothed: ln((1+N)/(1+df)) + 1). */
export function fitTfIdf(docs: string[]): TfIdfModel {
  const df = new Map<string, number>();
  for (const doc of docs) for (const t of new Set(tokenize(doc))) df.set(t, (df.get(t) ?? 0) + 1);
  const n = docs.length;
  const idf = new Map<string, number>();
  for (const [t, d] of df) idf.set(t, Math.log((1 + n) / (1 + d)) + 1);
  const unseen = Math.log(1 + n) + 1;
  return {
    idf,
    vectorize(text: string): Vector {
      const tf = new Map<string, number>();
      for (const t of tokenize(text)) tf.set(t, (tf.get(t) ?? 0) + 1);
      const v: Vector = new Map();
      for (const [t, c] of tf) v.set(t, c * (idf.get(t) ?? unseen));
      return v;
    },
  };
}

export function cosine(a: Vector, b: Vector): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [t, x] of a) {
    na += x * x;
    const y = b.get(t);
    if (y) dot += x * y;
  }
  for (const y of b.values()) nb += y * y;
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

const norm = (s: string | undefined): string => (s ?? '').trim().toLowerCase();

export function partSignal(a: Nonconformance, b: Nonconformance): number {
  const pa = partNumber(a.part);
  if (pa && pa === partNumber(b.part)) return 1;
  if (norm(a.partFamily) && norm(a.partFamily) === norm(b.partFamily)) return 0.6;
  return 0;
}

export function supplierSignal(a: Nonconformance, b: Nonconformance): number {
  if (norm(a.supplierLot) && norm(a.supplierLot) === norm(b.supplierLot)) return 1;
  if (norm(a.supplier) && norm(a.supplier) === norm(b.supplier)) return 0.5;
  return 0;
}

export function rootCauseSignal(b: Nonconformance): number {
  return b.resolved && norm(b.rootCause) ? 1 : 0;
}

export function weightedScore(s: SignalScores): number {
  return WEIGHTS.part * s.part + WEIGHTS.text * s.text + WEIGHTS.supplier * s.supplier + WEIGHTS.rootCause * s.rootCause;
}

function reasonsFor(target: Nonconformance, other: Nonconformance, s: SignalScores): string[] {
  const r: string[] = [];
  if (s.part === 1) r.push(`same part ${partNumber(other.part)}`);
  else if (s.part > 0) r.push(`same part family (${other.partFamily})`);
  if (s.text >= 0.2) r.push(`similar defect words (${Math.round(s.text * 100)}%)`);
  if (s.supplier === 1) r.push(`same supplier lot ${other.supplierLot}`);
  else if (s.supplier > 0) r.push(`same supplier ${other.supplier}`);
  if (s.rootCause) r.push('closed with a recorded root cause');
  return r;
}

export interface FindOptions {
  limit?: number;
  minScore?: number;
}

/**
 * Rank past nonconformances by similarity to `target`.
 * Deterministic: ties break by key, so the same input always gives the same order.
 */
export function findSimilar(target: Nonconformance, corpus: Nonconformance[], opts: FindOptions = {}): SimilarCase[] {
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const minScore = opts.minScore ?? MIN_SCORE;
  const others = corpus.filter((c) => c.key !== target.key);
  const model = fitTfIdf([target, ...others].map(defectText));
  const tv = model.vectorize(defectText(target));
  const ranked = others.map((other): SimilarCase => {
    const signals: SignalScores = {
      part: partSignal(target, other),
      text: cosine(tv, model.vectorize(defectText(other))),
      supplier: supplierSignal(target, other),
      rootCause: rootCauseSignal(other),
    };
    const score = weightedScore(signals);
    const c: SimilarCase = {
      key: other.key,
      summary: other.summary,
      score,
      matchPercent: Math.round(score * 100),
      signals,
      reasons: reasonsFor(target, other, signals),
      resolved: other.resolved,
    };
    if (other.rootCause) c.rootCause = other.rootCause;
    if (other.correctiveAction) c.correctiveAction = other.correctiveAction;
    if (other.part) c.part = other.part;
    if (other.supplierLot) c.supplierLot = other.supplierLot;
    return c;
  });
  return ranked
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score || keyOrder(a.key, b.key))
    .slice(0, limit);
}

/** Order issue keys naturally: QUAL-9 before QUAL-10. */
export function keyOrder(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}
