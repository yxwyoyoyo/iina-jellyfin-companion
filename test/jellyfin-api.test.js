import assert from 'node:assert/strict';
import test from 'node:test';

import { createJellyfinApi, secondsToTicks } from '../src/lib/jellyfin-api.js';

test('converts playback seconds to Jellyfin ticks', () => {
  assert.equal(secondsToTicks(12.5), 125_000_000);
  assert.equal(secondsToTicks(-1), 0);
});

test('reports progress using Jellyfin session fields', async () => {
  const requests = [];
  const api = createJellyfinApi({
    deviceId: 'test-device',
    http: {
      post: async (url, options) => {
        requests.push({ url, options });
        return { statusCode: 204 };
      }
    }
  });

  await api.reportProgress({
    serverBase: 'https://media.test/jellyfin',
    apiKey: 'secret',
    itemId: 'item',
    mediaSourceId: 'source',
    playSessionId: 'session'
  }, 42.25, true);

  assert.equal(
    requests[0].url,
    'https://media.test/jellyfin/Sessions/Playing/Progress?api_key=secret'
  );
  assert.deepEqual(requests[0].options.data, {
    ItemId: 'item',
    MediaSourceId: 'source',
    PlaySessionId: 'session',
    PositionTicks: 422_500_000,
    IsPaused: true,
    CanSeek: true,
    PlayMethod: 'DirectPlay'
  });
});

test('resolves the URL account before requesting PlaybackInfo', async () => {
  const urls = [];
  const api = createJellyfinApi({
    deviceId: 'test-device',
    http: {
      get: async (url) => {
        urls.push(url);
        if (url.includes('/Users/Me')) return { statusCode: 200, data: { Id: 'user-id' } };
        return { statusCode: 200, data: { PlaySessionId: 'session', MediaSources: [] } };
      }
    }
  });

  const context = { serverBase: 'https://media.test', apiKey: 'secret', itemId: 'item' };
  await api.getPlaybackInfo(context);
  await api.getPlaybackInfo(context);

  assert.equal(urls.filter((url) => url.includes('/Users/Me')).length, 1);
  assert.equal(
    urls.at(-1),
    'https://media.test/Items/item/PlaybackInfo?api_key=secret&UserId=user-id'
  );
});
