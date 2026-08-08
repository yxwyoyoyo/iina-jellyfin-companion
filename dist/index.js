(() => {
  // src/lib/url.js
  function decode(value) {
    try {
      return decodeURIComponent(value.replace(/\+/g, " "));
    } catch {
      return value;
    }
  }
  function queryParameters(query) {
    const result = /* @__PURE__ */ new Map();
    for (const part of query.split("&")) {
      if (!part) continue;
      const separator = part.indexOf("=");
      const rawName = separator === -1 ? part : part.slice(0, separator);
      const rawValue = separator === -1 ? "" : part.slice(separator + 1);
      result.set(decode(rawName).toLowerCase(), decode(rawValue));
    }
    return result;
  }
  function parseJellyfinUrl(input) {
    if (typeof input !== "string" || input.length === 0) return null;
    const match = input.match(/^(https?):\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?/i);
    if (!match) return null;
    const [, protocol, host, pathname, query = ""] = match;
    const itemMatch = pathname.match(/^(.*?)\/Items\/([^/]+)(?:\/|$)/i);
    if (!itemMatch) return null;
    const parameters = queryParameters(query);
    const apiKey = parameters.get("api_key") || parameters.get("apikey");
    if (!apiKey) return null;
    const basePath = itemMatch[1].replace(/\/$/, "");
    return {
      serverBase: `${protocol.toLowerCase()}://${host}${basePath}`,
      itemId: decode(itemMatch[2]),
      apiKey
    };
  }
  function appendApiKey(url, apiKey) {
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}api_key=${encodeURIComponent(apiKey)}`;
  }

  // src/lib/jellyfin-api.js
  var TICKS_PER_SECOND = 1e7;
  function responseData(response) {
    if (response?.data && typeof response.data === "object") return response.data;
    if (typeof response?.data === "string" && response.data.length > 0) {
      return JSON.parse(response.data);
    }
    if (typeof response?.text === "string" && response.text.length > 0) {
      return JSON.parse(response.text);
    }
    return null;
  }
  function ensureSuccess(response, operation) {
    const status = Number(response?.statusCode ?? 0);
    if (status < 200 || status >= 300) {
      throw new Error(`${operation} failed with HTTP ${status || "unknown"}`);
    }
  }
  function secondsToTicks(seconds) {
    const value = Number(seconds);
    return Number.isFinite(value) && value > 0 ? Math.round(value * TICKS_PER_SECOND) : 0;
  }
  function createJellyfinApi({ http: http2, deviceId: deviceId2, version = "0.1.1" }) {
    const userIds = /* @__PURE__ */ new Map();
    function headers(apiKey, json = false) {
      const result = {
        Accept: "application/json",
        Authorization: `MediaBrowser Client="IINA Jellyfin Companion", Device="IINA", DeviceId="${deviceId2}", Version="${version}", Token="${apiKey}"`
      };
      if (json) result["Content-Type"] = "application/json";
      return result;
    }
    async function getPlaybackInfo(context) {
      const cacheKey = `${context.serverBase}
${context.apiKey}`;
      let userId = userIds.get(cacheKey);
      if (!userId) {
        const userUrl = appendApiKey(`${context.serverBase}/Users/Me`, context.apiKey);
        const userResponse = await http2.get(userUrl, { headers: headers(context.apiKey) });
        ensureSuccess(userResponse, "Users/Me");
        userId = responseData(userResponse)?.Id;
        if (!userId) throw new Error("Users/Me returned no user ID");
        userIds.set(cacheKey, userId);
      }
      const authenticatedUrl = appendApiKey(
        `${context.serverBase}/Items/${encodeURIComponent(context.itemId)}/PlaybackInfo`,
        context.apiKey
      );
      const url = `${authenticatedUrl}&UserId=${encodeURIComponent(userId)}`;
      const response = await http2.get(url, { headers: headers(context.apiKey) });
      ensureSuccess(response, "PlaybackInfo");
      const data = responseData(response);
      if (!data) throw new Error("PlaybackInfo returned no data");
      return data;
    }
    function playbackPayload(session, positionSeconds, isPaused = false) {
      return {
        ItemId: session.itemId,
        MediaSourceId: session.mediaSourceId || session.itemId,
        PlaySessionId: session.playSessionId || void 0,
        PositionTicks: secondsToTicks(positionSeconds),
        IsPaused: Boolean(isPaused),
        CanSeek: true,
        PlayMethod: "DirectPlay"
      };
    }
    async function report(endpoint, session, positionSeconds, isPaused) {
      const url = appendApiKey(`${session.serverBase}${endpoint}`, session.apiKey);
      const response = await http2.post(url, {
        headers: headers(session.apiKey, true),
        data: playbackPayload(session, positionSeconds, isPaused)
      });
      ensureSuccess(response, endpoint);
    }
    return {
      getPlaybackInfo,
      reportStart: (session, position) => report("/Sessions/Playing", session, position, false),
      reportProgress: (session, position, paused) => report("/Sessions/Playing/Progress", session, position, paused),
      reportStop: (session, position) => report("/Sessions/Playing/Stopped", session, position, false)
    };
  }

  // src/lib/playback-controller.js
  function numericPosition(status) {
    const position = Number(status?.position);
    return Number.isFinite(position) && position >= 0 ? position : null;
  }
  function createPlaybackController({
    api: api2,
    getStatus,
    setTimer,
    clearTimer,
    log: log2,
    progressIntervalSeconds = 10
  }) {
    let current = null;
    let generation = 0;
    function capture(session) {
      const position = numericPosition(getStatus());
      if (position !== null) session.position = position;
      return session.position;
    }
    function hasPendingReports(session) {
      return Boolean(
        session.inFlight || session.pendingStart || session.pendingProgress || session.pendingStop
      );
    }
    function resolveReportWaiters(session) {
      if (hasPendingReports(session)) return;
      const waiters = session.reportWaiters.splice(0);
      for (const resolve of waiters) resolve();
    }
    function pumpReports(session) {
      if (session.inFlight) return;
      let operation = null;
      if (session.pendingStart) {
        const { position } = session.pendingStart;
        session.pendingStart = null;
        operation = () => api2.reportStart(session, position);
      } else if (session.pendingStop) {
        const { position } = session.pendingStop;
        session.pendingStop = null;
        operation = () => api2.reportStop(session, position);
      } else if (session.pendingProgress) {
        const { position, paused } = session.pendingProgress;
        session.pendingProgress = null;
        operation = () => api2.reportProgress(session, position, paused);
      }
      if (!operation) {
        resolveReportWaiters(session);
        return;
      }
      session.inFlight = Promise.resolve().then(operation).catch((error) => log2(`Playback report failed: ${error.message}`)).finally(() => {
        session.inFlight = null;
        pumpReports(session);
      });
    }
    function waitForReports(session) {
      if (!hasPendingReports(session)) return Promise.resolve();
      return new Promise((resolve) => session.reportWaiters.push(resolve));
    }
    function scheduleStart(session, position) {
      session.pendingStart = { position };
      pumpReports(session);
    }
    function scheduleProgress(session, position, paused) {
      if (session.pendingStop) return;
      session.pendingProgress = { position, paused };
      pumpReports(session);
    }
    function scheduleStop(session, position) {
      session.pendingProgress = null;
      session.pendingStop = { position };
      pumpReports(session);
    }
    async function stop({ capturePosition = true } = {}) {
      const session = current;
      if (!session) return;
      current = null;
      if (session.timer) clearTimer(session.timer);
      if (capturePosition) capture(session);
      scheduleStop(session, session.position);
      await waitForReports(session);
    }
    async function start(context) {
      if (current) await stop({ capturePosition: false });
      const session = {
        ...context,
        generation: ++generation,
        position: numericPosition(getStatus()) ?? 0,
        playSessionId: null,
        mediaSourceId: context.itemId,
        elapsed: 0,
        inFlight: null,
        pendingStart: null,
        pendingProgress: null,
        pendingStop: null,
        reportWaiters: [],
        timer: null
      };
      current = session;
      let playbackInfo = null;
      try {
        playbackInfo = await api2.getPlaybackInfo(context);
        if (current !== session) return null;
        session.playSessionId = playbackInfo.PlaySessionId || null;
        session.mediaSourceId = playbackInfo.MediaSources?.[0]?.Id || context.itemId;
      } catch (error) {
        log2(`PlaybackInfo failed: ${error.message}`);
      }
      if (current !== session) return null;
      capture(session);
      scheduleStart(session, session.position);
      session.timer = setTimer(() => {
        if (current !== session) return;
        capture(session);
        session.elapsed += 1;
        if (session.elapsed < progressIntervalSeconds) return;
        session.elapsed = 0;
        const paused = Boolean(getStatus()?.paused);
        const position = session.position;
        scheduleProgress(session, position, paused);
      }, 1e3);
      return { session, playbackInfo };
    }
    function reportProgress() {
      const session = current;
      if (!session) return Promise.resolve();
      capture(session);
      session.elapsed = 0;
      const paused = Boolean(getStatus()?.paused);
      const position = session.position;
      scheduleProgress(session, position, paused);
      return waitForReports(session);
    }
    return {
      start,
      stop,
      reportProgress,
      isCurrent: (session) => current === session,
      current: () => current
    };
  }

  // src/lib/subtitles.js
  function safePart(value) {
    return String(value ?? "unknown").replace(/[^a-zA-Z0-9._-]/g, "_");
  }
  function extensionForStream(stream) {
    const codec = String(stream?.Codec ?? "").toLowerCase();
    if (codec === "subrip" || codec === "srt") return "srt";
    if (codec === "ass") return "ass";
    if (codec === "ssa") return "ssa";
    if (codec.includes("vtt")) return "vtt";
    if (stream?.IsTextSubtitleStream !== false) return "srt";
    if (codec.includes("pgs") || codec.includes("hdmv")) return "sup";
    if (codec.includes("dvd") || codec.includes("dvb")) return "sub";
    return safePart(codec || "sub");
  }
  function subtitleStreams(playbackInfo) {
    const mediaSource = playbackInfo?.MediaSources?.[0];
    if (!mediaSource) return { mediaSource: null, streams: [] };
    const streams = (mediaSource.MediaStreams ?? []).filter(
      (stream) => stream?.Type === "Subtitle" && stream.IsExternal === true && Number.isInteger(Number(stream.Index))
    );
    return { mediaSource, streams };
  }
  function subtitleUrl(context, mediaSourceId, stream) {
    const extension = extensionForStream(stream);
    const base = [
      context.serverBase,
      "Videos",
      encodeURIComponent(context.itemId),
      encodeURIComponent(mediaSourceId || context.itemId),
      "Subtitles",
      encodeURIComponent(stream.Index),
      `Stream.${extension}`
    ].join("/");
    return appendApiKey(base, context.apiKey);
  }
  function createSubtitleLoader({ http: http2, utils: utils2, core: core2, log: log2 }) {
    let generation = 0;
    let queue = Promise.resolve();
    function cancel() {
      generation += 1;
    }
    function load({ context, playbackInfo, isCurrent }) {
      const jobGeneration = ++generation;
      const { mediaSource, streams } = subtitleStreams(playbackInfo);
      const run = async () => {
        if (!mediaSource || streams.length === 0) {
          return { loaded: 0, failed: 0, total: 0 };
        }
        let loaded = 0;
        let failed = 0;
        for (const stream of streams) {
          if (jobGeneration !== generation || !isCurrent()) break;
          const extension = extensionForStream(stream);
          const fileName = [
            "jellyfin",
            safePart(context.itemId),
            safePart(mediaSource.Id || context.itemId),
            safePart(stream.Index),
            safePart(stream.Language || "und")
          ].join("_") + `.${extension}`;
          const localPath = `@tmp/${fileName}`;
          try {
            await http2.download(subtitleUrl(context, mediaSource.Id, stream), localPath);
            if (jobGeneration !== generation || !isCurrent()) break;
            core2.subtitle.loadTrack(utils2.resolvePath(localPath));
            loaded += 1;
          } catch (error) {
            failed += 1;
            log2(`Subtitle ${stream.Index} failed: ${error.message}`);
          }
        }
        return { loaded, failed, total: streams.length };
      };
      const result = queue.catch(() => {
      }).then(run);
      queue = result.then(() => void 0, () => void 0);
      return result;
    }
    return { cancel, load };
  }

  // src/index.js
  var { core, event, http, utils, preferences, console } = iina;
  var PREFIX = "[Jellyfin Companion]";
  function log(message) {
    console.log(`${PREFIX} ${message}`);
  }
  function deviceId() {
    let value = preferences.get("device_id");
    if (!value) {
      value = `iina-jellyfin-companion-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      preferences.set("device_id", value);
      preferences.sync();
    }
    return value;
  }
  var api = createJellyfinApi({ http, deviceId: deviceId() });
  var playback = createPlaybackController({
    api,
    getStatus: () => core.status,
    setTimer: (callback, interval) => setInterval(callback, interval),
    clearTimer: (timer) => clearInterval(timer),
    log
  });
  var subtitles = createSubtitleLoader({ http, utils, core, log });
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
  event.on("iina.file-loaded", (url) => {
    void fileLoaded(url).catch((error) => log(`File setup failed: ${error.message}`));
  });
  event.on("mpv.pause.changed", () => {
    void playback.reportProgress();
  });
  event.on("mpv.end-file", () => {
    void playback.stop({ capturePosition: true });
  });
  event.on("iina.window-will-close", () => {
    void playback.stop({ capturePosition: true });
  });
  log("Plugin loaded");
})();
