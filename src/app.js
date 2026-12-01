// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake) and
// returns the hub, so index.js stays a few lines and the tests drive the very
// same wiring.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { IamMeterHub, WIDGET_KEY } from './hub.js';
import { SCENE_ACTIONS } from './scenes.js';
import { ACTION_TEXT, ActionFailure, INIT_FAILED, testMessage } from './texts.js';
import { WIDGETS } from './widgets.js';

const logger = createLogger({ name: 'iammeter-app' });

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams: client, timers, now, timings
 */
export function registerHandlers(gladys, options = {}) {
  const hub = new IamMeterHub({
    gladys,
    client: options.client,
    timers: options.timers ?? true,
    now: options.now,
    timings: options.timings,
  });

  // Resolved once the hub has started; every handler waits for it.
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  let started = false;
  const whenReady =
    (fn) =>
    async (...args) => {
      await ready;
      if (!hub.config) {
        // The start failed (configuration unreadable): say so in red.
        throw new ActionFailure(INIT_FAILED);
      }
      return fn(...args);
    };

  gladys.on('connected', async () => {
    try {
      const config = normalizeConfig(await gladys.getConfig());
      if (started) {
        // A reconnection (Gladys restarted): re-sync what Gladys may have lost.
        await hub.resync(config);
        return;
      }
      started = true;
      await hub.start(config);
    } catch (err) {
      logger.error('Initialization failed', err);
      await gladys.setConnectionStatus(false, INIT_FAILED).catch(() => {});
    } finally {
      resolveReady();
    }
  });

  gladys.onScanRequest(whenReady(() => hub.pollAll()));

  // Devices are published with should_poll: false (read by the hub's timer);
  // this only serves a Gladys that would poll anyway.
  gladys.onPoll(whenReady((device) => hub.poll(device?.external_id)));

  gladys.onDeviceCreated(whenReady((device) => hub.onDeviceCreated(device)));
  gladys.onDeviceUpdated(whenReady(() => gladys.requestWidgetRefresh(WIDGET_KEY)));
  gladys.onDeviceDeleted(whenReady(() => gladys.requestWidgetRefresh(WIDGET_KEY)));

  gladys.onConfigUpdated(whenReady((newConfig) => hub.reconfigure(normalizeConfig(newConfig))));

  gladys.onAction(
    'test_meters',
    whenReady(async () => {
      if (hub.config.hosts.length === 0) {
        throw new ActionFailure(ACTION_TEXT.noHost);
      }
      const summary = await hub.testAll();
      const message = testMessage(summary);
      logger.info(
        `Test of the meters: ${summary.results.filter((result) => result.ok).length}/${summary.results.length} read`,
      );
      if (!summary.results.some((result) => result.ok)) {
        throw new ActionFailure(message);
      }
      return message;
    }),
  );

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(
      key,
      whenReady((fields) => handler(hub, { fields: fields ?? {} })),
    );
  }

  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(
      key,
      whenReady((request) => widget.get(hub, request)),
    );
  }

  return { hub, ready, stop: () => hub.stop() };
}
