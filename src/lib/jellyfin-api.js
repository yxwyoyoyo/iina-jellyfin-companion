import { appendApiKey } from './url.js';

const TICKS_PER_SECOND = 10_000_000;

function responseData(response) {
  if (response?.data && typeof response.data === 'object') return response.data;
  if (typeof response?.data === 'string' && response.data.length > 0) {
    return JSON.parse(response.data);
  }
  if (typeof response?.text === 'string' && response.text.length > 0) {
    return JSON.parse(response.text);
  }
  return null;
}

function ensureSuccess(response, operation) {
  const status = Number(response?.statusCode ?? 0);
  if (status < 200 || status >= 300) {
    throw new Error(`${operation} failed with HTTP ${status || 'unknown'}`);
  }
}

export function secondsToTicks(seconds) {
  const value = Number(seconds);
  return Number.isFinite(value) && value > 0 ? Math.round(value * TICKS_PER_SECOND) : 0;
}

export function createJellyfinApi({ http, deviceId, version = '0.1.2' }) {
  const userIds = new Map();

  function headers(apiKey, json = false) {
    const result = {
      Accept: 'application/json',
      Authorization: `MediaBrowser Client="IINA Jellyfin Companion", Device="IINA", DeviceId="${deviceId}", Version="${version}", Token="${apiKey}"`
    };
    if (json) result['Content-Type'] = 'application/json';
    return result;
  }

  async function getUserId(context) {
    const cacheKey = `${context.serverBase}\n${context.apiKey}`;
    let userIdPromise = userIds.get(cacheKey);
    if (!userIdPromise) {
      userIdPromise = (async () => {
        const userUrl = appendApiKey(`${context.serverBase}/Users/Me`, context.apiKey);
        const userResponse = await http.get(userUrl, { headers: headers(context.apiKey) });
        ensureSuccess(userResponse, 'Users/Me');
        const userId = responseData(userResponse)?.Id;
        if (!userId) throw new Error('Users/Me returned no user ID');
        return userId;
      })();
      userIds.set(cacheKey, userIdPromise);
    }
    try {
      return await userIdPromise;
    } catch (error) {
      if (userIds.get(cacheKey) === userIdPromise) userIds.delete(cacheKey);
      throw error;
    }
  }

  async function getPlaybackInfo(context) {
    const userId = await getUserId(context);

    const authenticatedUrl = appendApiKey(
      `${context.serverBase}/Items/${encodeURIComponent(context.itemId)}/PlaybackInfo`,
      context.apiKey
    );
    const url = `${authenticatedUrl}&UserId=${encodeURIComponent(userId)}`;
    const response = await http.get(url, { headers: headers(context.apiKey) });
    ensureSuccess(response, 'PlaybackInfo');
    const data = responseData(response);
    if (!data) throw new Error('PlaybackInfo returned no data');
    return data;
  }

  async function getSeasonPlaylist(context) {
    const userId = await getUserId(context);
    const itemUrl = appendApiKey(
      `${context.serverBase}/Users/${encodeURIComponent(userId)}/Items/${encodeURIComponent(context.itemId)}`,
      context.apiKey
    );
    const itemResponse = await http.get(itemUrl, { headers: headers(context.apiKey) });
    ensureSuccess(itemResponse, 'Item details');
    const item = responseData(itemResponse);
    if (item?.Type !== 'Episode' || !item.SeriesId || !item.SeasonId) return null;

    const episodesUrl = appendApiKey(
      `${context.serverBase}/Shows/${encodeURIComponent(item.SeriesId)}/Episodes`
        + `?UserId=${encodeURIComponent(userId)}&SeasonId=${encodeURIComponent(item.SeasonId)}`,
      context.apiKey
    );
    const episodesResponse = await http.get(episodesUrl, { headers: headers(context.apiKey) });
    ensureSuccess(episodesResponse, 'Season episodes');
    const items = responseData(episodesResponse)?.Items;
    if (!Array.isArray(items)) return null;

    const episodes = items
      .filter((episode) => (
        episode?.Id
        && episode.Type === 'Episode'
        && episode.LocationType !== 'Virtual'
        && episode.IsMissing !== true
      ))
      .map((episode) => ({
        id: episode.Id,
        title: episode.Name || episode.Id,
        url: appendApiKey(
          `${context.serverBase}/Items/${encodeURIComponent(episode.Id)}/Download`,
          context.apiKey
        )
      }));
    const currentIndex = episodes.findIndex((episode) => episode.id === context.itemId);
    if (currentIndex === -1) return null;

    return {
      key: `${context.serverBase}\n${item.SeriesId}\n${item.SeasonId}`,
      currentIndex,
      episodes
    };
  }

  function playbackPayload(session, positionSeconds, isPaused = false) {
    return {
      ItemId: session.itemId,
      MediaSourceId: session.mediaSourceId || session.itemId,
      PlaySessionId: session.playSessionId || undefined,
      PositionTicks: secondsToTicks(positionSeconds),
      IsPaused: Boolean(isPaused),
      CanSeek: true,
      PlayMethod: 'DirectPlay'
    };
  }

  async function report(endpoint, session, positionSeconds, isPaused) {
    const url = appendApiKey(`${session.serverBase}${endpoint}`, session.apiKey);
    const response = await http.post(url, {
      headers: headers(session.apiKey, true),
      data: playbackPayload(session, positionSeconds, isPaused)
    });
    ensureSuccess(response, endpoint);
  }

  return {
    getPlaybackInfo,
    getSeasonPlaylist,
    reportStart: (session, position) => report('/Sessions/Playing', session, position, false),
    reportProgress: (session, position, paused) =>
      report('/Sessions/Playing/Progress', session, position, paused),
    reportStop: (session, position) =>
      report('/Sessions/Playing/Stopped', session, position, false)
  };
}
