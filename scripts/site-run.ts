/**
 * Run the backend services against a real Atlassian site over REST, without deploying.
 * Same code paths as the Forge functions; only the transport (API token instead of Forge
 * asUser/asApp) and the store (a local JSON file instead of KVS) differ.
 *
 *   set -a; . ./.env; set +a
 *   npx tsx scripts/site-run.ts <site> load | analyze <key...> | open | draft8d <key> | capa <key> | trigger <key> | supplier <lot>
 *
 * Needs FORGE_EMAIL and FORGE_API_TOKEN in the environment. Never prints the token.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Route } from '@forge/api';
import type { Api, Deps, RequestInitLike, Store } from '../src/backend/deps';
import { loadAllSampleData } from '../src/backend/loader';
import { getAnalysis } from '../src/backend/analysis-service';
import { createCapaTasks, draftEightD, supplierHistoryFor } from '../src/backend/capa-service';
import { handleIssueCreated } from '../src/backend/trigger';
import { searchIssues } from '../src/backend/jira';
import { getConfig } from '../src/backend/config';

const [site, cmd, ...args] = process.argv.slice(2);
if (!site || !cmd) throw new Error('usage: site-run.ts <site> <command> [args]');
const base = `https://${site.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
const email = process.env.FORGE_EMAIL;
const token = process.env.FORGE_API_TOKEN;
if (!email || !token) throw new Error('FORGE_EMAIL and FORGE_API_TOKEN must be set');
const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;

const restApi: Api = {
  requestJira: (r: Route, init?: RequestInitLike) => call(r, init),
  requestConfluence: (r: Route, init?: RequestInitLike) => call(r, init),
};
async function call(r: Route, init: RequestInitLike = {}) {
  const res = await fetch(`${base}${r.value}`, { method: init.method ?? 'GET', headers: { ...(init.headers ?? {}), Authorization: auth }, ...(init.body ? { body: init.body } : {}) });
  return res;
}

const storeFile = path.resolve('.forge-local', `${site}.store.json`);
function fileStore(): Store {
  const read = (): Record<string, unknown> => (fs.existsSync(storeFile) ? JSON.parse(fs.readFileSync(storeFile, 'utf8')) : {});
  const write = (d: Record<string, unknown>) => {
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    fs.writeFileSync(storeFile, JSON.stringify(d, null, 2));
  };
  return {
    async get<T>(k: string) {
      return read()[k] as T | undefined;
    },
    async set<T>(k: string, v: T) {
      write({ ...read(), [k]: v });
    },
    async delete(k: string) {
      const d = read();
      delete d[k];
      write(d);
    },
  };
}

const log = (msg: string, data?: Record<string, unknown>) => console.log(`[capa-copilot] ${msg}`, data ? JSON.stringify(data) : '');
const store = fileStore();
const deps: Deps = { user: restApi, app: restApi, store, now: () => new Date(), log };

async function main() {
  switch (cmd) {
    case 'load': {
      // Same steps the admin page runs, one call per step; each step is timed against the 25 s limit.
      let t = Date.now();
      const last = await loadAllSampleData(deps, { projectKey: args[0] ?? 'QUAL', siteUrl: base }, (s) => {
        console.log(`step ${s.phase.padEnd(7)} ${String(Date.now() - t).padStart(6)} ms  ${s.message}  (${s.progress.present}/${s.progress.total} present, ${s.progress.closed}/${s.progress.toClose} closed)`);
        t = Date.now();
      });
      console.log(JSON.stringify(last.result, null, 2));
      break;
    }
    case 'open': {
      const { projectKey } = await getConfig(store);
      const issues = await searchIssues(restApi, `project = "${projectKey}" AND labels = "nonconformance" AND statusCategory != Done ORDER BY key ASC`, ['summary'], 50);
      for (const i of issues) await analyzeOne(i.key);
      break;
    }
    case 'analyze':
      for (const k of args) await analyzeOne(k);
      break;
    case 'draft8d':
      console.log(JSON.stringify(await draftEightD(deps, args[0]!, base), null, 2));
      break;
    case 'capa':
      console.log(JSON.stringify(await createCapaTasks(deps, args[0]!), null, 2));
      break;
    case 'trigger':
      console.log('outcome:', await handleIssueCreated({ ...deps, user: undefined } as Deps, { issue: { key: args[0]! } }));
      break;
    case 'supplier':
      console.log(JSON.stringify(await supplierHistoryFor(deps, { supplierLot: args[0]! }), null, 2));
      break;
    default:
      throw new Error(`unknown command ${cmd}`);
  }
}

async function analyzeOne(key: string) {
  const t = Date.now();
  const v = await getAnalysis(deps, key);
  const ms = Date.now() - t;
  if (!v.analysis) return console.log(key, 'not applicable');
  console.log(`${key} "${v.nc?.summary}" (${ms} ms, ${v.cached ? 'cached' : 'computed'}, searched ${v.analysis.corpusSize})`);
  for (const m of v.analysis.matches) console.log(`   ${m.matchPercent}%  ${m.key}  ${m.summary}  | root cause: ${m.rootCause ?? '-'}`);
  console.log(`   ${v.analysis.containment.headline}`);
}

main().catch((e) => {
  console.error('ERROR', e instanceof Error ? e.message.replace(/ATATT[\w=+/-]*/g, '***') : e);
  process.exit(1);
});
