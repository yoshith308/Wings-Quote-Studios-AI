/**
 * Protects the app from third-party browser extension injection errors
 * (e.g. VPN/proxy/ad-blocker extensions attempting `window.fetch = ...`
 * in environments where `window.fetch` is defined with a getter-only descriptor).
 */

const EXTENSION_SCHEME_RE = /(?:chrome|moz|safari|edge|opera)-extension:\/\//i;
const FETCH_GETTER_ONLY_RE = /Cannot set property fetch of #<Window> which has only a getter/i;

export interface ErrorSignalLike {
  filename?: string;
  message?: string;
  stack?: string;
}

/**
 * Returns true ONLY for errors strictly originating from third-party browser extensions
 * or extension attempts to overwrite a getter-only `window.fetch`.
 * Genuine application errors always return false so they are never hidden.
 */
export function isThirdPartyExtensionError(signal: ErrorSignalLike): boolean {
  const filename = String(signal.filename || '');
  const message = String(signal.message || '');
  const stack = String(signal.stack || '');

  if (EXTENSION_SCHEME_RE.test(filename) || EXTENSION_SCHEME_RE.test(stack)) {
    return true;
  }
  if (FETCH_GETTER_ONLY_RE.test(message) && (!filename || EXTENSION_SCHEME_RE.test(filename))) {
    return true;
  }
  return false;
}

/**
 * If `target.fetch` is defined with a getter-only configurable descriptor,
 * attaches a safe no-op setter so third-party extension assignments (`window.fetch = ...`)
 * do not throw `TypeError: Cannot set property fetch of #<Window> which has only a getter`,
 * while keeping the original `fetch` implementation intact.
 */
export function ensureSafeWindowFetchSetter(target: Record<string, unknown>): boolean {
  try {
    const desc = Object.getOwnPropertyDescriptor(target, 'fetch');
    if (desc && typeof desc.get === 'function' && !desc.set && desc.configurable) {
      const originalGet = desc.get;
      Object.defineProperty(target, 'fetch', {
        configurable: true,
        enumerable: desc.enumerable ?? true,
        get() {
          return originalGet.call(this);
        },
        set() {
          // Absorb third-party extension overrides safely without throwing or corrupting native fetch
        },
      });
      return true;
    }
  } catch {
    // Ignore non-configurable environments
  }
  return false;
}

const GUARD_FLAG = '__wingsExtensionErrorGuardInstalled';

export function installBrowserExtensionGuard(): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as Record<string, unknown>;
  if (win[GUARD_FLAG]) return;
  win[GUARD_FLAG] = true;

  ensureSafeWindowFetchSetter(win);

  window.addEventListener(
    'error',
    (event: ErrorEvent) => {
      const errObj = event.error as { stack?: string; message?: string } | undefined;
      if (
        isThirdPartyExtensionError({
          filename: event.filename,
          message: event.message || errObj?.message,
          stack: errObj?.stack,
        })
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );

  window.addEventListener(
    'unhandledrejection',
    (event: PromiseRejectionEvent) => {
      const reason = event.reason as { stack?: string; message?: string } | string | undefined;
      const message = typeof reason === 'string' ? reason : reason?.message || '';
      const stack = typeof reason === 'object' && reason ? reason.stack || '' : '';
      if (isThirdPartyExtensionError({ message, stack })) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );
}
