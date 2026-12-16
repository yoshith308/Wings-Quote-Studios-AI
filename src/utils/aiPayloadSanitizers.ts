import type { CatalogItem } from '../types';

export const MAX_AI_VOICE_AUDIO_BYTES = Math.floor(2.8 * 1024 * 1024);

export interface LightweightAiCatalogItem {
  id: string;
  name: string;
  sku: string;
  category: string;
  unitPrice: number;
  unit: string;
  description?: string;
  material?: string;
  weight?: string;
}

export interface VoiceAudioSizeValidation {
  valid: boolean;
  error?: string;
}

/**
 * Strips heavy imageDataUrl blobs and non-essential fields from catalog items
 * before serializing them to AI endpoints so payloads stay safely under serverless limits.
 */
export function toLightweightAiCatalogItems(
  catalogItems: ReadonlyArray<CatalogItem>
): LightweightAiCatalogItem[] {
  return catalogItems
    .filter((item) => !item.deleted)
    .map((item) => ({
      id: item.id,
      name: item.name,
      sku: item.sku,
      category: item.category,
      unitPrice: item.unitPrice,
      unit: item.unit,
      ...(item.description !== undefined ? { description: item.description } : {}),
      ...(item.material !== undefined ? { material: item.material } : {}),
      ...(item.weight !== undefined ? { weight: item.weight } : {}),
    }));
}

/**
 * Guards recorded audio blobs against exceeding the 2.8 MB raw limit
 * (which expands to ~3.73 MB as base64 JSON, staying safely under Vercel's 4.5 MB limit).
 */
export function validateVoiceAudioBlobSize(sizeBytes: number): VoiceAudioSizeValidation {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      valid: false,
      error: 'No audio was captured. Please try recording again or type your dictation below.',
    };
  }
  if (sizeBytes > MAX_AI_VOICE_AUDIO_BYTES) {
    return {
      valid: false,
      error:
        'Voice recording exceeds the 2.8 MB upload limit. Please record a shorter clip or use live speech dictation / text input instead.',
    };
  }
  return { valid: true };
}
