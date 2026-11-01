import { DemoApi } from '../demo/demoApi';
import { LiveApi } from './live';
import type { Api } from './types';

const SERVER_KEY = 'hrms.apiBase';

/** Server URL: build-time VITE_API_BASE wins, then one saved on the sign-in screen. */
export function configuredServer(): string {
  const fromBuild = (import.meta.env.VITE_API_BASE as string | undefined)?.trim();
  if (fromBuild) return fromBuild;
  try { return localStorage.getItem(SERVER_KEY)?.trim() ?? ''; } catch { return ''; }
}

export function saveServer(url: string) {
  try {
    if (url.trim()) localStorage.setItem(SERVER_KEY, url.trim());
    else localStorage.removeItem(SERVER_KEY);
  } catch { /* ignore */ }
}

export const serverLockedByBuild = Boolean((import.meta.env.VITE_API_BASE as string | undefined)?.trim());

export function createApi(onUnauthorized: () => void): Api {
  const server = configuredServer();
  return server ? new LiveApi(server, onUnauthorized) : new DemoApi();
}

export * from './types';
