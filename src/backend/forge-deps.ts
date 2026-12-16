import api from '@forge/api';
import { kvs } from '@forge/kvs';
import type { Api, Deps, Store } from './deps';

export const kvsStore: Store = {
  async get<T>(key: string) {
    return (await kvs.get<T>(key)) ?? undefined;
  },
  async set<T>(key: string, value: T) {
    await kvs.set(key, value);
  },
  async delete(key: string) {
    await kvs.delete(key);
  },
};

const log = (msg: string, data?: Record<string, unknown>): void => {
  console.log(`[capa-copilot] ${msg}`, data ? JSON.stringify(data) : '');
};

export function userDeps(): Deps {
  return { user: api.asUser() as unknown as Api, app: api.asApp() as unknown as Api, store: kvsStore, now: () => new Date(), log };
}

export function appDeps(): Deps {
  return { app: api.asApp() as unknown as Api, store: kvsStore, now: () => new Date(), log };
}
