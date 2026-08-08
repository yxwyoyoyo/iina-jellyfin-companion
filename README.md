# IINA Jellyfin Companion

A deliberately small IINA plugin with three features:

1. Make every subtitle available in IINA: embedded tracks remain in the
   direct-play file, while every external subtitle is downloaded and loaded.
2. Report playback start, progress, pause state, and stop position back to
   Jellyfin.
3. Build an ordered IINA playlist for the current season when an episode is
   opened in a new player window.

The plugin recognizes authenticated Jellyfin `Items/{id}/Download` URLs. It
uses the account represented by that URL's `api_key`; it has no separate login,
browser, resume implementation, or autoplay behavior.

Resume remains the responsibility of the recommended
[Jellyfin IINA Launcher](https://github.com/yxwyoyoyo/jellyfin-iina), which
passes Jellyfin's current position in the `iina://open` URL.

## Requirements

- IINA 1.4 or newer
- A Jellyfin direct-play URL containing `api_key`
- Node.js installed through mise for development

## Install from GitHub

1. Open **IINA → Settings → Plugins**.
2. Choose **Install from GitHub…**.
3. Enter `yxwyoyoyo/iina-jellyfin-companion` and install it.
4. Disable other Jellyfin playback-reporting plugins to prevent duplicate
   progress updates.

IINA checks this repository for updates automatically.

## Recommended Jellyfin server plugin

Pair this plugin with
[Jellyfin IINA Launcher](https://github.com/yxwyoyoyo/jellyfin-iina). It adds
an **Open in IINA** action to video More menus across Jellyfin Web and passes
Jellyfin's saved playback position to IINA.

1. In Jellyfin, open **Dashboard → Plugins → Repositories**.
2. Add a repository named `IINA Launcher` with this URL:

   ```text
   https://raw.githubusercontent.com/yxwyoyoyo/jellyfin-iina/main/manifest.json
   ```

3. Install **IINA Launcher** from the plugin catalog.
4. Restart Jellyfin and force-refresh Jellyfin Web.

## Development

```sh
mise install
mise exec -- npm install
mise run check
mise run pack
```

The build uses IINA's bundled `iina-plugin` command, so IINA must be installed
at `/Applications/IINA.app`.

## Development installation

```sh
/Applications/IINA.app/Contents/MacOS/iina-plugin link "$PWD"
```

Restart IINA after linking or rebuilding the plugin.

## Playback behavior

- A start report is sent after Jellyfin PlaybackInfo has provided the media and
  play-session identifiers.
- Progress is serialized and sent every 10 seconds, plus immediately on pause
  or resume.
- Opening an episode with an otherwise empty IINA playlist adds the other
  available episodes from that season in order, using their Jellyfin names for
  both queued and currently playing entries. A playlist assembled by the user
  is left unchanged.
- Stop uses the last position captured for that playback session. When files
  switch, the new file's position is never written to the previous item.
- External subtitle downloads use Jellyfin's unified subtitle stream endpoint,
  preserve IINA-compatible native formats, and run through one generation-aware
  queue. Switching files discards stale queued work and never starts overlapping
  downloads.
