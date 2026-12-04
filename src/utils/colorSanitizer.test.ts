import test from 'node:test';
import assert from 'node:assert/strict';
import {
  oklabToSrgb,
  oklchToSrgb,
  sanitizeCssColors,
} from './colorSanitizer.ts';

test('oklabToSrgb converts white, black, and blue tones accurately to sRGB', () => {
  const white = oklabToSrgb(1, 0, 0, 1);
  assert.deepEqual(white, { r: 255, g: 255, b: 255, a: 1 });

  const black = oklabToSrgb(0, 0, 0, 1);
  assert.deepEqual(black, { r: 0, g: 0, b: 0, a: 1 });

  const slate = oklabToSrgb(0.55, -0.02, -0.04, 0.8);
  assert.ok(slate.r >= 0 && slate.r <= 255);
  assert.ok(slate.g >= 0 && slate.g <= 255);
  assert.ok(slate.b >= 0 && slate.b <= 255);
  assert.equal(slate.a, 0.8);
});

test('oklchToSrgb converts Tailwind v4 sky/cyan colors without throwing', () => {
  const sky600 = oklchToSrgb(0.588, 0.158, 241.966, 1);
  assert.ok(sky600.b > sky600.r, 'sky-600 should be predominantly blue');
  assert.ok(sky600.b > 180);
});

test('sanitizeCssColors replaces oklab, oklch, color-mix, and gradient interpolation hints', () => {
  const tailwindV4Css = `
    .bg-sky { background-color: oklch(68.5% 0.169 237.323); }
    .ring-tint { border-color: oklab(0.55 -0.05 -0.12 / 0.4); }
    .mixed { background: color-mix(in oklab, rgb(14, 165, 233) 20%, transparent); }
    .grad { background-image: linear-gradient(90deg in oklab, oklch(0.7 0.15 210), oklch(0.5 0.2 250)); }
    .custom-var { --color-primary: #0077b6; }
  `;

  const sanitized = sanitizeCssColors(tailwindV4Css);
  assert.equal(/oklab/i.test(sanitized), false, 'must strip every oklab reference');
  assert.equal(/oklch/i.test(sanitized), false, 'must strip every oklch reference');
  assert.equal(/color-mix/i.test(sanitized), false, 'must strip every color-mix reference');
  assert.match(sanitized, /--color-primary:\s*#0077b6/, 'must preserve CSS custom properties');
  assert.match(sanitized, /rgba\(14,\s*165,\s*233,\s*0\.2\)/, 'color-mix 20% with transparent produces 0.2 alpha');
});

test('sanitizeCssColors handles nested color-mix with oklch and unresolved CSS vars gracefully', () => {
  const css = `
    .a { color: color-mix(in oklab, oklch(0.6 0.18 240) 50%, #ffffff 50%); }
    .b { background: color-mix(in oklab, var(--tw-ring-color) 30%, transparent); }
  `;
  const sanitized = sanitizeCssColors(css);
  assert.equal(/oklab|oklch|color-mix/i.test(sanitized), false);
  assert.match(sanitized, /\.a \{ color: rgb\(/);
  assert.match(sanitized, /\.b \{ background: rgba\(/);
});
