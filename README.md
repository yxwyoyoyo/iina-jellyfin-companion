# IINA Jellyfin Companion

A deliberately small IINA plugin with two features:

1. Make every subtitle available in IINA: embedded tracks remain in the
   direct-play file, while every external subtitle is downloaded and loaded.
2. Report playback start, progress, pause state, and stop position back to
   Jellyfin.

The plugin recognizes authenticated Jellyfin `Items/{id}/Download` URLs. It
uses the account represented by that URL's `api_key`; it has no separate login,
browser, resume implementation, autoplay, or media-title behavior.

Resume remains the responsibility of the Jellyfin server-side IINA Launcher,
which passes Jellyfin's current position in the `iina://open` URL.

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
- Stop uses the last position captured for that playback session. When files
  switch, the new file's position is never written to the previous item.
- External subtitle downloads use Jellyfin's unified subtitle stream endpoint,
  preserve IINA-compatible native formats, and run through one generation-aware
  queue. Switching files discards stale queued work and never starts overlapping
  downloads.
