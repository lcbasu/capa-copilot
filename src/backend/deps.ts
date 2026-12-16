/** Ports the backend services depend on, so they can be tested without Forge. */
import type { Route } from '@forge/api';

export interface ApiResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export interface RequestInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** Subset of api.asUser() / api.asApp() we use. */
export interface Api {
  requestJira(path: Route, init?: RequestInitLike): Promise<ApiResponse>;
  requestConfluence(path: Route, init?: RequestInitLike): Promise<ApiResponse>;
}

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Deps {
  /** Acting as the signed-in user (respects their permissions). Absent in triggers. */
  user?: Api;
  /** Acting as the app. */
  app: Api;
  store: Store;
  now: () => Date;
  log?: (msg: string, data?: Record<string, unknown>) => void;
}

export class AppError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

/** Parse a JSON response or throw an AppError with Atlassian's error text. */
export async function expectJson<T>(res: ApiResponse, what: string): Promise<T> {
  if (res.ok) return (res.status === 204 ? {} : await res.json()) as T;
  let detail = '';
  try {
    detail = (await res.text()).slice(0, 500);
  } catch {
    /* ignore */
  }
  throw new AppError(`${what} failed (HTTP ${res.status})${detail ? `: ${detail}` : ''}`, res.status);
}
