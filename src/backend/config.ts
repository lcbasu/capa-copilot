import type { Store } from './deps';

export interface AppConfig {
  projectKey: string;
  spaceId?: string;
  spaceKey?: string;
  siteUrl?: string;
}

export const DEFAULT_PROJECT_KEY = 'QUAL';
const CONFIG_KEY = 'config:v1';

export async function getConfig(store: Store): Promise<AppConfig> {
  return (await store.get<AppConfig>(CONFIG_KEY)) ?? { projectKey: DEFAULT_PROJECT_KEY };
}

export async function saveConfig(store: Store, config: AppConfig): Promise<void> {
  await store.set(CONFIG_KEY, config);
}

/** Jira project keys: 2–10 uppercase letters/digits starting with a letter. */
export function validProjectKey(key: string): boolean {
  return /^[A-Z][A-Z0-9]{1,9}$/.test(key);
}
