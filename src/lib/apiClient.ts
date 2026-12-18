const WORKSPACE_STORAGE_KEY = 'ak_telehup_workspace_id';

let inMemorySessionToken: string | null = null;
let activeWorkspaceId =
  typeof window !== 'undefined' ? window.localStorage.getItem(WORKSPACE_STORAGE_KEY) || 'ws-default' : 'ws-default';
let interceptorInstalled = false;
let authRequiredListener: (() => void) | null = null;
let cachedNativeFetch: typeof window.fetch | null = null;

function getNativeFetch(): typeof window.fetch {
  if (!cachedNativeFetch && typeof window !== 'undefined') {
    cachedNativeFetch = window.fetch.bind(window);
  }
  return cachedNativeFetch || fetch;
}

export function getActiveWorkspaceId(): string {
  return activeWorkspaceId;
}

export function setActiveWorkspaceId(wsId: string): void {
  activeWorkspaceId = wsId || 'ws-default';
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, activeWorkspaceId);
  }
}

export function getInMemorySessionToken(): string | null {
  return inMemorySessionToken;
}

export function setInMemorySessionToken(token: string | null): void {
  inMemorySessionToken = token && token.trim() ? token.trim() : null;
}

export function setOnAuthRequiredListener(fn: (() => void) | null): void {
  authRequiredListener = fn;
}

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const nativeFetch = getNativeFetch();
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const isApiCall = urlStr.startsWith('/api/');
  if (!isApiCall) {
    return nativeFetch(input, init);
  }

  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  if (!headers.has('X-Workspace-Id')) {
    headers.set('X-Workspace-Id', activeWorkspaceId);
  }
  if (inMemorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }

  const res = await nativeFetch(input, { ...init, headers });
  if (res.status === 401 && !urlStr.startsWith('/api/platform/auth/login')) {
    try {
      const cloned = await res.clone().json();
      if (cloned?.authRequired) {
        authRequiredListener?.();
      }
    } catch {
      // ignore JSON parse issues
    }
  }
  return res;
}

export function installApiFetchInterceptor(): void {
  if (interceptorInstalled || typeof window === 'undefined') return;
  interceptorInstalled = true;
  getNativeFetch();

  try {
    const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (ownDesc && ownDesc.configurable === false) {
      return;
    }
    Object.defineProperty(window, 'fetch', {
      configurable: true,
      writable: true,
      value: apiFetch,
    });
  } catch {
    // Host environment locked window.fetch (e.g., proxy getter-only non-configurable);
    // explicit apiFetch callers continue to attach workspace and auth headers safely.
  }
}
