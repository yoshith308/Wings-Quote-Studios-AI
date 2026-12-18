import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAiProviderFromKey,
  maskApiKey,
  buildAvailableModelOptions,
  resolveActiveCustomAiHeaders,
  type CustomAiProviderKey,
} from './aiProviderRegistry.ts';

describe('detectAiProviderFromKey', () => {
  it('detects Anthropic Claude keys starting with sk-ant-', () => {
    const def = detectAiProviderFromKey('sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456');
    assert.ok(def);
    assert.equal(def.provider, 'anthropic');
    assert.equal(def.shortLabel, 'Claude');
  });

  it('detects Google Gemini keys starting with AIza', () => {
    const def = detectAiProviderFromKey('AIzaSyD1234567890abcdefghijklmnopQRS');
    assert.ok(def);
    assert.equal(def.provider, 'gemini');
    assert.equal(def.shortLabel, 'Gemini');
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
