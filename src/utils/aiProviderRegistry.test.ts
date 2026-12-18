import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_PROVIDER_DEFINITIONS,
  WINGS_DEFAULT_MODEL_OPTION,
  addCustomAiKey,
  detectAiProviderFromKey,
  loadSelectedAiModelId,
  maskApiKey,
  buildAvailableModelOptions,
  resolveActiveCustomAiHeaders,
  type CustomAiProviderKey,
} from './aiProviderRegistry.ts';
import { normalizeGeminiModelId, parseCustomAiHeaders } from '../../server/customAiProxy.ts';

function installMockBrowserStorage(): () => void {
  const store = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
    dispatchEvent: () => true,
  };
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevCustomEvent = (globalThis as Record<string, unknown>).CustomEvent;
  (globalThis as Record<string, unknown>).window = mockWindow;
  if (typeof CustomEvent === 'undefined') {
    (globalThis as Record<string, unknown>).CustomEvent = class {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    };
  }
  return () => {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
    if (prevCustomEvent === undefined) {
      delete (globalThis as Record<string, unknown>).CustomEvent;
    } else {
      (globalThis as Record<string, unknown>).CustomEvent = prevCustomEvent;
    }
  };
}

describe('detectAiProviderFromKey', () => {
  it('detects Anthropic Claude keys starting with sk-ant-', () => {
    const def = detectAiProviderFromKey('sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456');
    assert.ok(def);
    assert.equal(def.provider, 'anthropic');
    assert.equal(def.shortLabel, 'Claude');
  });

  it('detects Google Gemini keys starting with AIza and defaults primary model to Gemini 4 Hydrogen', () => {
    const def = detectAiProviderFromKey('AIzaSyD1234567890abcdefghijklmnopQRS');
    assert.ok(def);
    assert.equal(def.provider, 'gemini');
    assert.equal(def.shortLabel, 'Gemini');
    assert.equal(def.models[0].model, 'gemini-4-hydrogen');
    assert.equal(def.models[0].label, 'Gemini 4 Hydrogen');
  });

  it('detects OpenRouter keys starting with sk-or- without confusing them for OpenAI', () => {
    const def = detectAiProviderFromKey('sk-or-v1-1234567890abcdef1234567890abcdef');
    assert.ok(def);
    assert.equal(def.provider, 'openrouter');
  });

  it('detects OpenAI keys starting with sk-proj- and standard sk-', () => {
    const proj = detectAiProviderFromKey('sk-proj-abcdefghijklmnopqrstuvwxyz123456');
    assert.ok(proj);
    assert.equal(proj.provider, 'openai');

    const legacy = detectAiProviderFromKey('sk-1234567890abcdefghijklmnopqrstuvwx');
    assert.ok(legacy);
    assert.equal(legacy.provider, 'openai');
  });

  it('detects Groq keys starting with gsk_', () => {
    const def = detectAiProviderFromKey('gsk_1234567890abcdefghijklmnopqrstuvwxyz');
    assert.ok(def);
    assert.equal(def.provider, 'groq');
  });

  it('returns null for empty, too-short, or unknown key formats', () => {
    assert.equal(detectAiProviderFromKey(''), null);
    assert.equal(detectAiProviderFromKey('sk-short'), null);
    assert.equal(detectAiProviderFromKey('unknown-key-12345678901234567890'), null);
  });
});

describe('Gemini 4 Hydrogen auto-activation & defaults', () => {
  it('uses gemini-4-hydrogen as default for both built-in Wings Gemini and custom Gemini provider', () => {
    assert.equal(WINGS_DEFAULT_MODEL_OPTION.model, 'gemini-4-hydrogen');
    assert.equal(WINGS_DEFAULT_MODEL_OPTION.label.includes('Gemini 4 Hydrogen'), true);
    assert.equal(AI_PROVIDER_DEFINITIONS.gemini.models[0].model, 'gemini-4-hydrogen');
    assert.equal(AI_PROVIDER_DEFINITIONS.gemini.models[0].label, 'Gemini 4 Hydrogen');
  });

  it('saving ANY AIza... Gemini key auto-detects Google Gemini and auto-selects gemini-4-hydrogen', () => {
    const restore = installMockBrowserStorage();
    try {
      const result = addCustomAiKey({
        apiKey: 'AIzaSyAutoHydrogenTestKey1234567890abcdef',
        nickname: 'My Personal Gemini Key',
      });
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.key.provider, 'gemini');
        const activeModelId = loadSelectedAiModelId();
        assert.equal(activeModelId, `${result.key.id}::gemini-4-hydrogen`);

        const headers = resolveActiveCustomAiHeaders(activeModelId, result.keys);
        assert.equal(headers['x-byok-provider'], 'gemini');
        assert.equal(headers['x-byok-model'], 'gemini-4-hydrogen');
        assert.equal(headers['x-byok-key'], 'AIzaSyAutoHydrogenTestKey1234567890abcdef');
      }
    } finally {
      restore();
    }
  });

  it('normalizes missing or legacy Gemini model names to gemini-4-hydrogen on the server proxy', () => {
    assert.equal(normalizeGeminiModelId(''), 'gemini-4-hydrogen');
    assert.equal(normalizeGeminiModelId(undefined), 'gemini-4-hydrogen');
    assert.equal(normalizeGeminiModelId('gemini-2.0-flash'), 'gemini-4-hydrogen');
    assert.equal(normalizeGeminiModelId('gemini-1.5-pro'), 'gemini-4-hydrogen');
    assert.equal(normalizeGeminiModelId('gemini-3.1-flash-lite'), 'gemini-4-hydrogen');
    assert.equal(normalizeGeminiModelId('gemini-4-hydrogen'), 'gemini-4-hydrogen');
    assert.equal(normalizeGeminiModelId('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');

    const parsed = parseCustomAiHeaders({
      'x-byok-provider': 'gemini',
      'x-byok-model': 'gemini-2.0-flash',
      'x-byok-key': 'AIzaSyLegacyModelUpgradeTest1234567890',
    });
    assert.ok(parsed);
    assert.equal(parsed.model, 'gemini-4-hydrogen');
  });
});

describe('maskApiKey & buildAvailableModelOptions', () => {
  it('masks secret keys leaving only a safe prefix and last 4 chars', () => {
    const masked = maskApiKey('sk-ant-api03-1234567890abcd9f2a');
    assert.equal(masked.endsWith('9f2a'), true);
    assert.equal(masked.includes('1234567890'), false);
    assert.equal(masked.includes('••••'), true);
  });

  it('builds selectable models from saved custom keys and resolves proxy headers safely', () => {
    const keys: CustomAiProviderKey[] = [
      {
        id: 'key_claude_1',
        provider: 'anthropic',
        apiKey: 'sk-ant-api03-testkeyvalue1234567890',
        nickname: 'Work Claude',
        addedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const options = buildAvailableModelOptions(keys);
    assert.equal(options[0].id, 'wings-default');
    const claudeOpt = options.find((o) => o.provider === 'anthropic');
    assert.ok(claudeOpt);

    // Built-in default returns empty custom headers
    assert.deepEqual(resolveActiveCustomAiHeaders('wings-default', keys), {});

    // Selecting Claude model emits BYOK provider headers
    const headers = resolveActiveCustomAiHeaders(claudeOpt.id, keys);
    assert.equal(headers['x-byok-provider'], 'anthropic');
    assert.equal(headers['x-byok-model'], claudeOpt.model);
    assert.equal(headers['x-byok-key'], keys[0].apiKey);
  });
});
