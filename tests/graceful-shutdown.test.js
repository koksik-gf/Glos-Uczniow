'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { registerGracefulShutdown } = require('../lib/graceful-shutdown');

function createServer(order, error = null) {
  let listening = true;
  return {
    get listening() { return listening; },
    close(callback) {
      order.push('http.close');
      setImmediate(() => {
        if (error) {
          callback(error);
          return;
        }
        listening = false;
        order.push('http.drained');
        callback();
      });
    },
  };
}

function createExitSignal() {
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  const codes = [];
  return {
    codes,
    done,
    exit(code) {
      codes.push(code);
      resolve(code);
    },
  };
}

test('SIGTERM stops new background work, drains HTTP and worker, then closes mail and database', async () => {
  const processLike = new EventEmitter();
  const order = [];
  const exit = createExitSignal();
  let releaseWorker;
  const workerDrain = new Promise((resolve) => { releaseWorker = resolve; });

  const lifecycle = registerGracefulShutdown({
    server: createServer(order),
    processLike,
    timeoutMs: 500,
    logger: { info() {}, error() {} },
    stopBackgroundWork: () => order.push('worker.stop'),
    waitForBackgroundWork: () => {
      order.push('worker.wait');
      return workerDrain.then(() => order.push('worker.drained'));
    },
    closeMailTransport: () => order.push('mail.close'),
    closeDatabase: () => order.push('db.close'),
    exit: exit.exit,
  });

  processLike.emit('SIGTERM');
  processLike.emit('SIGINT');
  const drainDeadline = Date.now() + 500;
  while ((!order.includes('http.drained') || !order.includes('worker.wait')) && Date.now() < drainDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }

  assert.ok(order.includes('http.drained'));
  assert.ok(order.includes('worker.wait'));
  assert.equal(order.includes('db.close'), false);
  assert.equal(lifecycle.isShuttingDown, true);

  releaseWorker();
  assert.equal(await exit.done, 0);
  assert.deepEqual(exit.codes, [0]);
  assert.ok(order.indexOf('http.drained') < order.indexOf('mail.close'));
  assert.ok(order.indexOf('worker.drained') < order.indexOf('mail.close'));
  assert.ok(order.indexOf('mail.close') < order.indexOf('db.close'));
  assert.equal(processLike.listenerCount('SIGTERM'), 0);
  assert.equal(processLike.listenerCount('SIGINT'), 0);
});

test('HTTP drain failure does not close the database and exits unsuccessfully', async () => {
  const processLike = new EventEmitter();
  const order = [];
  const exit = createExitSignal();
  const lifecycle = registerGracefulShutdown({
    server: createServer(order, new Error('close failed')),
    processLike,
    timeoutMs: 500,
    logger: { info() {}, error() {} },
    closeDatabase: () => order.push('db.close'),
    exit: exit.exit,
  });

  processLike.emit('SIGTERM');
  assert.equal(await exit.done, 1);
  assert.equal(order.includes('db.close'), false);
  lifecycle.dispose();
});

test('shutdown deadline also covers a background worker that never stops', async () => {
  const processLike = new EventEmitter();
  const order = [];
  const exit = createExitSignal();

  registerGracefulShutdown({
    server: createServer(order),
    processLike,
    timeoutMs: 15,
    logger: { info() {}, error() {} },
    stopBackgroundWork: () => new Promise(() => {}),
    closeDatabase: () => order.push('db.close'),
    exit: exit.exit,
  });

  processLike.emit('SIGTERM');
  assert.equal(await exit.done, 1);
  assert.equal(order.includes('http.close'), false);
  assert.equal(order.includes('db.close'), false);
  assert.equal(processLike.listenerCount('SIGTERM'), 0);
  assert.equal(processLike.listenerCount('SIGINT'), 0);
});

test('shutdown deadline prevents waiting forever on a stuck background task', async () => {
  const processLike = new EventEmitter();
  const order = [];
  const exit = createExitSignal();
  registerGracefulShutdown({
    server: createServer(order),
    processLike,
    timeoutMs: 15,
    logger: { info() {}, error() {} },
    waitForBackgroundWork: () => new Promise(() => {}),
    closeDatabase: () => order.push('db.close'),
    exit: exit.exit,
  });

  processLike.emit('SIGTERM');
  assert.equal(await exit.done, 1);
  assert.equal(order.includes('db.close'), false);
});
