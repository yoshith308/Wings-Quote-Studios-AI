import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export type SupportedExternalProvider =
  | 'anthropic'
  | 'gemini'
  | 'openai'
  | 'groq'
  | 'openrouter';

export interface MultiTurnChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const PROVIDER_ENDPOINT_ALLOWLIST: Record<
  Exclude<SupportedExternalProvider, 'gemini'>,
  string
> = {
  anthropic: 'https://api.anthropic.com/v1/messages',
  openai: 'https://api.openai.com/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

const SAFE_MODEL_RE = /^[a-zA-Z0-9._:/-]{2,100}$/;

export interface CustomAiRequestHeaders {
  provider: SupportedExternalProvider;
  model: string;
  apiKey: string;
}

export const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-4-hydrogen';

const LEGACY_GEMINI_MODEL_RE =
  /^(gemini-1\.|gemini-2\.|gemini-pro|gemini-flash|gemini-3\.1-flash-lite|default|auto)/i;

/**
 * Normalizes any missing, blank, or legacy Gemini model name to `'gemini-4-hydrogen'`.
 */
export function normalizeGeminiModelId(rawModel?: string): string {
  const trimmed = String(rawModel || '').trim();
  if (!trimmed || LEGACY_GEMINI_MODEL_RE.test(trimmed)) {
    return DEFAULT_GEMINI_TEXT_MODEL;
  }
  return trimmed;
}

export function parseCustomAiHeaders(
  headers: Record<string, string | string[] | undefined>
): CustomAiRequestHeaders | null {
  const read = (name: string): string => {
    const val = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(val)) return String(val[0] || '').trim();
    return typeof val === 'string' ? val.trim() : '';
  };

  const provider = (read('x-byok-provider') || read('x-custom-ai-provider')).toLowerCase();
  const rawModel = read('x-byok-model') || read('x-custom-ai-model');
  const apiKey = read('x-byok-key') || read('x-custom-ai-key');

  if (!provider && !rawModel && !apiKey) {
    return null;
  }

  if (
    provider !== 'anthropic' &&
    provider !== 'gemini' &&
    provider !== 'openai' &&
    provider !== 'groq' &&
    provider !== 'openrouter'
  ) {
    throw new Error('Unsupported custom AI provider.');
  }

  const model = provider === 'gemini' ? normalizeGeminiModelId(rawModel) : rawModel;

  if (!SAFE_MODEL_RE.test(model)) {
    throw new Error('Invalid custom AI model identifier.');
  }
  if (!apiKey || apiKey.length < 16 || apiKey.length > 300 || /[\s\u0000-\u001f]/.test(apiKey)) {
    throw new Error('Invalid custom AI API key format.');
  }

  return { provider, model, apiKey };
}

/**
 * Normalizes multi-turn conversation history so that:
 * - Empty messages are stripped
 * - Consecutive same-role messages are merged with blank lines
 * - Conversation strictly starts with a 'user' message (required by Anthropic Claude /v1/messages)
 * - Falls back to `fallbackUserPrompt` if no user turn exists
 */
export function normalizeAlternatingTurns(
  history: MultiTurnChatMessage[] | undefined,
  fallbackUserPrompt = 'Hello, help me prepare a quotation or official note.'
): MultiTurnChatMessage[] {
  const merged: MultiTurnChatMessage[] = [];
  for (const item of history || []) {
    const content = String(item?.content || '').trim().slice(0, 3000);
    if (!content) continue;
    const role: 'user' | 'assistant' = item.role === 'assistant' ? 'assistant' : 'user';
    const prev = merged[merged.length - 1];
    if (prev && prev.role === role) {
      prev.content = `${prev.content}\n\n${content}`;
    } else {
      merged.push({ role, content });
    }
  }

  // Drop leading assistant greeting turns so Claude /v1/messages strictly starts with 'user'
  while (merged.length > 0 && merged[0].role !== 'user') {
    merged.shift();
  }

  if (merged.length === 0) {
    return [{ role: 'user', content: fallbackUserPrompt }];
  }

  return merged;
}

