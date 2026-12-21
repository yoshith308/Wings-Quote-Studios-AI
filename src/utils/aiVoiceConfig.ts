/**
 * Shared Gemini AI Voice Configuration & Multilingual Voice-Switch Resolver
 * Supports all 6 official Gemini 4 Live / Gemini 3.8 Flash TTS voices grouped by gender:
 * - Male:   Charon (Default Male), Puck, Fenrir
 * - Female: Zephyr (Default Female), Kore, Aoede
 * Pure & dependency-free so both browser components and server API/Live routes share the exact allowlist.
 */

export type AiVoiceName = 'Charon' | 'Puck' | 'Fenrir' | 'Zephyr' | 'Kore' | 'Aoede';
export type AiVoiceGender = 'male' | 'female';

export interface AiVoiceOption {
  name: AiVoiceName;
  gender: AiVoiceGender;
  label: string;
  description: string;
  isGenderDefault?: boolean;
}

export const AI_VOICE_STORAGE_KEY = 'wings_ai_voice_name';
export const DEFAULT_MALE_VOICE: AiVoiceName = 'Charon';
export const DEFAULT_FEMALE_VOICE: AiVoiceName = 'Zephyr';
export const DEFAULT_AI_VOICE: AiVoiceName = DEFAULT_FEMALE_VOICE;

export const AI_VOICE_OPTIONS: readonly AiVoiceOption[] = [
  {
    name: 'Zephyr',
    gender: 'female',
    label: 'Zephyr',
    description: 'Clear & Natural',
    isGenderDefault: true,
  },
  {
    name: 'Kore',
    gender: 'female',
    label: 'Kore',
    description: 'Warm & Friendly',
  },
  {
    name: 'Aoede',
    gender: 'female',
    label: 'Aoede',
    description: 'Expressive & Bright',
  },
  {
    name: 'Charon',
    gender: 'male',
    label: 'Charon',
    description: 'Calm & Clear',
    isGenderDefault: true,
  },
  {
    name: 'Puck',
    gender: 'male',
    label: 'Orion',
    description: 'Energetic & Crisp',
  },
  {
    name: 'Fenrir',
    gender: 'male',
    label: 'Fenrir',
    description: 'Warm & Deep',
  },
] as const;

const VOICE_LOOKUP = new Map<string, AiVoiceOption>(
  AI_VOICE_OPTIONS.flatMap((opt) => {
    const entries: Array<[string, AiVoiceOption]> = [[opt.name.toLowerCase(), opt]];
    if (opt.label.toLowerCase() !== opt.name.toLowerCase()) {
      entries.push([opt.label.toLowerCase(), opt]);
    }
    return entries;
  })
);

export const ALLOWED_AI_VOICES: readonly AiVoiceName[] = AI_VOICE_OPTIONS.map((o) => o.name);

export function sanitizeVoiceName(
  raw?: unknown,
  fallback: AiVoiceName = DEFAULT_AI_VOICE
): AiVoiceName {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return fallback;
  const matched = VOICE_LOOKUP.get(trimmed);
  return matched ? matched.name : fallback;
}

export function getAiVoiceOption(voiceName: AiVoiceName): AiVoiceOption {
  return (
    AI_VOICE_OPTIONS.find((opt) => opt.name === voiceName) ??
    AI_VOICE_OPTIONS[0]
  );
}

export function resolveVoiceFromGender(gender?: unknown): AiVoiceName | null {
  if (typeof gender !== 'string') return null;
  const norm = gender.trim().toLowerCase();
  if (norm === 'male' || norm === 'man' || norm === 'boy' || norm === 'masculine') {
    return DEFAULT_MALE_VOICE;
  }
  if (norm === 'female' || norm === 'woman' || norm === 'girl' || norm === 'feminine') {
    return DEFAULT_FEMALE_VOICE;
  }
  return null;
}

const VOICE_INTENT_CONTEXT_RE =
  /(voice|voices|accent|tone|speak(?:ing)?|sound|audio|assistant\s+voice|කටහඬ|කටහඩ|හඬ|හඩ|වොයිස්|katahanda|katahada|handa|wois|vois|maru\s+karanna|wenas\s+karanna|වෙනස්\s*කරන්න|මාරු\s*කරන්න)/i;

const SWITCH_VERB_RE =
  /(switch|change|set|use|make|turn|want|give|prefer|select|pick|try|speak\s+(?:in|with|as)|talk\s+(?:in|with|as)|වෙනස්|මාරු|දාන්න|දෙන්න|කරන්න|කතා\s*කරන්න|wenas|maru|danna|denna|karanna)/i;

const MALE_CUE_RE =
  /(?:\bmale\b|\bman(?:'s)?\b|\bmen(?:'s)?\b|\bboy(?:'s)?\b|\bguy(?:'s)?\b|\bmasculine\b|\bpirimi\b|පිරිමි|පුරුෂ)/i;

