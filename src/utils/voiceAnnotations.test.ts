import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_VOICE_AUDIO_BYTES,
  appendTranscriptToText,
  buildVoiceAuditEntry,
  countVoiceMemos,
  countVoiceMemosForLineItem,
  filterAuditEntries,
  formatRecordingDuration,
  isVoiceMemoEntry,
  normalizeAudioMimeType,
  validateAudioUpload,
} from './voiceAnnotations';
import type { AuditLogEntry } from '../types';

describe('voiceAnnotations utilities', () => {
  it('normalizes browser MediaRecorder MIME types with codecs parameters', () => {
    assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
    assert.equal(normalizeAudioMimeType('audio/x-wav'), 'audio/wav');
    assert.equal(normalizeAudioMimeType('audio/mpeg'), 'audio/mp3');
    assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
    assert.equal(normalizeAudioMimeType(''), 'audio/webm');
  });

  it('validates supported audio clips and rejects empty, oversized, or unsupported files', () => {
    const ok = validateAudioUpload('audio/webm;codecs=opus', 12000);
    assert.equal(ok.valid, true);
    assert.equal(ok.normalizedMimeType, 'audio/webm');

    const empty = validateAudioUpload('audio/wav', 0);
    assert.equal(empty.valid, false);
    assert.match(empty.error || '', /empty/i);

    const tooBig = validateAudioUpload('audio/mp3', MAX_VOICE_AUDIO_BYTES + 1);
    assert.equal(tooBig.valid, false);
    assert.match(tooBig.error || '', /10 MB/i);

    const badType = validateAudioUpload('application/pdf', 2048);
    assert.equal(badType.valid, false);
    assert.match(badType.error || '', /Unsupported audio format/i);
  });

  it('formats recording duration cleanly in MM:SS', () => {
    assert.equal(formatRecordingDuration(0), '00:00');
    assert.equal(formatRecordingDuration(7), '00:07');
    assert.equal(formatRecordingDuration(65), '01:05');
    assert.equal(formatRecordingDuration(-4), '00:00');
  });

  it('builds structured voice audit entries for line items and customer requests', () => {
    const lineItemEntry = buildVoiceAuditEntry({
      target: {
        type: 'line_item',
        targetId: 'li_101',
        targetLabel: 'Cotton Knitted Safety Glove',
        targetSku: 'WE-CK-7G',
      },
      transcript: 'Client wants 7 gauge bleached cotton with reinforced wrist cuffs.',
      summary: 'Specify 7-gauge bleached cotton and reinforced cuffs.',
      actionItems: ['7-gauge cotton', 'Reinforced cuff', '  '],
      durationSec: 11.6,
      actor: 'Dilshan Perera',
      modelUsed: 'gemini-3.5-transcribe',
      timestamp: '2026-12-07T08:00:00.000Z',
    });

    assert.equal(lineItemEntry.entryType, 'voice_memo');
    assert.equal(lineItemEntry.action, 'Voice Memo · Line Item');
    assert.equal(lineItemEntry.voiceTargetType, 'line_item');
    assert.equal(lineItemEntry.voiceTargetId, 'li_101');
    assert.equal(lineItemEntry.voiceTargetSku, 'WE-CK-7G');
    assert.equal(lineItemEntry.voiceDurationSec, 12);
    assert.deepEqual(lineItemEntry.voiceActionItems, ['7-gauge cotton', 'Reinforced cuff']);
    assert.match(lineItemEntry.detail, /Cotton Knitted Safety Glove \(WE-CK-7G\)/);
    assert.equal(isVoiceMemoEntry(lineItemEntry), true);

    const customerEntry = buildVoiceAuditEntry({
      target: {
        type: 'customer_request',
        targetLabel: 'Primo Lanka',
      },
      transcript: 'Deliver first batch to Biyagama warehouse before Friday noon.',
      actor: 'Dilshan Perera',
      durationSec: 6,
    });

    assert.equal(customerEntry.action, 'Voice Memo · Customer Request');
    assert.equal(customerEntry.voiceTargetType, 'customer_request');
    assert.equal(customerEntry.voiceTargetId, undefined);
    assert.match(customerEntry.detail, /Primo Lanka: Deliver first batch/);
  });

  it('filters and counts voice memo entries accurately by type and line item ID', () => {
    const systemEntry: AuditLogEntry = {
      id: 'aud_1',
      timestamp: '2026-12-07T07:00:00.000Z',
      actor: 'System',
      action: 'Quotation Created',
      detail: 'Initial draft created',
    };
    const itemMemo1 = buildVoiceAuditEntry({
      target: { type: 'line_item', targetId: 'li_A', targetLabel: 'Nitrile Glove' },
      transcript: 'Pack 100 pairs per export carton.',
      actor: 'Rep',
    });
    const itemMemo2 = buildVoiceAuditEntry({
      target: { type: 'line_item', targetId: 'li_B', targetLabel: 'Latex Glove' },
      transcript: 'Yellow flock-lined medium size.',
      actor: 'Rep',
    });
    const clientMemo = buildVoiceAuditEntry({
      target: { type: 'customer_request', targetLabel: 'Apex Logistics' },
      transcript: 'Requesting 30 days credit term.',
      actor: 'Rep',
    });

    const entries = [clientMemo, itemMemo2, itemMemo1, systemEntry];

    assert.equal(countVoiceMemos(entries), 3);
    assert.equal(countVoiceMemosForLineItem(entries, 'li_A'), 1);
    assert.equal(countVoiceMemosForLineItem(entries, 'li_B'), 1);
    assert.equal(countVoiceMemosForLineItem(entries, 'li_missing'), 0);

    assert.equal(filterAuditEntries(entries, 'all').length, 4);
    assert.equal(filterAuditEntries(entries, 'voice_memo').length, 3);
    assert.equal(filterAuditEntries(entries, 'line_item').length, 2);
    assert.equal(filterAuditEntries(entries, 'customer_request').length, 1);
    assert.equal(filterAuditEntries(entries, 'system').length, 1);
    assert.equal(filterAuditEntries(entries, 'all', 'li_A').length, 1);
  });

  it('appends transcripts cleanly to existing notes or item descriptions', () => {
    assert.equal(
      appendTranscriptToText('', 'Need urgent air freight.', 'Voice Note'),
      '[Voice Note] Need urgent air freight.'
    );
    assert.equal(
      appendTranscriptToText('Standard 7-day lead time.', 'Include pallet wrapping.'),
      'Standard 7-day lead time.\nInclude pallet wrapping.'
    );
  });
});
