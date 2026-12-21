import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_VOICE_OPTIONS,
  DEFAULT_AI_VOICE,
  DEFAULT_FEMALE_VOICE,
  DEFAULT_MALE_VOICE,
  detectVoiceSwitchIntent,
  formatVoiceSwitchConfirmation,
  resolveRequestedAiVoice,
  sanitizeVoiceName,
} from './aiVoiceConfig';

test('AI_VOICE_OPTIONS includes all 6 Gemini voices grouped into 3 male and 3 female', () => {
  const male = AI_VOICE_OPTIONS.filter((v) => v.gender === 'male').map((v) => v.name);
  const female = AI_VOICE_OPTIONS.filter((v) => v.gender === 'female').map((v) => v.name);

  assert.deepEqual(male.sort(), ['Charon', 'Fenrir', 'Puck']);
  assert.deepEqual(female.sort(), ['Aoede', 'Kore', 'Zephyr']);
  assert.equal(DEFAULT_MALE_VOICE, 'Charon');
  assert.equal(DEFAULT_FEMALE_VOICE, 'Zephyr');
});

test('sanitizeVoiceName validates allowlist case-insensitively and falls back safely', () => {
  assert.equal(sanitizeVoiceName('charon'), 'Charon');
  assert.equal(sanitizeVoiceName('  FENRIR '), 'Fenrir');
  assert.equal(sanitizeVoiceName('Kore'), 'Kore');
  assert.equal(sanitizeVoiceName('InvalidVoice'), DEFAULT_AI_VOICE);
  assert.equal(sanitizeVoiceName(undefined, 'Charon'), 'Charon');
  assert.equal(sanitizeVoiceName(null), DEFAULT_AI_VOICE);
});

test('detectVoiceSwitchIntent handles Sinhala, Singlish, and English voice change phrases', () => {
  assert.deepEqual(
    detectVoiceSwitchIntent('ඔයාගේ කටහඬ පිරිමි කෙනෙක්ට වෙනස් කරන්න'),
    { voiceName: 'Charon', gender: 'male' }
  );
  assert.deepEqual(
    detectVoiceSwitchIntent('ගැහැණු කටහඬකට මාරු කරන්න'),
    { voiceName: 'Zephyr', gender: 'female' }
  );
  assert.deepEqual(
    detectVoiceSwitchIntent('pirimi katahandak danna'),
    { voiceName: 'Charon', gender: 'male' }
  );
  assert.deepEqual(
    detectVoiceSwitchIntent('Switch to a male voice'),
    { voiceName: 'Charon', gender: 'male' }
  );
  assert.deepEqual(
    detectVoiceSwitchIntent('Change to a female voice please'),
    { voiceName: 'Zephyr', gender: 'female' }
  );
  assert.deepEqual(
    detectVoiceSwitchIntent('Use Fenrir'),
    { voiceName: 'Fenrir', gender: 'male' }
  );
  assert.deepEqual(
    detectVoiceSwitchIntent('Switch voice to Aoede'),
    { voiceName: 'Aoede', gender: 'female' }
  );
});

test('detectVoiceSwitchIntent ignores normal ERP quotation/catalog requests without false triggers', () => {
  assert.equal(detectVoiceSwitchIntent('Create a quotation for 500 pairs of male work gloves'), null);
  assert.equal(detectVoiceSwitchIntent('Add a new client Mr. Kamal Perera from Katunayake'), null);
  assert.equal(detectVoiceSwitchIntent('Switch workspace to invoice mode'), null);
  assert.equal(detectVoiceSwitchIntent('Change discount to 10% for female staff uniforms'), null);
});

test('resolveRequestedAiVoice resolves explicit names (including Orion alias), genders, and prompt text', () => {
  assert.equal(resolveRequestedAiVoice({ voiceName: 'Puck' }), 'Puck');
  assert.equal(resolveRequestedAiVoice({ voiceName: 'Orion' }), 'Puck');
  assert.equal(sanitizeVoiceName('orion'), 'Puck');
  assert.deepEqual(detectVoiceSwitchIntent('Switch to Orion'), {
    voiceName: 'Puck',
    gender: 'male',
  });
  assert.equal(resolveRequestedAiVoice({ gender: 'male' }), 'Charon');
  assert.equal(resolveRequestedAiVoice({ gender: 'female' }), 'Zephyr');
  assert.equal(resolveRequestedAiVoice({ voiceName: 'male' }), 'Charon');
  assert.equal(
    resolveRequestedAiVoice({ promptText: 'ඔයාගේ කටහඬ පිරිමි කෙනෙක්ට වෙනස් කරන්න' }),
    'Charon'
  );
  assert.equal(resolveRequestedAiVoice({ promptText: 'Hello there' }), null);
});

test('formatVoiceSwitchConfirmation produces Sinhala or English feedback and displays Orion instead of Puck', () => {
  const puckOpt = AI_VOICE_OPTIONS.find((v) => v.name === 'Puck');
  assert.equal(puckOpt?.label, 'Orion');
  assert.equal(
    AI_VOICE_OPTIONS.some((v) => v.label.toLowerCase() === 'puck'),
    false
  );
  assert.match(formatVoiceSwitchConfirmation('Charon', 'en-US'), /Charon.*male/i);
  assert.match(formatVoiceSwitchConfirmation('Charon', 'si-LK'), /Charon.*පිරිමි/);
  assert.match(formatVoiceSwitchConfirmation('Zephyr', 'si-LK'), /Zephyr.*ගැහැණු/);
  const orionEn = formatVoiceSwitchConfirmation('Puck', 'en-US');
  assert.match(orionEn, /Orion.*male/i);
  assert.equal(orionEn.toLowerCase().includes('puck'), false);
  const orionSi = formatVoiceSwitchConfirmation('Puck', 'si-LK');
  assert.match(orionSi, /Orion.*පිරිමි/);
  assert.equal(orionSi.toLowerCase().includes('puck'), false);
});

