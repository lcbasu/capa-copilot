import { invoke } from '@forge/bridge';

export type Err = { error: string };
export const isErr = (x: unknown): x is Err => typeof x === 'object' && x !== null && 'error' in x;

/** Typed resolver call. Resolvers return either data or { error }. */
export async function call<T>(name: string, payload?: Record<string, unknown>): Promise<T | Err> {
  return (await invoke(name, payload)) as T | Err;
}
