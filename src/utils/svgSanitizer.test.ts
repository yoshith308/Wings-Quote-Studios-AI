import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvgMarkup } from './svgSanitizer.ts';

describe('sanitizeSvgMarkup', () => {
  it('preserves safe static decorative SVG elements and local gradient references', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 48" preserveAspectRatio="none">
      <defs>
        <linearGradient id="wingsGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#0c4a6e" stop-opacity="1" />
          <stop offset="100%" stop-color="#0284c7" />
        </linearGradient>
      </defs>
      <path d="M0 48 L800 48 L800 12 Q400 32 0 12 Z" fill="url(#wingsGrad)" />
      <rect x="0" y="42" width="800" height="6" fill="#0c4a6e" opacity="0.85" />
    </svg>`;
    const out = sanitizeSvgMarkup(input);
    assert.ok(out.startsWith('<svg '));
    assert.ok(out.endsWith('</svg>'));
    assert.ok(out.includes('viewBox="0 0 800 48"'));
    assert.ok(out.includes('preserveAspectRatio="none"'));
    assert.ok(out.includes('<linearGradient id="wingsGrad"'));
    assert.ok(out.includes('fill="url(#wingsGrad)"'));
    assert.ok(out.includes('<rect '));
  });

  it('strips <script>, <iframe>, <object>, <embed>, and <foreignObject> elements with their bodies', () => {
    const malicious = `<svg viewBox="0 0 100 20">
      <script>alert('xss')</script>
      <iframe src="https://evil.example"></iframe>
      <object data="https://evil.example/x.swf"></object>
      <embed src="https://evil.example/x.swf" />
      <foreignObject width="100" height="20"><body xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror=alert(1)></body></foreignObject>
      <rect x="0" y="0" width="100" height="20" fill="#0284c7" />
    </svg>`;
    const out = sanitizeSvgMarkup(malicious);
    assert.ok(!/script|iframe|object|embed|foreignobject|alert|evil/i.test(out));
    assert.ok(out.includes('<rect x="0" y="0" width="100" height="20" fill="#0284c7" />'));
  });

  it('strips all on* event handlers, javascript: URIs, and href/xlink:href attributes', () => {
    const malicious = `<svg viewBox="0 0 100 20" onload="alert(1)" onclick="fetch('https://evil.test')">
      <a href="javascript:alert(2)" xlink:href="https://evil.test"><rect x="0" y="0" width="10" height="10" /></a>
      <path d="M0 0 L10 10" onmouseover="alert(3)" fill="javascript:alert(4)" stroke="url(https://evil.test/s.svg#a)" />
      <line x1="0" y1="10" x2="100" y2="10" stroke="#0c4a6e" stroke-width="2" />
    </svg>`;
    const out = sanitizeSvgMarkup(malicious);
    assert.ok(!/onload|onclick|onmouseover|javascript:|href|xlink|evil/i.test(out));
    assert.ok(out.includes('<line x1="0" y1="10" x2="100" y2="10" stroke="#0c4a6e" stroke-width="2" />'));
  });

  it('returns empty string for non-SVG input or raw script payloads', () => {
    assert.equal(sanitizeSvgMarkup(''), '');
    assert.equal(sanitizeSvgMarkup(null), '');
    assert.equal(sanitizeSvgMarkup('<script>alert(1)</script>'), '');
    assert.equal(sanitizeSvgMarkup('<img src=x onerror=alert(1)>'), '');
  });
});
