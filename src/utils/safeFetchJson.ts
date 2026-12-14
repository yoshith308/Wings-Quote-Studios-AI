import { auth } from '../services/firebase';

export async function readJsonResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackError = 'Server returned an unexpected response'
): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  if (!rawText.trim()) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status})`);
    }
    return {} as T;
  }

  const looksLikeHtml = /^\s*</.test(rawText) || contentType.includes('text/html');
  if (looksLikeHtml) {
    throw new Error(
      res.status === 404
        ? `${fallbackError}: API endpoint not found (404). Make sure the server routes are deployed.`
        : `${fallbackError}: Server returned an HTML error page (HTTP ${res.status}).`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(`${fallbackError} (HTTP ${res.status}): ${rawText.slice(0, 140)}`);
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string; message?: string };
    throw new Error(errObj?.error || errObj?.message || `${fallbackError} (HTTP ${res.status})`);
  }

  return parsed as T;
}

/**
 * Transparently attaches the active Firebase ID token (`Authorization: Bearer <token>`)
 * to internal `/api/*` requests and performs 1 automatic forced token refresh retry on HTTP 401.
 */
export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const buildHeaders = async (forceRefresh: boolean): Promise<Headers> => {
    const headers = new Headers(init.headers || undefined);
    const currentUser = auth.currentUser;
    if (currentUser && !headers.has('Authorization')) {
      try {
        const token = await currentUser.getIdToken(forceRefresh);
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
      } catch {
        // Proceed without Bearer header if offline/unauthenticated
      }
    }
    return headers;
  };

  const firstHeaders = await buildHeaders(false);
  const firstRes = await fetch(input, { ...init, headers: firstHeaders });

  if (firstRes.status === 401 && auth.currentUser) {
    const retryHeaders = new Headers(init.headers || undefined);
    try {
      const freshToken = await auth.currentUser.getIdToken(true);
      if (freshToken) {
        retryHeaders.set('Authorization', `Bearer ${freshToken}`);
        return fetch(input, { ...init, headers: retryHeaders });
      }
    } catch {
      // Return original 401 response if token refresh failed
    }
  }

  return firstRes;
}

export async function authFetchJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  fallbackError = 'Server returned an unexpected response'
): Promise<T> {
  const res = await authFetch(input, init);
  return readJsonResponse<T>(res, fallbackError);
}
