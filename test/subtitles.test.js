import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createSubtitleLoader,
  extensionForStream,
  subtitleStreams,
  subtitleUrl
} from '../src/lib/subtitles.js';

test('downloads external streams and leaves embedded tracks in direct play', () => {
  const mediaSource = {
    Id: 'source-1',
    MediaStreams: [
      { Type: 'Video', Index: 0 },
      { Type: 'Subtitle', Index: 2, Codec: 'subrip', IsTextSubtitleStream: true, IsExternal: false },
      { Type: 'Subtitle', Index: 3, Codec: 'hdmv_pgs_subtitle', IsTextSubtitleStream: false, IsExternal: true }
    ]
  };
  const result = subtitleStreams({ MediaSources: [mediaSource] });
  assert.equal(result.mediaSource, mediaSource);
  assert.deepEqual(result.streams.map((stream) => stream.Index), [3]);
});

test('uses compatible subtitle extensions', () => {
  assert.equal(extensionForStream({ Codec: 'ass', IsTextSubtitleStream: true }), 'ass');
  assert.equal(extensionForStream({ Codec: 'webvtt', IsTextSubtitleStream: true }), 'vtt');
  assert.equal(extensionForStream({ Codec: 'hdmv_pgs_subtitle', IsTextSubtitleStream: false }), 'sup');
});

test('builds the unified Jellyfin subtitle stream URL', () => {
  assert.equal(
    subtitleUrl(
      { serverBase: 'https://media.test/jellyfin', itemId: 'item', apiKey: 'secret' },
      'source',
      { Index: 4, Codec: 'subrip', IsTextSubtitleStream: true }
    ),
    'https://media.test/jellyfin/Videos/item/source/Subtitles/4/Stream.srt?api_key=secret'
  );
});

test('downloads and loads external subtitle streams sequentially', async () => {
  const events = [];
  const loader = createSubtitleLoader({
    http: { download: async (url, path) => events.push(['download', url, path]) },
    utils: { resolvePath: (path) => `/resolved/${path}` },
    core: { subtitle: { loadTrack: (path) => events.push(['load', path]) } },
    log: () => {}
  });
  const result = await loader.load({
    context: { serverBase: 'https://media.test', itemId: 'item', apiKey: 'secret' },
    playbackInfo: {
      MediaSources: [{
        Id: 'source',
        MediaStreams: [
          { Type: 'Subtitle', Index: 2, Codec: 'subrip', Language: 'eng', IsTextSubtitleStream: true, IsExternal: true },
          { Type: 'Subtitle', Index: 3, Codec: 'ass', Language: 'chi', IsTextSubtitleStream: true, IsExternal: true }
        ]
      }]
    },
    isCurrent: () => true
  });

  assert.deepEqual(result, { loaded: 2, failed: 0, total: 2 });
  assert.deepEqual(events.map((event) => event[0]), ['download', 'load', 'download', 'load']);
});

test('serializes generations and skips stale queued subtitle work', async () => {
  const events = [];
  let releaseFirst;
  const firstDownload = new Promise((resolve) => { releaseFirst = resolve; });
  let downloadCount = 0;
  const loader = createSubtitleLoader({
    http: {
      download: async (url) => {
        events.push(url.includes('/old/') ? 'old-download' : 'new-download');
        downloadCount += 1;
        if (downloadCount === 1) await firstDownload;
      }
    },
    utils: { resolvePath: (path) => path },
    core: { subtitle: { loadTrack: () => events.push('load') } },
    log: () => {}
  });
  const info = (id) => ({
    MediaSources: [{
      Id: id,
      MediaStreams: [
        { Type: 'Subtitle', Index: 2, Codec: 'subrip', IsTextSubtitleStream: true, IsExternal: true },
        { Type: 'Subtitle', Index: 3, Codec: 'subrip', IsTextSubtitleStream: true, IsExternal: true }
      ]
    }]
  });

  const oldJob = loader.load({
    context: { serverBase: 'https://media.test', itemId: 'old', apiKey: 'secret' },
    playbackInfo: info('old'),
    isCurrent: () => true
  });
  while (events.length === 0) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  const newJob = loader.load({
    context: { serverBase: 'https://media.test', itemId: 'new', apiKey: 'secret' },
    playbackInfo: info('new'),
    isCurrent: () => true
  });
  releaseFirst();
  await Promise.all([oldJob, newJob]);

  assert.deepEqual(events, ['old-download', 'new-download', 'load', 'new-download', 'load']);
});
