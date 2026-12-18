/**
 * Multi-Model BYOK (Bring Your Own API Key) Auto-Detection & Registry
 * Strictly stores custom user API keys in browser localStorage only (never synced to Firestore or logged).
 */

export type ExternalAiProviderId = 'anthropic' | 'gemini' | 'openai' | 'groq' | 'openrouter';
export type AiProviderId = 'wings-default' | ExternalAiProviderId;

export interface CustomAiProviderKey {
  id: string;
  provider: ExternalAiProviderId;
  nickname: string;
  apiKey: string;
  addedAt: string;
}

export interface AiProviderDefinition {
  id: ExternalAiProviderId;
  label: string;
  shortLabel: string;
  keyHint: string;
  models: Array<{
    model: string;
    label: string;
  }>;
}

export interface DetectedAiProviderResult {
  provider: ExternalAiProviderId;
  label: string;
  shortLabel: string;
  models: Array<{ model: string; label: string }>;
}

export interface AiModelOption {
  id: string; // e.g. 'wings-default' or `${keyId}::${model}`
  provider: AiProviderId;
  providerLabel: string;
  model: string;
  label: string;
  subtitle: string;
  keyId?: string;
}

export const AI_PROVIDER_DEFINITIONS: Record<ExternalAiProviderId, AiProviderDefinition> = {
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'Claude',
    keyHint: 'sk-ant-...',
    models: [
      { model: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
      { model: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
    ],
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    keyHint: 'AIza...',
    models: [{ model: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' }],
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    keyHint: 'sk-proj-... / sk-...',
    models: [
      { model: 'gpt-4o', label: 'GPT-4o' },
      { model: 'gpt-4o-mini', label: 'GPT-4o Mini' },
    ],
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    shortLabel: 'Groq',
    keyHint: 'gsk_...',
    models: [{ model: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B (Groq)' }],
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    keyHint: 'sk-or-...',
    models: [
      { model: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet (OR)' },
      { model: 'openai/gpt-4o-mini', label: 'GPT-4o Mini (OR)' },
    ],
  },
};

export const WINGS_DEFAULT_MODEL_OPTION: AiModelOption = {
  id: 'wings-default',
  provider: 'wings-default',
  providerLabel: 'Wings Built-In',
  model: 'gemini-4-hydrogen',
  label: 'Gemini 4 Hydrogen (Default)',
  subtitle: 'Built-in server Gemini 4 Hydrogen · Zero setup',
};

const STORAGE_KEYS_KEY = 'wings_custom_ai_provider_keys_v1';
const STORAGE_SELECTED_MODEL_KEY = 'wings_selected_ai_model_id_v1';
export const AI_KEYS_CHANGED_EVENT = 'wings:ai-keys-changed';

/**
 * Automatically detects the AI provider solely from the pasted API key prefix & format.
 */
export function detectAiProviderFromKey(rawKey: string): DetectedAiProviderResult | null {
  const key = String(rawKey || '').trim();
  if (key.length < 16 || /\s/.test(key)) {
    return null;
  }

  let provider: ExternalAiProviderId | null = null;
  if (key.startsWith('sk-ant-')) {
    provider = 'anthropic';
  } else if (key.startsWith('AIza')) {
    provider = 'gemini';
  } else if (key.startsWith('gsk_')) {
    provider = 'groq';
  } else if (key.startsWith('sk-or-')) {
    provider = 'openrouter';
  } else if (key.startsWith('sk-proj-') || key.startsWith('sk-')) {
    provider = 'openai';
  }

  if (!provider) return null;
  const def = AI_PROVIDER_DEFINITIONS[provider];
  return {
    provider: def.id,
    label: def.label,
    shortLabel: def.shortLabel,
    models: def.models,
  };
}

/**
 * Masks an API key for safe visual display (e.g., `sk-ant-••••9f2a`).
 */
export function maskApiKey(rawKey: string): string {
  const key = String(rawKey || '').trim();
  if (!key) return '';
  if (key.length <= 10) return '••••••••';
  const prefixLen = key.startsWith('sk-ant-')
    ? 7
    : key.startsWith('sk-proj-')
      ? 8
      : key.startsWith('sk-or-')
        ? 6
        : 4;
  return `${key.slice(0, prefixLen)}••••${key.slice(-4)}`;
}

function emitKeysChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_KEYS_CHANGED_EVENT));
  }
}

export function loadCustomAiKeys(): CustomAiProviderKey[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CustomAiProviderKey => {
      if (!item || typeof item !== 'object') return false;
      const obj = item as Record<string, unknown>;
      return (
        typeof obj.id === 'string' &&
        typeof obj.apiKey === 'string' &&
        typeof obj.provider === 'string' &&
        obj.provider in AI_PROVIDER_DEFINITIONS
      );
    });
  } catch {
    return [];
  }
}

export function saveCustomAiKeys(keys: CustomAiProviderKey[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEYS_KEY, JSON.stringify(keys));
    emitKeysChanged();
  } catch {
    // Ignore storage quota errors
  }
}

