import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYSTEM_PRESET_FOLDERS,
  getAllAvailableFolders,
  groupPresetsByFolder,
  normalizeFolderName,
  resolvePresetFolder,
} from './presetFolders';
import { buildDefaultPresets } from './defaultPresets';

test('normalizeFolderName trims whitespace and caps length cleanly', () => {
  assert.equal(normalizeFolderName('   Engineering   Specs  '), 'Engineering Specs');
  assert.equal(normalizeFolderName(''), '');
  assert.equal(normalizeFolderName(null), '');
  assert.equal(normalizeFolderName('A'.repeat(60)).length, 40);
});

test('resolvePresetFolder respects explicit config.folder and normalizes system folder casing', () => {
  const presets = buildDefaultPresets('u_test');
  const official = {
    ...presets[0],
    config: { ...presets[0].config, folder: 'engineering' },
  };
  assert.equal(resolvePresetFolder(official), 'Engineering');

  const customFolder = {
    ...presets[0],
    config: { ...presets[0].config, folder: 'Export Tenders' },
  };
  assert.equal(resolvePresetFolder(customFolder), 'Export Tenders');
});

test('resolvePresetFolder intelligently categorizes default presets into A4 Standard, Engineering, and Custom', () => {
  const presets = buildDefaultPresets('u_test');
  const byId = Object.fromEntries(presets.map((p) => [p.id, resolvePresetFolder(p)]));

  assert.equal(byId.preset_wings_official, 'A4 Standard');
  assert.equal(byId.preset_wings_official_invoice, 'A4 Standard');
  assert.equal(byId.preset_note_corporate, 'A4 Standard');
  assert.equal(byId.preset_proforma_invoice, 'Engineering');
  assert.equal(byId.preset_product_summary, 'Engineering');
  assert.equal(byId.preset_note_dispatch, 'Engineering');
  assert.equal(byId.preset_liquid_glass_exec, 'Custom');
  assert.equal(byId.preset_blank_letterhead, 'Custom');
});

test('groupPresetsByFolder groups presets in deterministic order and preserves custom folders', () => {
  const presets = buildDefaultPresets('u_test');
  const groups = groupPresetsByFolder(presets, ['Export Tenders', 'Client VIP']);

  assert.deepEqual(
    groups.slice(0, 3).map((g) => g.name),
    [...SYSTEM_PRESET_FOLDERS]
  );
  assert.ok(groups.some((g) => g.name === 'Engineering' && g.presets.length >= 2));
  assert.ok(groups.some((g) => g.name === 'A4 Standard' && g.presets.length >= 2));
  assert.ok(groups.some((g) => g.name === 'Custom' && g.presets.length >= 2));
  assert.ok(groups.some((g) => g.name === 'Export Tenders' && !g.isSystem));

  const folderList = getAllAvailableFolders(presets, ['Export Tenders']);
  assert.equal(folderList[0], 'A4 Standard');
  assert.equal(folderList[1], 'Engineering');
  assert.equal(folderList[2], 'Custom');
  assert.ok(folderList.includes('Export Tenders'));
});
