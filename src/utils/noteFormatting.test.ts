import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNoteBulletLine,
  isStandaloneNoteHeading,
  parseInlineNoteFormatting,
  parseNoteBlock,
  stripMarkdownSyntaxForMeasure,
} from './noteFormatting';

test('parseInlineNoteFormatting parses bold and italic without showing literal markers', () => {
  assert.deepEqual(
    parseInlineNoteFormatting('Please confirm **delivery date** by *Friday* morning.'),
    [
      { type: 'text', text: 'Please confirm ' },
      { type: 'bold', text: 'delivery date' },
      { type: 'text', text: ' by ' },
      { type: 'italic', text: 'Friday' },
      { type: 'text', text: ' morning.' },
    ]
  );

  // Math multiplication with spaces around * must remain literal text
  assert.deepEqual(parseInlineNoteFormatting('Quantity is 5 * 10 = 50 pairs'), [
    { type: 'text', text: 'Quantity is 5 * 10 = 50 pairs' },
  ]);

  // Unclosed markers remain literal plain text safely
  assert.deepEqual(parseInlineNoteFormatting('Note: **pending confirmation'), [
    { type: 'text', text: 'Note: **pending confirmation' },
  ]);

  // Raw HTML-like strings stay inert text tokens (zero HTML execution)
  assert.deepEqual(parseInlineNoteFormatting('<script>alert(1)</script> **safe**'), [
    { type: 'text', text: '<script>alert(1)</script> ' },
    { type: 'bold', text: 'safe' },
  ]);
});

test('isStandaloneNoteHeading and parseNoteBlock detect bold and hash subheadings cleanly', () => {
  assert.equal(isStandaloneNoteHeading('**Samples**'), true);
  assert.equal(isStandaloneNoteHeading('**Appreciation:**'), true);
  assert.equal(isStandaloneNoteHeading('## Delivery Schedule'), true);
  assert.equal(isStandaloneNoteHeading('- **Samples** included'), false);
  assert.equal(isStandaloneNoteHeading('**Samples** will be dispatched tomorrow.'), false);

  const heading = parseNoteBlock('**Samples**');
  assert.equal(heading.kind, 'heading');
  assert.equal(heading.content, 'Samples');
  assert.deepEqual(heading.lines, [[{ type: 'text', text: 'Samples' }]]);

  const colonHeading = parseNoteBlock('**Appreciation:**');
  assert.equal(colonHeading.kind, 'heading');
  assert.equal(colonHeading.content, 'Appreciation:');
});

test('isNoteBulletLine and parseNoteBlock parse hyphen and bullet-dot rows with inline formatting', () => {
  assert.equal(isNoteBulletLine('- Cotton knitted gloves'), true);
  assert.equal(isNoteBulletLine('• PVC dotted grip gloves'), true);
  assert.equal(isNoteBulletLine('Regular paragraph text'), false);

  const bullet = parseNoteBlock('- **10G Cotton Gloves** — *Export Grade*');
  assert.equal(bullet.kind, 'bullet');
  assert.deepEqual(bullet.lines, [
    [
      { type: 'bold', text: '10G Cotton Gloves' },
      { type: 'text', text: ' — ' },
      { type: 'italic', text: 'Export Grade' },
    ],
  ]);
});

test('parseNoteBlock preserves tightly grouped multi-line paragraphs such as closing sign-offs', () => {
  const block = parseNoteBlock('Yours faithfully,\n**Wings Enterprises (Pvt) Ltd**');
  assert.equal(block.kind, 'paragraph');
  assert.equal(block.lines.length, 2);
  assert.deepEqual(block.lines[0], [{ type: 'text', text: 'Yours faithfully,' }]);
  assert.deepEqual(block.lines[1], [{ type: 'bold', text: 'Wings Enterprises (Pvt) Ltd' }]);
  assert.equal(
    stripMarkdownSyntaxForMeasure('Yours faithfully,\n**Wings Enterprises (Pvt) Ltd**'),
    'Yours faithfully,\nWings Enterprises (Pvt) Ltd'
  );
});
