import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export type SupportedExternalProvider =
  | 'anthropic'
  | 'gemini'
  | 'openai'
  | 'groq'
  | 'openrouter';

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

export function parseCustomAiHeaders(
  headers: Record<string, string | string[] | undefined>
): CustomAiRequestHeaders | null {
  const read = (name: string): string => {
    const val = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(val)) return String(val[0] || '').trim();
    return typeof val === 'string' ? val.trim() : '';
  };

  const provider = (read('x-byok-provider') || read('x-custom-ai-provider')).toLowerCase();
  const model = read('x-byok-model') || read('x-custom-ai-model');
  const apiKey = read('x-byok-key') || read('x-custom-ai-key');

  if (!provider && !model && !apiKey) {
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
  if (!SAFE_MODEL_RE.test(model)) {
    throw new Error('Invalid custom AI model identifier.');
  }
  if (!apiKey || apiKey.length < 16 || apiKey.length > 300 || /[\s\u0000-\u001f]/.test(apiKey)) {
    throw new Error('Invalid custom AI API key format.');
  }

  return { provider, model, apiKey };
}

function sanitizeUpstreamError(provider: SupportedExternalProvider, status: number): string {
  if (status === 401 || status === 403) {
    return `${provider.toUpperCase()} rejected the API key (HTTP ${status}). Verify your key in Settings -> AI Models & Keys.`;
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
  userPrompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
  highThinking?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const {
    custom,
    systemInstruction,
    userPrompt,
    jsonMode = false,
    maxTokens = 1400,
    highThinking = false,
    timeoutMs = 26_000,
  } = params;

  if (custom.provider === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey: custom.apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const isHydrogenOrNeon =
      custom.model.includes('gemini-4-hydrogen') || custom.model.includes('gemini-4-neon');
    const resp = await Promise.race([
      ai.models.generateContent({
        model: custom.model,
        contents: userPrompt,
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
        messages: [{ role: 'user', content: userPrompt }],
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
      { role: 'user', content: userPrompt },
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
