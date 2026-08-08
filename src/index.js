import { createJellyfinApi } from './lib/jellyfin-api.js';
import { createIinaPlaylistLoader } from './lib/iina-playlist.js';
import { createPlaybackController } from './lib/playback-controller.js';
import { createSeasonPlaylist } from './lib/season-playlist.js';
import { createSubtitleLoader } from './lib/subtitles.js';
import { parseJellyfinUrl } from './lib/url.js';

const { core, event, file, http, mpv, utils, preferences, playlist, console } = iina;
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
const playlistLoader = createIinaPlaylistLoader({ file, utils, mpv });
const seasonPlaylist = createSeasonPlaylist({
  api,
  playlist,
  loadSeason: playlistLoader.loadSeason,
  setCurrentTitle: playlistLoader.setCurrentTitle,
  log
});
let activeUrl = null;

// force-media-title is global to the player. Clear it before mpv starts loading
// the next playlist entry so IINA does not snapshot the previous video's title
// into the new row. file-loaded is too late for IINA's playlist rendering.
mpv.addHook('on_load', 0, (next) => {
  playlistLoader.clearCurrentTitle();
  next();
});

async function fileLoaded(url) {
  const sourceUrl = url || core.status.url || core.status.path;
  if (sourceUrl && sourceUrl === activeUrl) return;
  activeUrl = sourceUrl || null;

  subtitles.cancel();
  const context = parseJellyfinUrl(sourceUrl);
  if (!context) {
    seasonPlaylist.reset();
    await playback.stop({ capturePosition: false });
    return;
  }

  log(`Starting Jellyfin item ${context.itemId}`);
  void seasonPlaylist.populate(context)
    .then((result) => {
      if (result.added <= 0) return;
      log(`Added ${result.added} episodes to a ${result.total}-episode season playlist`);
      core.osd(`Jellyfin: loaded ${result.total}-episode season playlist`);
    })
    .catch((error) => log(`Season playlist failed: ${error.message}`));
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

// Reloading or enabling a plugin does not emit iina.file-loaded for the file
// that is already playing. Bootstrap that file so every feature, including the
// season playlist, works immediately after installation or a plugin reload.
setTimeout(() => {
  if (core.status.idle) return;
  void fileLoaded(core.status.url || core.status.path)
    .catch((error) => log(`Initial file setup failed: ${error.message}`));
}, 0);
