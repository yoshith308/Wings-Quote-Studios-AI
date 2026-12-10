import type { AuditLogEntry, VoiceMemoTargetType } from '../types';
import { createSafeId } from './calculations';

export interface VoiceMemoTarget {
  type: VoiceMemoTargetType;
  targetId?: string;
  targetLabel: string;
  targetSku?: string;
}

export type AuditLogFilter =
  | 'all'
  | 'voice_memo'
  | 'line_item'
  | 'customer_request'
  | 'system';

export const MAX_VOICE_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

export const SUPPORTED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/flac',
] as const;

export function normalizeAudioMimeType(rawMimeType: string | undefined | null): string {
  const cleaned = (rawMimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!cleaned) return 'audio/webm';
  if (cleaned === 'audio/wave' || cleaned === 'audio/x-wav') return 'audio/wav';
  if (cleaned === 'audio/mpeg') return 'audio/mp3';
  if (cleaned === 'audio/x-m4a' || cleaned === 'audio/m4a') return 'audio/mp4';
  return cleaned;
}

export function validateAudioUpload(
  rawMimeType: string | undefined | null,
  byteSize: number
): { valid: boolean; normalizedMimeType: string; error?: string } {
  const normalizedMimeType = normalizeAudioMimeType(rawMimeType);
  if (!Number.isFinite(byteSize) || byteSize <= 0) {
    return {
      valid: false,
      normalizedMimeType,
      error: 'The recorded or uploaded audio clip is empty. Please record again.',
    };
  }
  if (byteSize > MAX_VOICE_AUDIO_BYTES) {
    return {
      valid: false,
      normalizedMimeType,
      error: 'Audio clip exceeds the 10 MB limit. Keep voice memos concise.',
    };
  }
  const rawBase = (rawMimeType || '').split(';')[0].trim().toLowerCase();
  const isSupported =
    SUPPORTED_AUDIO_MIME_TYPES.includes(
      normalizedMimeType as (typeof SUPPORTED_AUDIO_MIME_TYPES)[number]
    ) ||
    SUPPORTED_AUDIO_MIME_TYPES.includes(
      rawBase as (typeof SUPPORTED_AUDIO_MIME_TYPES)[number]
    );
  if (!isSupported) {
    return {
      valid: false,
      normalizedMimeType,
      error: `Unsupported audio format (${rawBase || 'unknown'}). Use WEBM, WAV, MP3, M4A, or OGG.`,
    };
  }
  return { valid: true, normalizedMimeType };
}

export function formatRecordingDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function isVoiceMemoEntry(entry: AuditLogEntry): boolean {
  return entry.entryType === 'voice_memo' || Boolean(entry.voiceTranscript);
}

export function buildVoiceAuditEntry(params: {
  target: VoiceMemoTarget;
  transcript: string;
  summary?: string;
  actionItems?: string[];
  durationSec?: number;
  actor: string;
  modelUsed?: string;
  timestamp?: string;
}): AuditLogEntry {
  const cleanTranscript = params.transcript.trim();
  const cleanSummary = (params.summary || '').trim();
  const cleanTargetLabel =
    params.target.targetLabel.trim() ||
    (params.target.type === 'line_item' ? 'Line Item' : 'Customer Request');
  const cleanActionItems = (params.actionItems || [])
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);
  const safeDuration = Math.max(0, Math.round(params.durationSec ?? 0));

  const action =
    params.target.type === 'line_item'
      ? 'Voice Memo · Line Item'
      : 'Voice Memo · Customer Request';

  const targetPrefix = params.target.targetSku
    ? `${cleanTargetLabel} (${params.target.targetSku})`
    : cleanTargetLabel;

  const detail = cleanSummary
    ? `${targetPrefix}: ${cleanSummary}`
    : `${targetPrefix}: ${cleanTranscript.slice(0, 180)}${cleanTranscript.length > 180 ? '…' : ''}`;

  return {
    id: createSafeId('vmemo'),
    timestamp: params.timestamp || new Date().toISOString(),
    actor: params.actor.trim() || 'Sales Rep',
    action,
    detail,
    entryType: 'voice_memo',
    voiceTargetType: params.target.type,
    ...(params.target.targetId ? { voiceTargetId: params.target.targetId } : {}),
    voiceTargetLabel: cleanTargetLabel,
    ...(params.target.targetSku ? { voiceTargetSku: params.target.targetSku } : {}),
    voiceTranscript: cleanTranscript,
    ...(cleanSummary ? { voiceSummary: cleanSummary } : {}),
    voiceDurationSec: safeDuration,
    ...(cleanActionItems.length > 0 ? { voiceActionItems: cleanActionItems } : {}),
    ...(params.modelUsed ? { voiceModelUsed: params.modelUsed } : {}),
  };
}

export function filterAuditEntries(
  entries: AuditLogEntry[],
  filter: AuditLogFilter,
  lineItemIdFilter?: string | null
): AuditLogEntry[] {
  return entries.filter((entry) => {
    if (lineItemIdFilter) {
      return isVoiceMemoEntry(entry) && entry.voiceTargetId === lineItemIdFilter;
    }
    if (filter === 'all') return true;
    if (filter === 'voice_memo') return isVoiceMemoEntry(entry);
    if (filter === 'line_item') {
      return isVoiceMemoEntry(entry) && entry.voiceTargetType === 'line_item';
    }
    if (filter === 'customer_request') {
      return isVoiceMemoEntry(entry) && entry.voiceTargetType === 'customer_request';
    }
    if (filter === 'system') return !isVoiceMemoEntry(entry);
    return true;
  });
}

export function countVoiceMemos(entries: AuditLogEntry[]): number {
  return entries.filter(isVoiceMemoEntry).length;
}

export function countVoiceMemosForLineItem(
  entries: AuditLogEntry[],
  lineItemId: string
): number {
  if (!lineItemId) return 0;
  return entries.filter(
    (entry) =>
      isVoiceMemoEntry(entry) &&
      entry.voiceTargetType === 'line_item' &&
      entry.voiceTargetId === lineItemId
  ).length;
}

export function appendTranscriptToText(
  existingText: string | undefined,
  transcript: string,
  prefixLabel?: string
): string {
  const cleanTranscript = transcript.trim();
  if (!cleanTranscript) return existingText || '';
  const addition = prefixLabel
    ? `[${prefixLabel}] ${cleanTranscript}`
    : cleanTranscript;
  const current = (existingText || '').trim();
  if (!current) return addition;
  return `${current}\n${addition}`;
}
