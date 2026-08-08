import assert from 'node:assert/strict';
import test from 'node:test';

import {
  downloadAllSubtitles,
  extensionForStream,
  subtitleStreams,
  subtitleUrl
} from '../src/lib/subtitles.js';

test('discovers every subtitle stream from the selected media source', () => {
  const mediaSource = {
    Id: 'source-1',
    MediaStreams: [
      { Type: 'Video', Index: 0 },
      { Type: 'Subtitle', Index: 2, Codec: 'subrip', IsTextSubtitleStream: true },
      { Type: 'Subtitle', Index: 3, Codec: 'hdmv_pgs_subtitle', IsTextSubtitleStream: false }
    ]
  };
  const result = subtitleStreams({ MediaSources: [mediaSource] });
  assert.equal(result.mediaSource, mediaSource);
  assert.deepEqual(result.streams.map((stream) => stream.Index), [2, 3]);
});

test('uses compatible subtitle extensions', () => {
  assert.equal(extensionForStream({ Codec: 'ass', IsTextSubtitleStream: true }), 'srt');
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

test('downloads and loads all subtitle streams sequentially', async () => {
  const events = [];
  const result = await downloadAllSubtitles({
    context: { serverBase: 'https://media.test', itemId: 'item', apiKey: 'secret' },
    playbackInfo: {
      MediaSources: [{
        Id: 'source',
        MediaStreams: [
          { Type: 'Subtitle', Index: 2, Codec: 'subrip', Language: 'eng', IsTextSubtitleStream: true },
          { Type: 'Subtitle', Index: 3, Codec: 'subrip', Language: 'chi', IsTextSubtitleStream: true }
        ]
      }]
    },
    http: { download: async (url, path) => events.push(['download', url, path]) },
    utils: { resolvePath: (path) => `/resolved/${path}` },
    core: { subtitle: { loadTrack: (path) => events.push(['load', path]) } },
    isCurrent: () => true,
    log: () => {}
  });

  assert.deepEqual(result, { loaded: 2, failed: 0, total: 2 });
  assert.deepEqual(events.map((event) => event[0]), ['download', 'load', 'download', 'load']);
});
