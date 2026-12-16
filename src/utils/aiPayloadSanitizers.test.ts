import test from 'node:test';
import assert from 'node:assert/strict';
import type { CatalogItem } from '../types';
import {
  MAX_AI_VOICE_AUDIO_BYTES,
  toLightweightAiCatalogItems,
  validateVoiceAudioBlobSize,
} from './aiPayloadSanitizers';

test('toLightweightAiCatalogItems omits deleted items and strips heavy imageDataUrl fields', () => {
  const catalog: CatalogItem[] = [
    {
      id: 'item-1',
      ownerId: 'uid-1',
      name: 'Nitrile Cut-5 Glove',
      sku: 'WG-NIT-01',
      category: 'Cut Resistant',
      unitPrice: 1250,
      unit: 'Pair',
      description: 'EN388 Level 5 coated',
      material: 'HPPE / Nitrile',
      weight: '82g',
      stockLevel: 500,
      reorderPoint: 100,
      imageDataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(250_000),
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'item-2',
      ownerId: 'uid-1',
      name: 'Deleted Legacy Glove',
      sku: 'WG-OLD-99',
      category: 'Legacy',
      unitPrice: 500,
      unit: 'Pair',
      stockLevel: 0,
      reorderPoint: 0,
      deleted: true,
      imageDataUrl: 'data:image/png;base64,BBBB',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const stripped = toLightweightAiCatalogItems(catalog);
  assert.equal(stripped.length, 1);
  assert.deepEqual(stripped[0], {
    id: 'item-1',
    name: 'Nitrile Cut-5 Glove',
    sku: 'WG-NIT-01',
    category: 'Cut Resistant',
    unitPrice: 1250,
    unit: 'Pair',
    description: 'EN388 Level 5 coated',
    material: 'HPPE / Nitrile',
    weight: '82g',
  });
  assert.equal('imageDataUrl' in stripped[0], false);
  assert.equal('ownerId' in stripped[0], false);
  assert.equal('stockLevel' in stripped[0], false);
});

test('validateVoiceAudioBlobSize accepts clips up to 2.8 MB and rejects oversized or empty clips', () => {
  assert.deepEqual(validateVoiceAudioBlobSize(1_200_000), { valid: true });
  assert.deepEqual(validateVoiceAudioBlobSize(MAX_AI_VOICE_AUDIO_BYTES), { valid: true });

  const tooBig = validateVoiceAudioBlobSize(MAX_AI_VOICE_AUDIO_BYTES + 1);
  assert.equal(tooBig.valid, false);
  assert.match(tooBig.error || '', /2\.8 MB/i);

  const empty = validateVoiceAudioBlobSize(0);
  assert.equal(empty.valid, false);
});
