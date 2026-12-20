/**
 * Persistent Multi-Thread Chat History Manager for Wings AI Assistant (Workspace).
 * Stored strictly in browser localStorage (`wings_ai_chat_sessions_v1`) so text and
 * Live Voice turns persist across reloads and across BYOK / built-in model switches.
 */

import type { CursorAction, NoteDraftPayload, WebSearchCitation } from '../types';

export type AiInlinePickerType =
  | 'select_crm'
  | 'select_salutation'
  | 'select_items'
  | 'select_optional_items'
  | 'select_category'
  | 'select_unit'
  | 'select_preset'
  | 'confirm_email_send'
  | 'confirm_whatsapp_share'
  | 'confirm_delete_document'
  | 'finish_document';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  viaLiveVoice?: boolean;
  noteDraft?: NoteDraftPayload | null;
  inlinePicker?: AiInlinePickerType;
  inlineActions?: CursorAction[];
  pendingAction?: CursorAction | null;
  citations?: WebSearchCitation[];
  providerUsed?: string;
  modelUsed?: string;
  modelLabel?: string;
}

export interface AiChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastProviderLabel: string;
  lastModelLabel: string;
  messages: AiChatMessage[];
}

export const AI_CHAT_SESSIONS_STORAGE_KEY = 'wings_ai_chat_sessions_v1';
const MAX_STORED_SESSIONS = 40;
const MAX_MESSAGES_PER_SESSION = 80;

export function createInitialGreetingMessage(): AiChatMessage {
  return {
    id: `init_${Date.now()}`,
    role: 'assistant',
    text: 'Hi! Tell me what you would like to build—a Quotation, Invoice, or Formal Official Note—or tap Live to speak hands-free in Sinhala or English.',
    createdAt: new Date().toISOString(),
    providerUsed: 'wings-default',
    modelUsed: 'gemini-4-hydrogen',
    modelLabel: 'Gemini 4 Hydrogen',
  };
}

export function createNewChatSession(
  initialModelLabel = 'Gemini 4 Hydrogen',
  initialProviderLabel = 'Wings Built-In'
): AiChatSession {
  const now = new Date().toISOString();
  return {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Conversation',
    createdAt: now,
    updatedAt: now,
    lastProviderLabel: initialProviderLabel,
    lastModelLabel: initialModelLabel,
    messages: [createInitialGreetingMessage()],
  };
}

export function deriveSessionTitleFromText(text: string): string {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'New Conversation';
  return clean.length > 46 ? `${clean.slice(0, 45).trimEnd()}…` : clean;
}

export function appendMessageToSession(
  session: AiChatSession,
  message: AiChatMessage
): AiChatSession {
  const nextMessages = [...session.messages, message].slice(-MAX_MESSAGES_PER_SESSION);
  const hasRealUserMessageBefore = session.messages.some((m) => m.role === 'user');
  const nextTitle =
    !hasRealUserMessageBefore && message.role === 'user'
      ? deriveSessionTitleFromText(message.text)
      : session.title;

  return {
    ...session,
    title: nextTitle,
    updatedAt: message.createdAt || new Date().toISOString(),
    lastModelLabel: message.modelLabel || session.lastModelLabel,
    lastProviderLabel: message.providerUsed || session.lastProviderLabel,
    messages: nextMessages,
  };
}

export function upsertChatSession(
  sessions: AiChatSession[],
  updated: AiChatSession
): AiChatSession[] {
  const filtered = sessions.filter((s) => s.id !== updated.id);
  return [updated, ...filtered]
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, MAX_STORED_SESSIONS);
}

export function deleteChatSession(
  sessions: AiChatSession[],
  sessionId: string
): AiChatSession[] {
  return sessions.filter((s) => s.id !== sessionId);
}

export function loadChatSessions(): AiChatSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AI_CHAT_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is AiChatSession => {
        if (!entry || typeof entry !== 'object') return false;
        const obj = entry as Record<string, unknown>;
        return (
          typeof obj.id === 'string' &&
          typeof obj.title === 'string' &&
          Array.isArray(obj.messages)
        );
      })
      .slice(0, MAX_STORED_SESSIONS);
  } catch {
    return [];
  }
}

export function saveChatSessions(sessions: AiChatSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AI_CHAT_SESSIONS_STORAGE_KEY,
      JSON.stringify(sessions.slice(0, MAX_STORED_SESSIONS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function formatFriendlyModelBadge(
  providerUsed?: string,
  modelUsed?: string,
  fallbackLabel?: string
): string {
  const p = String(providerUsed || '').toLowerCase();
  const m = String(modelUsed || '').trim();
  if (!p || p === 'wings-default') {
    if (m === 'gemini-4-live') return 'Gemini 4 Live';
    return 'Gemini 4 Hydrogen';
  }
  const map: Record<string, string> = {
    'claude-sonnet-4-5': 'Claude Sonnet 4.5',
    'claude-3-5-haiku-latest': 'Claude 3.5 Haiku',
    'gpt-4o': 'GPT-4o',
    'gpt-4o-mini': 'GPT-4o Mini',
    'llama-3.3-70b-versatile': 'Llama 3.3 70B',
    'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
    'gemini-4-live': 'Gemini 4 Live',
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
    'gemini-3.1-flash-lite': 'Gemini 4 Hydrogen',
    'anthropic/claude-3.5-sonnet': 'Claude 3.5 Sonnet',
    'openai/gpt-4o-mini': 'GPT-4o Mini (OR)',
  };
  if (m && map[m]) return map[m];
  if (fallbackLabel) return fallbackLabel;
  if (m) return `${p.charAt(0).toUpperCase() + p.slice(1)} · ${m}`;
  return p.charAt(0).toUpperCase() + p.slice(1);
}
