import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureSafeWindowFetchSetter,
  isThirdPartyExtensionError,
} from './extensionErrorGuard.ts';

describe('extensionErrorGuard', () => {
  it('detects Chrome/Firefox/Safari extension stack frames and fetch getter-only errors without hiding app errors', () => {
    assert.equal(
      isThirdPartyExtensionError({
        message: 'TypeError: Cannot set property fetch of #<Window> which has only a getter',
        filename: 'chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/libs/requests.js',
      }),
      true
    );
    assert.equal(
      isThirdPartyExtensionError({
        message: 'TypeError: Cannot set property fetch of #<Window> which has only a getter',
        stack: 'at chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:1090',
      }),
      true
    );
    assert.equal(
      isThirdPartyExtensionError({
        message: 'TypeError: Cannot read properties of undefined',
        filename: 'https://example.com/assets/index.js',
        stack: 'at QuotationBuilder (https://example.com/assets/index.js:42:12)',
      }),
      false
    );
  });

  it('adds a safe setter to a getter-only configurable fetch property while preserving original fetch', () => {
    const fakeFetch = () => 'native-ok';
    const fakeWindow: Record<string, unknown> = {};
    Object.defineProperty(fakeWindow, 'fetch', {
      configurable: true,
      enumerable: true,
      get: () => fakeFetch,
    });

    // Before guard: setting fetch throws TypeError
    assert.throws(() => {
      fakeWindow.fetch = () => 'hijacked';
    }, TypeError);

    // After guard: setting fetch succeeds silently and preserves original fetch
    const patched = ensureSafeWindowFetchSetter(fakeWindow);
    assert.equal(patched, true);
    assert.doesNotThrow(() => {
      fakeWindow.fetch = () => 'hijacked';
    });
    assert.equal(fakeWindow.fetch, fakeFetch);
  });
});
