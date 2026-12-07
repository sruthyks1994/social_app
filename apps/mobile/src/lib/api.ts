import { API_PREFIX } from './config';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Tokens = { accessToken: string; refreshToken: string };

type TokenStore = {
  get: () => Tokens | null;
  set: (t: Tokens | null) => void;
};

let tokenStore: TokenStore = {
  get: () => null,
  set: () => undefined,
};

let refreshInflight: Promise<Tokens | null> | null = null;

export function bindTokenStore(store: TokenStore) {
  tokenStore = store;
}

async function refreshTokens(): Promise<Tokens | null> {
  const cur = tokenStore.get();
  if (!cur?.refreshToken) return null;
  if (!refreshInflight) {
    refreshInflight = (async () => {
      try {
        const res = await fetch(`${API_PREFIX}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ refreshToken: cur.refreshToken }),
        });
        if (!res.ok) {
          tokenStore.set(null);
          return null;
        }
        const data = (await res.json()) as Tokens;
        tokenStore.set({ accessToken: data.accessToken, refreshToken: data.refreshToken });
        return data;
      } catch {
        return null;
      } finally {
        refreshInflight = null;
      }
    })();
  }
  return refreshInflight;
}

export async function api<T>(
  path: string,
  init: RequestInit & { auth?: boolean; json?: unknown } = {},
): Promise<T> {
  const { auth = true, json, headers: extraHeaders, ...rest } = init;
  const headers = new Headers(extraHeaders);
  headers.set('Accept', 'application/json');
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (auth) {
    const t = tokenStore.get();
    if (t?.accessToken) headers.set('Authorization', `Bearer ${t.accessToken}`);
  }

  const doFetch = () =>
    fetch(`${API_PREFIX}${path}`, {
      ...rest,
      headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });

  let res = await doFetch();
  if (res.status === 401 && auth) {
    const next = await refreshTokens();
    if (next) {
      headers.set('Authorization', `Bearer ${next.accessToken}`);
      res = await doFetch();
    }
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!res.ok) {
    const msg =
      typeof body === 'object' && body && 'message' in body
        ? String((body as { message: unknown }).message)
        : `Request failed (${res.status})`;
    throw new ApiError(Array.isArray(msg) ? msg.join(', ') : msg, res.status, body);
  }
  return body as T;
}

export function clientMsgId() {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
