import { appendApiKey } from './url.js';

function safePart(value) {
  return String(value ?? 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function extensionForStream(stream) {
  if (stream?.IsTextSubtitleStream !== false) return 'srt';

  const codec = String(stream?.Codec ?? '').toLowerCase();
  if (codec.includes('pgs') || codec.includes('hdmv')) return 'sup';
  if (codec.includes('dvd') || codec.includes('dvb')) return 'sub';
  if (codec === 'ass') return 'ass';
  if (codec === 'ssa') return 'ssa';
  if (codec.includes('vtt')) return 'vtt';
  return safePart(codec || 'sub');
}

export function subtitleStreams(playbackInfo) {
  const mediaSource = playbackInfo?.MediaSources?.[0];
  if (!mediaSource) return { mediaSource: null, streams: [] };

  const streams = (mediaSource.MediaStreams ?? []).filter(
    (stream) => stream?.Type === 'Subtitle' && Number.isInteger(Number(stream.Index))
  );
  return { mediaSource, streams };
}

export function subtitleUrl(context, mediaSourceId, stream) {
  const extension = extensionForStream(stream);
  const base = [
    context.serverBase,
    'Videos',
    encodeURIComponent(context.itemId),
    encodeURIComponent(mediaSourceId || context.itemId),
    'Subtitles',
    encodeURIComponent(stream.Index),
    `Stream.${extension}`
  ].join('/');
  return appendApiKey(base, context.apiKey);
}

export async function downloadAllSubtitles({
  context,
  playbackInfo,
  http,
  utils,
  core,
  isCurrent,
  log
}) {
  const { mediaSource, streams } = subtitleStreams(playbackInfo);
  if (!mediaSource || streams.length === 0) return { loaded: 0, failed: 0, total: 0 };

  let loaded = 0;
  let failed = 0;

  for (const stream of streams) {
    if (!isCurrent()) break;

    const extension = extensionForStream(stream);
    const fileName = [
      'jellyfin',
      safePart(context.itemId),
      safePart(mediaSource.Id || context.itemId),
      safePart(stream.Index),
      safePart(stream.Language || 'und')
    ].join('_') + `.${extension}`;
    const localPath = `@tmp/${fileName}`;

    try {
      await http.download(subtitleUrl(context, mediaSource.Id, stream), localPath);
      if (!isCurrent()) break;
      core.subtitle.loadTrack(utils.resolvePath(localPath));
      loaded += 1;
    } catch (error) {
      failed += 1;
      log(`Subtitle ${stream.Index} failed: ${error.message}`);
    }
  }

  return { loaded, failed, total: streams.length };
}

