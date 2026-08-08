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

  function queue(session, operation) {
    session.queue = session.queue
      .then(operation)
      .catch((error) => log(`Playback report failed: ${error.message}`));
    return session.queue;
  }

  async function stop({ capturePosition = true } = {}) {
    const session = current;
    if (!session) return;

    current = null;
    if (session.timer) clearTimer(session.timer);
    if (capturePosition) capture(session);
    queue(session, () => api.reportStop(session, session.position));
    await session.queue;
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
      queue: Promise.resolve(),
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
    queue(session, () => api.reportStart(session, session.position));

    session.timer = setTimer(() => {
      if (current !== session) return;
      capture(session);
      session.elapsed += 1;
      if (session.elapsed < progressIntervalSeconds) return;
      session.elapsed = 0;
      const paused = Boolean(getStatus()?.paused);
      const position = session.position;
      queue(session, () => api.reportProgress(session, position, paused));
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
    return queue(session, () => api.reportProgress(session, position, paused));
  }

  return {
    start,
    stop,
    reportProgress,
    isCurrent: (session) => current === session,
    current: () => current
  };
}

