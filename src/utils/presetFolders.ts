import type { TemplatePreset } from '../types';

export const SYSTEM_PRESET_FOLDERS = ['A4 Standard', 'Engineering', 'Custom'] as const;
export type SystemPresetFolder = (typeof SYSTEM_PRESET_FOLDERS)[number];

export interface PresetFolderMeta {
  name: string;
  description: string;
  isSystem: boolean;
}

export interface PresetFolderGroup extends PresetFolderMeta {
  id: string;
  presets: TemplatePreset[];
}

export const SYSTEM_FOLDER_DESCRIPTIONS: Record<SystemPresetFolder, string> = {
  'A4 Standard': 'Official quotations, commercial invoices, and standard corporate notes',
  Engineering: 'Technical spec sheets, industrial proformas, logistics & QA templates',
  Custom: 'User-created presets, AI-designed layouts, and empty letterheads',
};

const CUSTOM_FOLDERS_STORAGE_KEY = 'wings_preset_custom_folders_v1';

export function normalizeFolderName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function resolvePresetFolder(preset: TemplatePreset): string {
  const explicit = normalizeFolderName(preset.config?.folder);
  if (explicit) {
    const matchedSystem = SYSTEM_PRESET_FOLDERS.find(
      (f) => f.toLowerCase() === explicit.toLowerCase()
    );
    return matchedSystem || explicit;
  }

  const haystack = [
    preset.category || '',
    preset.name || '',
    ...(Array.isArray(preset.tags) ? preset.tags : []),
    preset.layoutStyle || '',
  ]
    .join(' ')
    .toLowerCase();

  // Engineering / Technical / Industrial / Export Logistics
  if (
    /\b(engineering|technical|spec|specification|catalog|proforma|logistics|dispatch|industrial|qa|en388|iso|cad|blueprint)\b/.test(
      haystack
    )
  ) {
    return 'Engineering';
  }

  // Custom / AI Generated / Letterhead / Client-specific / Bespoke
  if (
    preset.config?.emptyLetterheadMode ||
    /\b(custom|ai generated|letterhead|client-specific|bespoke|draft|liquid glass)\b/.test(
      haystack
    )
  ) {
    return 'Custom';
  }

  // Official / Standard Quotation / Invoice / Note
  if (
    preset.isOfficial ||
    /\b(official|standard|a4|quotation|invoice|note|formal|commercial)\b/.test(haystack)
  ) {
    return 'A4 Standard';
  }

  return 'Custom';
}

export function getAllAvailableFolders(
  presets: TemplatePreset[],
  extraFolders: string[] = []
): string[] {
  const seen = new Map<string, string>();
  for (const sys of SYSTEM_PRESET_FOLDERS) {
    seen.set(sys.toLowerCase(), sys);
  }
  for (const raw of extraFolders) {
    const clean = normalizeFolderName(raw);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), clean);
    }
  }
  for (const preset of presets) {
    const folder = resolvePresetFolder(preset);
    if (folder && !seen.has(folder.toLowerCase())) {
      seen.set(folder.toLowerCase(), folder);
    }
  }
  const systemList: string[] = [...SYSTEM_PRESET_FOLDERS];
  const customList = Array.from(seen.values())
    .filter((name) => !SYSTEM_PRESET_FOLDERS.includes(name as SystemPresetFolder))
    .sort((a, b) => a.localeCompare(b));
  return [...systemList, ...customList];
}

export function groupPresetsByFolder(
  presets: TemplatePreset[],
  extraFolders: string[] = [],
  includeEmptySystemFolders = true
): PresetFolderGroup[] {
  const allFolders = getAllAvailableFolders(presets, extraFolders);
  const buckets = new Map<string, TemplatePreset[]>();
  for (const folder of allFolders) {
    buckets.set(folder.toLowerCase(), []);
  }

  for (const preset of presets) {
    const folder = resolvePresetFolder(preset);
    const key = folder.toLowerCase();
    const list = buckets.get(key) || [];
    list.push(preset);
    buckets.set(key, list);
  }

  const groups: PresetFolderGroup[] = [];
  for (const folderName of allFolders) {
    const key = folderName.toLowerCase();
    const items = buckets.get(key) || [];
    const isSystem = SYSTEM_PRESET_FOLDERS.includes(folderName as SystemPresetFolder);
    if (items.length === 0 && !includeEmptySystemFolders && !extraFolders.some((f) => f.toLowerCase() === key)) {
      continue;
    }
    groups.push({
      id: `folder_${key.replace(/[^a-z0-9]+/g, '_')}`,
      name: folderName,
      description: isSystem
        ? SYSTEM_FOLDER_DESCRIPTIONS[folderName as SystemPresetFolder]
        : 'Custom user-organized preset folder',
      isSystem,
      presets: items,
    });
  }
  return groups;
}

export function loadCustomFolders(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_FOLDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeFolderName(item))
      .filter((name) => Boolean(name) && !SYSTEM_PRESET_FOLDERS.includes(name as SystemPresetFolder));
  } catch {
    return [];
  }
}

export function saveCustomFolders(folders: string[]): string[] {
  const cleaned = Array.from(
    new Set(
      folders
        .map((f) => normalizeFolderName(f))
        .filter((name) => Boolean(name) && !SYSTEM_PRESET_FOLDERS.includes(name as SystemPresetFolder))
    )
  );
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CUSTOM_FOLDERS_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // ignore storage quota
    }
  }
  return cleaned;
}
