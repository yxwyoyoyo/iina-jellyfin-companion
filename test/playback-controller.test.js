import assert from 'node:assert/strict';
import test from 'node:test';

import { createPlaybackController } from '../src/lib/playback-controller.js';

function harness() {
  const calls = [];
  const timers = [];
  const status = { position: 0, paused: false };
  const api = {
    getPlaybackInfo: async () => ({
      PlaySessionId: 'play-session',
      MediaSources: [{ Id: 'media-source' }]
    }),
    reportStart: async (session, position) => calls.push(['start', session.itemId, position]),
    reportProgress: async (session, position, paused) =>
      calls.push(['progress', session.itemId, position, paused]),
    reportStop: async (session, position) => calls.push(['stop', session.itemId, position])
  };
  const controller = createPlaybackController({
    api,
    getStatus: () => status,
    setTimer: (callback) => {
      timers.push(callback);
      return callback;
    },
    clearTimer: () => {},
    log: () => {},
    progressIntervalSeconds: 2
  });
  return { calls, controller, status, tick: () => timers.at(-1)?.() };
}

test('reports start, periodic progress, and stop positions', async () => {
  const { calls, controller, status, tick } = harness();
  status.position = 12;
  await controller.start({ serverBase: 'https://media.test', itemId: 'one', apiKey: 'token' });
  await Promise.resolve();
  status.position = 21;
  tick();
  tick();
  await controller.reportProgress();
  await controller.stop();

  assert.deepEqual(calls[0], ['start', 'one', 12]);
  assert.ok(calls.some((call) => call[0] === 'progress' && call[2] === 21));
  assert.deepEqual(calls.at(-1), ['stop', 'one', 21]);
});

test('does not assign a new file position to the previous item', async () => {
  const { calls, controller, status, tick } = harness();
  status.position = 40;
  await controller.start({ serverBase: 'https://media.test', itemId: 'old', apiKey: 'token' });
  tick();
  status.position = 3;
  await controller.start({ serverBase: 'https://media.test', itemId: 'new', apiKey: 'token' });
  await controller.stop();

  assert.ok(calls.some((call) => call[0] === 'stop' && call[1] === 'old' && call[2] === 40));
  assert.equal(calls.some((call) => call[0] === 'stop' && call[1] === 'old' && call[2] === 3), false);
});

test('coalesces slow progress reports and prioritizes stop', async () => {
  const calls = [];
  const status = { position: 0, paused: false };
  let releaseProgress;
  const slowProgress = new Promise((resolve) => { releaseProgress = resolve; });
  const controller = createPlaybackController({
    api: {
      getPlaybackInfo: async () => ({ PlaySessionId: 'session', MediaSources: [{ Id: 'source' }] }),
      reportStart: async () => calls.push(['start']),
      reportProgress: async (_session, position) => {
        calls.push(['progress', position]);
        await slowProgress;
      },
      reportStop: async (_session, position) => calls.push(['stop', position])
    },
    getStatus: () => status,
    setTimer: () => 'timer',
    clearTimer: () => {},
    log: () => {}
  });

  await controller.start({ serverBase: 'https://media.test', itemId: 'item', apiKey: 'token' });
  await new Promise((resolve) => setImmediate(resolve));
  status.position = 10;
  const firstProgress = controller.reportProgress();
  await new Promise((resolve) => setImmediate(resolve));
  status.position = 20;
  void controller.reportProgress();
  status.position = 30;
  void controller.reportProgress();
  status.position = 40;
  const stopped = controller.stop();
  releaseProgress();
  await Promise.all([firstProgress, stopped]);

  assert.deepEqual(calls, [['start'], ['progress', 10], ['stop', 40]]);
});