function sanitizeUpstreamError(provider: SupportedExternalProvider, status: number): string {
  if (status === 401 || status === 403) {
    return `${provider.toUpperCase()} rejected the API key (HTTP ${status}). Verify your key in Settings -> AI Providers & Keys.`;
  }
  if (status === 429) {
    return `${provider.toUpperCase()} rate limit or quota reached (HTTP 429). Try switching models or waiting a moment.`;
  }
  if (status === 404) {
    return `${provider.toUpperCase()} model was not found or is unavailable for this key (HTTP 404).`;
  }
  return `${provider.toUpperCase()} request failed (HTTP ${status}). Please verify your selected model and key.`;
}

export async function callCustomAiProviderText(params: {
  custom: CustomAiRequestHeaders;
  systemInstruction: string;
  userPrompt?: string;
  history?: MultiTurnChatMessage[];
  jsonMode?: boolean;
  maxTokens?: number;
  highThinking?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const {
    custom,
    systemInstruction,
    userPrompt = 'Hello, help me prepare a quotation or official note.',
    history,
    jsonMode = false,
    maxTokens = 1400,
    highThinking = false,
    timeoutMs = 26_000,
  } = params;

  const turns = normalizeAlternatingTurns(
    history && history.length > 0 ? history : [{ role: 'user', content: userPrompt }],
    userPrompt
  );

  if (custom.provider === 'gemini') {
    const resolvedModel = normalizeGeminiModelId(custom.model);
    const ai = new GoogleGenAI({
      apiKey: custom.apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const isHydrogenOrNeon =
      resolvedModel.includes('gemini-4-hydrogen') || resolvedModel.includes('gemini-4-neon');
    const geminiContents = turns.map((t) => ({
      role: t.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: t.content }],
    }));
    const resp = await Promise.race([
      ai.models.generateContent({
        model: resolvedModel,
        contents: geminiContents,
        config: {
          systemInstruction,
          ...(isHydrogenOrNeon
            ? {
                thinkingConfig: {
                  thinkingLevel: highThinking ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
                },
              }
            : {}),
          ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
          maxOutputTokens: maxTokens,
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Custom Gemini request timed out.')), timeoutMs)
      ),
    ]);
    return (resp.text ?? '').trim();
  }

  const endpoint = PROVIDER_ENDPOINT_ALLOWLIST[custom.provider];

  if (custom.provider === 'anthropic') {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': custom.apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: custom.model,
        max_tokens: maxTokens,
        system: systemInstruction,
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
      }),
    });
    if (!resp.ok) {
      throw new Error(sanitizeUpstreamError('anthropic', resp.status));
    }
    const data = (await resp.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = (data.content || [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n')
      .trim();
    return text;
  }

  // OpenAI / Groq / OpenRouter (OpenAI-compatible Chat Completions)
  const extraHeaders: Record<string, string> =
    custom.provider === 'openrouter'
      ? {
          'HTTP-Referer': 'https://wingsenterprises.lk',
          'X-Title': 'Wings Quote Studio',
        }
      : {};

  const bodyPayload: Record<string, unknown> = {
    model: custom.model,
    max_tokens: maxTokens,
    temperature: 0.25,
    messages: [
      { role: 'system', content: systemInstruction },
      ...turns.map((t) => ({ role: t.role, content: t.content })),
    ],
  };
  if (jsonMode && custom.provider !== 'openrouter') {
    bodyPayload.response_format = { type: 'json_object' };
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${custom.apiKey}`,
      ...extraHeaders,
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify(bodyPayload),
  });
  if (!resp.ok) {
    throw new Error(sanitizeUpstreamError(custom.provider, resp.status));
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return String(data.choices?.[0]?.message?.content || '').trim();
}
