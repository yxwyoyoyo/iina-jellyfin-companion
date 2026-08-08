function m3uTitle(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

export function createIinaPlaylistLoader({ file, utils, mpv }) {
  const playlistPath = '@tmp/jellyfin-season.m3u';

  function clearCurrentTitle() {
    mpv.set('force-media-title', '');
  }

  function setCurrentTitle(season) {
    const current = season.episodes[season.currentIndex];
    mpv.set('force-media-title', m3uTitle(current.title));
  }

  function loadSeason(season) {
    const queued = season.episodes.filter((_, index) => index !== season.currentIndex);
    if (queued.length === 0) return;

    const lines = ['#EXTM3U'];
    for (const episode of queued) {
      lines.push(`#EXTINF:-1,${m3uTitle(episode.title)}`, episode.url);
    }
    file.write(playlistPath, `${lines.join('\n')}\n`);

    // Loading an M3U lets mpv/IINA retain a display title for every queued
    // episode. The playing item starts at index 0; move it into its canonical
    // season position after appending the other entries.
    mpv.command('loadlist', [utils.resolvePath(playlistPath), 'append']);
    for (let index = 1; index <= season.currentIndex; index += 1) {
      mpv.command('playlist-move', [String(index), String(index - 1)]);
    }
  }

  return { clearCurrentTitle, loadSeason, setCurrentTitle };
}