export function addCustomAiKey(input: {
  apiKey: string;
  nickname?: string;
}):
  | { ok: true; key: CustomAiProviderKey; keys: CustomAiProviderKey[]; alreadySaved?: boolean }
  | { ok: false; error: string } {
  const trimmedKey = String(input.apiKey || '').trim();
  const detected = detectAiProviderFromKey(trimmedKey);
  if (!detected) {
    return {
      ok: false,
      error:
        'Unrecognized API key format. Supported prefixes: sk-ant- (Claude), AIza (Gemini), sk- / sk-proj- (OpenAI), gsk_ (Groq), sk-or- (OpenRouter).',
    };
  }

  const existing = loadCustomAiKeys();
  const duplicate = existing.find((k) => k.apiKey === trimmedKey);
  if (duplicate) {
    if (duplicate.provider === 'gemini') {
      saveSelectedAiModelId(`${duplicate.id}::gemini-4-hydrogen`);
      return { ok: true, key: duplicate, keys: existing, alreadySaved: true };
    }
    return { ok: false, error: 'This API key is already saved in your browser.' };
  }

  const cleanNickname = String(input.nickname || '').trim().slice(0, 40) || detected.label;
  const newKey: CustomAiProviderKey = {
    id: `key_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    provider: detected.provider,
    nickname: cleanNickname,
    apiKey: trimmedKey,
    addedAt: new Date().toISOString(),
  };

  const next = [newKey, ...existing].slice(0, 12);
  saveCustomAiKeys(next);
  if (newKey.provider === 'gemini') {
    saveSelectedAiModelId(`${newKey.id}::gemini-4-hydrogen`);
  }
  return { ok: true, key: newKey, keys: next };
}

export function removeCustomAiKey(keyId: string): CustomAiProviderKey[] {
  const next = loadCustomAiKeys().filter((k) => k.id !== keyId);
  saveCustomAiKeys(next);
  const selected = loadSelectedAiModelId();
  if (selected.startsWith(`${keyId}::`)) {
    saveSelectedAiModelId(WINGS_DEFAULT_MODEL_OPTION.id);
  }
  return next;
}

export function loadSelectedAiModelId(): string {
  if (typeof window === 'undefined') return WINGS_DEFAULT_MODEL_OPTION.id;
  try {
    const raw = window.localStorage.getItem(STORAGE_SELECTED_MODEL_KEY);
    if (!raw) return WINGS_DEFAULT_MODEL_OPTION.id;
    const sepIdx = raw.indexOf('::');
    if (sepIdx > 0) {
      const keyId = raw.slice(0, sepIdx);
      const model = raw.slice(sepIdx + 2).trim();
      const savedKeys = loadCustomAiKeys();
      const matchedKey = savedKeys.find((k) => k.id === keyId);
      const isGeminiModelString = /^gemini-/i.test(model) || matchedKey?.provider === 'gemini';
      if (isGeminiModelString && model !== 'gemini-4-hydrogen') {
        const migrated = `${keyId}::gemini-4-hydrogen`;
        window.localStorage.setItem(STORAGE_SELECTED_MODEL_KEY, migrated);
        return migrated;
      }
    }
    return raw;
  } catch {
    return WINGS_DEFAULT_MODEL_OPTION.id;
  }
}

export function saveSelectedAiModelId(modelOptionId: string): void {
  if (typeof window === 'undefined') return;
  try {
    let nextId = modelOptionId || WINGS_DEFAULT_MODEL_OPTION.id;
    const sepIdx = nextId.indexOf('::');
    if (sepIdx > 0) {
      const keyId = nextId.slice(0, sepIdx);
      const model = nextId.slice(sepIdx + 2).trim();
      if (/^gemini-/i.test(model) && model !== 'gemini-4-hydrogen') {
        nextId = `${keyId}::gemini-4-hydrogen`;
      }
    }
    window.localStorage.setItem(STORAGE_SELECTED_MODEL_KEY, nextId);
    emitKeysChanged();
  } catch {
    // ignore
  }
}

export function buildAvailableModelOptions(keys: CustomAiProviderKey[]): AiModelOption[] {
  const options: AiModelOption[] = [WINGS_DEFAULT_MODEL_OPTION];
  for (const k of keys) {
    const def = AI_PROVIDER_DEFINITIONS[k.provider];
    if (!def) continue;
    for (const m of def.models) {
      options.push({
        id: `${k.id}::${m.model}`,
        provider: k.provider,
        providerLabel: def.shortLabel,
        model: m.model,
        label: m.label,
        subtitle: `${k.nickname} · ${maskApiKey(k.apiKey)}`,
        keyId: k.id,
      });
    }
  }
  return options;
}

export function resolveActiveCustomAiHeaders(
  selectedOptionId: string,
  keys: CustomAiProviderKey[]
): Record<string, string> {
  if (!selectedOptionId || selectedOptionId === WINGS_DEFAULT_MODEL_OPTION.id) {
    return {};
  }
  const [keyId, model] = selectedOptionId.split('::');
  if (!keyId || !model) return {};
  const found = keys.find((k) => k.id === keyId);
  if (!found || !found.apiKey) return {};
  return {
    'x-byok-provider': found.provider,
    'x-byok-model': found.provider === 'gemini' ? 'gemini-4-hydrogen' : model,
    'x-byok-key': found.apiKey,
  };
}
