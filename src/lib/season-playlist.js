import { parseJellyfinUrl } from './url.js';

export function createSeasonPlaylist({ api, playlist, loadSeason, setCurrentTitle, log }) {
  let generation = 0;
  let managedSeason = null;

  function playlistItemId(entry) {
    return parseJellyfinUrl(entry?.filename)?.itemId ?? null;
  }

  function normalize(season, entries, playingIndex) {
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      if (index !== playingIndex) playlist.remove(index);
    }

    if (loadSeason) {
      loadSeason(season);
    } else {
      for (let index = season.currentIndex - 1; index >= 0; index -= 1) {
        playlist.add(season.episodes[index].url, 0);
      }
      for (let index = season.currentIndex + 1; index < season.episodes.length; index += 1) {
        // IINA 1.4.x's JavaScript bridge converts an omitted integer argument
        // to 0 even though the public API documents it as optional. Pass -1
        // explicitly to append instead of accidentally prepending every item.
        playlist.add(season.episodes[index].url, -1);
      }
    }
  }

  async function populate(context) {
    const request = ++generation;
    let season = managedSeason?.episodes.some((episode) => episode.id === context.itemId)
      ? {
          ...managedSeason,
          currentIndex: managedSeason.episodes.findIndex((episode) => episode.id === context.itemId)
        }
      : await api.getSeasonPlaylist(context);
    if (request !== generation || !season || season.episodes.length < 2) {
      return { added: 0, total: season?.episodes.length ?? 0 };
    }
    setCurrentTitle?.(season);

    const entries = playlist.list();
    const playingIndex = entries.findIndex((entry) => entry.isPlaying);
    const itemIds = entries.map(playlistItemId);
    const seasonItemIds = new Set(season.episodes.map((episode) => episode.id));
    const expectedIds = season.episodes.map((episode) => episode.id);
    const alreadyOrdered = itemIds.length === expectedIds.length
      && itemIds.every((itemId, index) => itemId === expectedIds[index]);

    if (alreadyOrdered) {
      managedSeason = season;
      return { added: 0, total: season.episodes.length, reused: true };
    }

    const isSingleCurrent = entries.length === 1 && itemIds[0] === context.itemId;
    const isRecognizableSeason = entries.length >= season.episodes.length
      && itemIds.every((itemId) => itemId && seasonItemIds.has(itemId))
      && season.episodes.every((episode) => itemIds.includes(episode.id));
    if (playingIndex === -1 || itemIds[playingIndex] !== context.itemId
      || (!isSingleCurrent && !isRecognizableSeason)) {
      log('Skipped season playlist because the IINA playlist is already in use');
      return { added: 0, total: season.episodes.length };
    }

    normalize(season, entries, playingIndex);
    managedSeason = season;
    return { added: season.episodes.length - 1, total: season.episodes.length };
  }

  function reset() {
    generation += 1;
    managedSeason = null;
  }

  return { populate, reset };
}
