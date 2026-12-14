import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAvatarUrlMarkedFailed,
  markAvatarUrlFailed,
  resetFailedAvatarCache,
  sanitizeAvatarUrl,
} from './safeAvatar';

test('sanitizeAvatarUrl allows only valid https:// and data:image/ URLs', () => {
  assert.equal(
    sanitizeAvatarUrl('https://lh3.googleusercontent.com/a/ACg8ocSampleAvatar=s96-c'),
    'https://lh3.googleusercontent.com/a/ACg8ocSampleAvatar=s96-c'
  );
  assert.equal(
    sanitizeAvatarUrl('  data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==  '),
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
  );

  // Rejects empty, insecure, relative, or malformed URLs
  assert.equal(sanitizeAvatarUrl(''), null);
  assert.equal(sanitizeAvatarUrl('   '), null);
  assert.equal(sanitizeAvatarUrl(null), null);
  assert.equal(sanitizeAvatarUrl(undefined), null);
  assert.equal(sanitizeAvatarUrl('http://example.com/photo.png'), null);
  assert.equal(sanitizeAvatarUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeAvatarUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeAvatarUrl('https://localhost/avatar.png'), null);
  assert.equal(sanitizeAvatarUrl('/broken/relative.png'), null);
});

test('failed avatar URL cache remembers broken URLs across checks and clears cleanly', () => {
  resetFailedAvatarCache();
  const brokenUrl = 'https://lh3.googleusercontent.com/a/broken-avatar=s96-c';

  assert.equal(isAvatarUrlMarkedFailed(brokenUrl), false);
  markAvatarUrlFailed(brokenUrl);
  assert.equal(isAvatarUrlMarkedFailed(brokenUrl), true);

  resetFailedAvatarCache();
  assert.equal(isAvatarUrlMarkedFailed(brokenUrl), false);
});