const FEMALE_CUE_RE =
  /(?:\bfemale\b|\bwoman(?:'s)?\b|\bwomen(?:'s)?\b|\bgirl(?:'s)?\b|\blady(?:'s)?\b|\bfeminine\b|\bgahanu\b|\bgaanu\b|\bganu\b|\bkella\b|ගැහැණු|ගැහැනු|කාන්තා)/i;

/**
 * Detects an explicit Sinhala, Singlish, or English request to switch the AI voice
 * (by gender or by exact display/API voice name such as Orion, Charon, Fenrir, Zephyr, Kore, Aoede).
 * Guarded against ERP false positives such as "male gloves" or "female worker uniforms".
 */
export function detectVoiceSwitchIntent(
  text: string
): { voiceName: AiVoiceName; gender: AiVoiceGender } | null {
  const clean = String(text || '').trim();
  if (!clean || clean.length > 280) return null;

  const lower = clean.toLowerCase();

  // 1. Check explicit named Gemini voice by display label or internal name (e.g. "Switch to Orion", "Use Charon")
  for (const opt of AI_VOICE_OPTIONS) {
    const candidates = Array.from(
      new Set([opt.label.toLowerCase(), opt.name.toLowerCase()])
    );
    for (const token of candidates) {
      const nameRe = new RegExp(`\\b${token}\\b`, 'i');
      if (
        nameRe.test(lower) &&
        (SWITCH_VERB_RE.test(clean) || VOICE_INTENT_CONTEXT_RE.test(clean) || lower === token)
      ) {
        return { voiceName: opt.name, gender: opt.gender };
      }
    }
  }

  // 2. Gender-based voice switch requires a voice context keyword (to avoid ERP item false positives)
  const hasVoiceContext = VOICE_INTENT_CONTEXT_RE.test(clean);
  if (!hasVoiceContext) return null;

  // Must mention voice/katahanda/etc. AND either a male/female cue (plus optional switch verb or direct phrase like "male voice")
  const explicitVoiceWord = /(voice|කටහඬ|කටහඩ|හඬ|හඩ|වොයිස්|katahanda|katahada|handa)/i.test(clean);
  if (!explicitVoiceWord && !SWITCH_VERB_RE.test(clean)) return null;

  const isFemale = FEMALE_CUE_RE.test(clean);
  const isMale = MALE_CUE_RE.test(clean);

  if (isFemale && !isMale) {
    return { voiceName: DEFAULT_FEMALE_VOICE, gender: 'female' };
  }
  if (isMale && !isFemale) {
    return { voiceName: DEFAULT_MALE_VOICE, gender: 'male' };
  }

  return null;
}

/**
 * Resolves a requested voice from structured tool args (`voiceName`, `gender`) or natural-language text.
 */
export function resolveRequestedAiVoice(params: {
  voiceName?: unknown;
  gender?: unknown;
  promptText?: string;
}): AiVoiceName | null {
  if (typeof params.voiceName === 'string' && params.voiceName.trim()) {
    const matched = VOICE_LOOKUP.get(params.voiceName.trim().toLowerCase());
    if (matched) return matched.name;
    // Also tolerate model passing "male" / "female" in voiceName field
    const fromGenderInName = resolveVoiceFromGender(params.voiceName);
    if (fromGenderInName) return fromGenderInName;
  }

  const fromGender = resolveVoiceFromGender(params.gender);
  if (fromGender) return fromGender;

  if (typeof params.promptText === 'string' && params.promptText.trim()) {
    const detected = detectVoiceSwitchIntent(params.promptText);
    if (detected) return detected.voiceName;
  }

  return null;
}

export function loadSavedAiVoice(): AiVoiceName {
  if (typeof window === 'undefined') return DEFAULT_AI_VOICE;
  try {
    const raw = window.localStorage.getItem(AI_VOICE_STORAGE_KEY);
    return sanitizeVoiceName(raw, DEFAULT_AI_VOICE);
  } catch {
    return DEFAULT_AI_VOICE;
  }
}

export function saveAiVoice(voice: AiVoiceName): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_VOICE_STORAGE_KEY, sanitizeVoiceName(voice));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function formatVoiceSwitchConfirmation(
  voice: AiVoiceName,
  language?: string
): string {
  const opt = getAiVoiceOption(voice);
  const isSinhala =
    language === 'si-LK' ||
    (typeof language === 'string' && /[\u0D80-\u0DFF]/.test(language));
  if (isSinhala) {
    const genderSi = opt.gender === 'male' ? 'පිරිමි' : 'ගැහැණු';
    return `හරි! මම දැන් ${opt.label} (${genderSi}) කටහඬට මාරු වුණා.`;
  }
  const genderLabel = opt.gender === 'male' ? 'male' : 'female';
  return `Switched to ${opt.label}, a ${genderLabel} voice (${opt.description.toLowerCase()}).`;
}
