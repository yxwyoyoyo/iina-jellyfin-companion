# IINA Jellyfin Companion

A deliberately small IINA plugin with two features:

1. Automatically download and load every subtitle stream advertised by
   Jellyfin for the current video.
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
- Subtitle downloads use Jellyfin's unified subtitle stream endpoint for both
  embedded and external streams and are loaded sequentially to avoid flooding
  the server.

