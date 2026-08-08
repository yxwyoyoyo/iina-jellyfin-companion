import assert from 'node:assert/strict';
import test from 'node:test';

import { appendApiKey, parseJellyfinUrl } from '../src/lib/url.js';

test('parses Jellyfin download URLs', () => {
  assert.deepEqual(
    parseJellyfinUrl('https://media.test/Items/abc123/Download?api_key=secret-token'),
    {
      serverBase: 'https://media.test',
      itemId: 'abc123',
      apiKey: 'secret-token'
    }
  );
});

test('preserves Jellyfin base paths', () => {
  assert.deepEqual(
    parseJellyfinUrl('https://media.test/jellyfin/Items/episode-1/Download?api_key=a%2Bb'),
    {
      serverBase: 'https://media.test/jellyfin',
      itemId: 'episode-1',
      apiKey: 'a+b'
    }
  );
});

test('rejects non-Jellyfin and unauthenticated URLs', () => {
  assert.equal(parseJellyfinUrl('https://media.test/video.mp4'), null);
  assert.equal(parseJellyfinUrl('https://media.test/Items/abc/Download'), null);
});

test('appends encoded API keys', () => {
  assert.equal(appendApiKey('https://media.test/path', 'a+b'), 'https://media.test/path?api_key=a%2Bb');
});

