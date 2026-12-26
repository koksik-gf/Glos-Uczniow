'use strict';

function closeHttpServer(server) {
  return new Promise((resolve, reject) => {
    if (server.listening === false) {
      resolve();
      return;
    }
    try {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    } catch (error) {
      reject(error);
    }
  });
}

function registerGracefulShutdown({
  server,
  stopBackgroundWork = () => {},
  waitForBackgroundWork = async () => {},
  closeMailTransport = async () => {},
  closeDatabase = async () => {},
  timeoutMs = 25000,
  processLike = process,
  exit = (code) => process.exit(code),
  logger = console,
}) {
  if (!server || typeof server.close !== 'function') {
    throw new TypeError('A running HTTP server is required for graceful shutdown.');
  }
  if (!processLike || typeof processLike.on !== 'function' || typeof processLike.removeListener !== 'function') {
    throw new TypeError('A process-like event emitter is required.');
  }

  let shutdownPromise = null;

  const removeSignalListeners = () => {
    processLike.removeListener('SIGTERM', onSigterm);
    processLike.removeListener('SIGINT', onSigint);
  };

  function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;

    // Defer work by one microtask so the promise is stored before any cleanup starts.
    shutdownPromise = Promise.resolve().then(async () => {
      let timeoutHandle;
      const timeout = new Promise((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error(`Graceful shutdown exceeded ${timeoutMs} ms.`));
        }, timeoutMs);
      });

      const cleanup = (async () => {
        logger.info?.(`[shutdown] ${signal} received; stopping background work and draining HTTP requests.`);
        await stopBackgroundWork();

        await Promise.all([
          closeHttpServer(server),
          Promise.resolve().then(waitForBackgroundWork),
        ]);

        let mailError = null;
        try {
          await closeMailTransport();
        } catch (error) {
          mailError = error;
        }

        let databaseError = null;
        try {
          await closeDatabase();
        } catch (error) {
          databaseError = error;
        }

        if (mailError || databaseError) {
          throw mailError || databaseError;
        }
      })();

      try {
        // The deadline covers the entire shutdown, including stopping the worker.
        await Promise.race([cleanup, timeout]);
        logger.info?.('[shutdown] HTTP server, background work and database closed.');
        exit(0);
      } catch (error) {
        logger.error?.('[shutdown] Graceful shutdown failed:', error && error.message ? error.message : 'unknown error');
        exit(1);
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        removeSignalListeners();
      }
    });

    return shutdownPromise;
  }

  const onSigterm = () => { void shutdown('SIGTERM'); };
  const onSigint = () => { void shutdown('SIGINT'); };
  processLike.on('SIGTERM', onSigterm);
  processLike.on('SIGINT', onSigint);

  return {
    shutdown,
    dispose: removeSignalListeners,
    get isShuttingDown() {
      return shutdownPromise !== null;
    },
  };
}

module.exports = { registerGracefulShutdown };
