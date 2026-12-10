/**
 * Safely reads a fetch Response expected to contain JSON.
 * Verifies both JSON content-type and HTTP ok status so proxy/HTML error pages
 * produce a clean user-facing error message instead of a raw JSON SyntaxError.
 */
export async function readJsonResponse<T = Record<string, unknown>>(
  resp: Response,
  fallbackError = 'Server request failed. Please try again.'
): Promise<T> {
  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json') || contentType.includes('+json');

  if (!isJson) {
    const snippet = (await resp.text().catch(() => '')).trim().slice(0, 140);
    if (!resp.ok) {
      throw new Error(
        `${fallbackError} (HTTP ${resp.status}${snippet && !snippet.startsWith('<') ? `: ${snippet}` : ''})`
      );
    }
    throw new Error(`${fallbackError} (Unexpected non-JSON response from server)`);
  }

  let data: unknown;
  try {
    data = await resp.json();
  } catch {
    throw new Error(`${fallbackError} (Invalid JSON payload)`);
  }

  if (!resp.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `${fallbackError} (HTTP ${resp.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}
