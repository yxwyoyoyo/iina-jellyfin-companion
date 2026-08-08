import { createJellyfinApi } from './lib/jellyfin-api.js';
import { createPlaybackController } from './lib/playback-controller.js';
import { createSubtitleLoader } from './lib/subtitles.js';
import { parseJellyfinUrl } from './lib/url.js';

const { core, event, http, utils, preferences, console } = iina;
const PREFIX = '[Jellyfin Companion]';

function log(message) {
  console.log(`${PREFIX} ${message}`);
}

function deviceId() {
  let value = preferences.get('device_id');
  if (!value) {
    value = `iina-jellyfin-companion-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    preferences.set('device_id', value);
    preferences.sync();
  }
  return value;
}

const api = createJellyfinApi({ http, deviceId: deviceId() });
const playback = createPlaybackController({
  api,
  getStatus: () => core.status,
  setTimer: (callback, interval) => setInterval(callback, interval),
  clearTimer: (timer) => clearInterval(timer),
  log
});
const subtitles = createSubtitleLoader({ http, utils, core, log });

async function fileLoaded(url) {
  subtitles.cancel();
  const context = parseJellyfinUrl(url || core.status.url || core.status.path);
  if (!context) {
    await playback.stop({ capturePosition: false });
    return;
  }

  log(`Starting Jellyfin item ${context.itemId}`);
  const started = await playback.start(context);
  if (!started || !started.playbackInfo) return;

  const result = await subtitles.load({
    context,
    playbackInfo: started.playbackInfo,
    isCurrent: () => playback.isCurrent(started.session)
  });

  if (!playback.isCurrent(started.session)) return;
  log(`Loaded ${result.loaded}/${result.total} subtitles (${result.failed} failed)`);
  if (result.total > 0) {
    core.osd(`Jellyfin: loaded ${result.loaded}/${result.total} subtitles`);
  }
}

event.on('iina.file-loaded', (url) => {
  void fileLoaded(url).catch((error) => log(`File setup failed: ${error.message}`));
});
event.on('mpv.pause.changed', () => {
  void playback.reportProgress();
});
event.on('mpv.end-file', () => {
  void playback.stop({ capturePosition: true });
});
event.on('iina.window-will-close', () => {
  void playback.stop({ capturePosition: true });
});

log('Plugin loaded');
