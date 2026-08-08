function numericPosition(status) {
  const position = Number(status?.position);
  return Number.isFinite(position) && position >= 0 ? position : null;
}

export function createPlaybackController({
  api,
  getStatus,
  setTimer,
  clearTimer,
  log,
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
      session.inFlight
      || session.pendingStart
      || session.pendingProgress
      || session.pendingStop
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
      operation = () => api.reportStart(session, position);
    } else if (session.pendingStop) {
      const { position } = session.pendingStop;
      session.pendingStop = null;
      operation = () => api.reportStop(session, position);
    } else if (session.pendingProgress) {
      const { position, paused } = session.pendingProgress;
      session.pendingProgress = null;
      operation = () => api.reportProgress(session, position, paused);
    }

    if (!operation) {
      resolveReportWaiters(session);
      return;
    }

    session.inFlight = Promise.resolve()
      .then(operation)
      .catch((error) => log(`Playback report failed: ${error.message}`))
      .finally(() => {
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
      playbackInfo = await api.getPlaybackInfo(context);
      if (current !== session) return null;
      session.playSessionId = playbackInfo.PlaySessionId || null;
      session.mediaSourceId = playbackInfo.MediaSources?.[0]?.Id || context.itemId;
    } catch (error) {
      log(`PlaybackInfo failed: ${error.message}`);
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
    }, 1000);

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
