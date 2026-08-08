import assert from 'node:assert/strict';
import test from 'node:test';

import { createSeasonPlaylist } from '../src/lib/season-playlist.js';

const context = {
  serverBase: 'https://media.test',
  apiKey: 'secret',
  itemId: 'episode-2'
};

function episode(id) {
  return {
    id,
    title: id,
    url: `https://media.test/Items/${id}/Download?api_key=secret`
  };
}

function fakePlaylist(currentUrl) {
  const entries = [{ filename: currentUrl, isPlaying: true }];
  return {
    entries,
    list: () => entries,
    add: (url, at) => {
      const entry = { filename: url, isPlaying: false };
      if (at === -1) entries.push(entry);
      else entries.splice(at, 0, entry);
      return entry;
    },
    remove: (index) => entries.splice(index, 1)[0]
  };
}

test('builds an ordered season playlist around the playing episode', async () => {
  const playlist = fakePlaylist('https://media.test/Items/episode-2/Download?api_key=secret');
  const controller = createSeasonPlaylist({
    api: {
      getSeasonPlaylist: async () => ({
        key: 'season',
        currentIndex: 1,
        episodes: [episode('episode-1'), episode('episode-2'), episode('episode-3')]
      })
    },
    playlist,
    log: () => {}
  });

  assert.deepEqual(await controller.populate(context), { added: 2, total: 3 });
  assert.deepEqual(
    playlist.entries.map((entry) => entry.filename.match(/Items\/([^/]+)/)[1]),
    ['episode-1', 'episode-2', 'episode-3']
  );
  assert.equal(playlist.entries.findIndex((entry) => entry.isPlaying), 1);
});

test('does not duplicate the playlist when the next episode loads', async () => {
  let requests = 0;
  const titles = [];
  const playlist = fakePlaylist('https://media.test/Items/episode-2/Download?api_key=secret');
  const controller = createSeasonPlaylist({
    api: {
      getSeasonPlaylist: async () => {
        requests += 1;
        return {
          key: 'season',
          currentIndex: 1,
          episodes: [episode('episode-1'), episode('episode-2'), episode('episode-3')]
        };
      }
    },
    playlist,
    setCurrentTitle: (season) => titles.push(season.episodes[season.currentIndex].title),
    log: () => {}
  });

  await controller.populate(context);
  playlist.entries.forEach((entry) => { entry.isPlaying = false; });
  playlist.entries[2].isPlaying = true;
  assert.deepEqual(
    await controller.populate({ ...context, itemId: 'episode-3' }),
    { added: 0, total: 3, reused: true }
  );
  assert.equal(requests, 1);
  assert.equal(playlist.entries.length, 3);
  assert.deepEqual(titles, ['episode-2', 'episode-3']);
});

test('does not overwrite an existing IINA playlist', async () => {
  const playlist = fakePlaylist('https://media.test/Items/episode-2/Download?api_key=secret');
  playlist.entries.push({ filename: 'https://example.test/custom.mp4', isPlaying: false });
  const logs = [];
  const controller = createSeasonPlaylist({
    api: {
      getSeasonPlaylist: async () => ({
        key: 'season',
        currentIndex: 1,
        episodes: [episode('episode-1'), episode('episode-2')]
      })
    },
    playlist,
    log: (message) => logs.push(message)
  });

  assert.deepEqual(await controller.populate(context), { added: 0, total: 2 });
  assert.equal(playlist.entries.length, 2);
  assert.match(logs[0], /already in use/);
});

test('repairs a reversed season playlist with a duplicate current episode', async () => {
  const playlist = fakePlaylist('https://media.test/Items/episode-3/Download?api_key=secret');
  playlist.entries.unshift(
    { filename: episode('episode-3').url, isPlaying: false },
    { filename: episode('episode-2').url, isPlaying: false },
    { filename: episode('episode-1').url, isPlaying: false }
  );
  const controller = createSeasonPlaylist({
    api: {
      getSeasonPlaylist: async () => ({
        key: 'season',
        currentIndex: 2,
        episodes: [episode('episode-1'), episode('episode-2'), episode('episode-3')]
      })
    },
    playlist,
    log: () => {}
  });

  assert.deepEqual(await controller.populate({ ...context, itemId: 'episode-3' }), {
    added: 2,
    total: 3
  });
  assert.deepEqual(
    playlist.entries.map((entry) => entry.filename.match(/Items\/([^/]+)/)[1]),
    ['episode-1', 'episode-2', 'episode-3']
  );
  assert.equal(playlist.entries[2].isPlaying, true);
});
