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

test('returns an ordered playable season playlist', async () => {
  const urls = [];
  const api = createJellyfinApi({
    deviceId: 'test-device',
    http: {
      get: async (url) => {
        urls.push(url);
        if (url.includes('/Users/Me')) return { statusCode: 200, data: { Id: 'user-id' } };
        if (url.includes('/Users/user-id/Items/episode-2')) {
          return {
            statusCode: 200,
            data: { Id: 'episode-2', Type: 'Episode', SeriesId: 'series', SeasonId: 'season' }
          };
        }
        return {
          statusCode: 200,
          data: {
            Items: [
              { Id: 'episode-1', Type: 'Episode', Name: 'One' },
              { Id: 'missing', Type: 'Episode', Name: 'Missing', LocationType: 'Virtual' },
              { Id: 'episode-2', Type: 'Episode', Name: 'Two' }
            ]
          }
        };
      }
    }
  });

  const result = await api.getSeasonPlaylist({
    serverBase: 'https://media.test/jellyfin',
    apiKey: 'secret',
    itemId: 'episode-2'
  });

  assert.equal(
    urls.at(-1),
    'https://media.test/jellyfin/Shows/series/Episodes?UserId=user-id&SeasonId=season&api_key=secret'
  );
  assert.equal(result.currentIndex, 1);
  assert.deepEqual(result.episodes, [
    {
      id: 'episode-1',
      title: 'One',
      url: 'https://media.test/jellyfin/Items/episode-1/Download?api_key=secret'
    },
    {
      id: 'episode-2',
      title: 'Two',
      url: 'https://media.test/jellyfin/Items/episode-2/Download?api_key=secret'
    }
  ]);
});

test('shares the account lookup across concurrent playback and playlist setup', async () => {
  let userRequests = 0;
  const api = createJellyfinApi({
    deviceId: 'test-device',
    http: {
      get: async (url) => {
        if (url.includes('/Users/Me')) {
          userRequests += 1;
          await new Promise((resolve) => setImmediate(resolve));
          return { statusCode: 200, data: { Id: 'user-id' } };
        }
        if (url.includes('/Users/user-id/Items/episode')) {
          return { statusCode: 200, data: { Id: 'episode', Type: 'Movie' } };
        }
        return { statusCode: 200, data: { PlaySessionId: 'session', MediaSources: [] } };
      }
    }
  });
  const concurrentContext = {
    serverBase: 'https://media.test',
    apiKey: 'secret',
    itemId: 'episode'
  };

  await Promise.all([
    api.getPlaybackInfo(concurrentContext),
    api.getSeasonPlaylist(concurrentContext)
  ]);

  assert.equal(userRequests, 1);
});
