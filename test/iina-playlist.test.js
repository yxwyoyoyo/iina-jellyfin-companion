import assert from 'node:assert/strict';
import test from 'node:test';

import { createIinaPlaylistLoader } from '../src/lib/iina-playlist.js';

test('loads titled season entries and preserves the current episode position', () => {
  const writes = [];
  const commands = [];
  const properties = [];
  const loader = createIinaPlaylistLoader({
    file: { write: (path, content) => writes.push({ path, content }) },
    utils: { resolvePath: (path) => `/resolved/${path.slice(1)}` },
    mpv: {
      command: (name, args) => commands.push({ name, args }),
      set: (name, value) => properties.push({ name, value })
    }
  });

  const season = {
    currentIndex: 1,
    episodes: [
      { title: 'Episode 1', url: 'https://media.test/1' },
      { title: 'Episode 2', url: 'https://media.test/2' },
      { title: 'Episode 3\nSpecial', url: 'https://media.test/3' }
    ]
  };
  loader.clearCurrentTitle();
  loader.setCurrentTitle(season);
  loader.loadSeason(season);

  assert.equal(writes[0].path, '@tmp/jellyfin-season.m3u');
  assert.deepEqual(properties, [
    { name: 'force-media-title', value: '' },
    { name: 'force-media-title', value: 'Episode 2' }
  ]);
  assert.equal(
    writes[0].content,
    '#EXTM3U\n#EXTINF:-1,Episode 1\nhttps://media.test/1\n'
      + '#EXTINF:-1,Episode 3 Special\nhttps://media.test/3\n'
  );
  assert.deepEqual(commands, [
    {
      name: 'loadlist',
      args: ['/resolved/tmp/jellyfin-season.m3u', 'append']
    },
    {
      name: 'playlist-move',
      args: ['1', '0']
    }
  ]);
});

test('moves every preceding episode before a later current episode', () => {
  const commands = [];
  const loader = createIinaPlaylistLoader({
    file: { write: () => {} },
    utils: { resolvePath: (path) => path },
    mpv: {
      command: (name, args) => commands.push({ name, args }),
      set: () => {}
    }
  });

  loader.loadSeason({
    currentIndex: 3,
    episodes: [
      { title: 'Episode 1', url: '1' },
      { title: 'Episode 2', url: '2' },
      { title: 'Episode 3', url: '3' },
      { title: 'Episode 4', url: '4' },
      { title: 'Episode 5', url: '5' }
    ]
  });

  assert.deepEqual(commands.slice(1), [
    { name: 'playlist-move', args: ['1', '0'] },
    { name: 'playlist-move', args: ['2', '1'] },
    { name: 'playlist-move', args: ['3', '2'] }
  ]);
});
