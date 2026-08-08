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

export function createJellyfinApi({ http, deviceId, version = '0.1.0' }) {
  const userIds = new Map();

  function headers(apiKey, json = false) {
    const result = {
      Accept: 'application/json',
      Authorization: `MediaBrowser Client="IINA Jellyfin Companion", Device="IINA", DeviceId="${deviceId}", Version="${version}", Token="${apiKey}"`
    };
    if (json) result['Content-Type'] = 'application/json';
    return result;
  }

  async function getPlaybackInfo(context) {
    const cacheKey = `${context.serverBase}\n${context.apiKey}`;
    let userId = userIds.get(cacheKey);
    if (!userId) {
      const userUrl = appendApiKey(`${context.serverBase}/Users/Me`, context.apiKey);
      const userResponse = await http.get(userUrl, { headers: headers(context.apiKey) });
      ensureSuccess(userResponse, 'Users/Me');
      userId = responseData(userResponse)?.Id;
      if (!userId) throw new Error('Users/Me returned no user ID');
      userIds.set(cacheKey, userId);
    }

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
    reportStart: (session, position) => report('/Sessions/Playing', session, position, false),
    reportProgress: (session, position, paused) =>
      report('/Sessions/Playing/Progress', session, position, paused),
    reportStop: (session, position) =>
      report('/Sessions/Playing/Stopped', session, position, false)
  };
}
