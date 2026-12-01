// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake IAMMETER meters (real
// HTTP servers on the loopback interface, tools/fake-iammeter.mjs), a clock
// the test moves, and the integration wired on top through registerHandlers.
// No timer runs: the tests read the meters with `world.hub.pollAll()`.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { IamMeterClient } from '../../src/iammeter/client.js';
import { FakeIamMeter } from '../../tools/fake-iammeter.mjs';

// The integration logs its life cycle; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const MODELS = [
  'WEM3080',
  'WEM3080-legacy',
  'WEM3050T',
  'WEM3080T',
  'WEM3080T-net',
  'WEM3162',
];

/** A started fake meter. */
export function fakeMeter(options) {
  return new FakeIamMeter(typeof options === 'string' ? { model: options } : options).start();
}

export function clock(start = 1_800_000_000_000) {
  let time = start;
  const now = () => time;
  now.advance = (ms) => {
    time += ms;
  };
  return now;
}

/**
 * @param {object} [options]
 * @param {FakeIamMeter[]} [options.meters] started fake meters
 * @param {object} [options.config] raw integration config (`hosts` filled from the meters)
 * @param {Array} [options.created] devices already created in Gladys
 */
export async function createWorld({
  meters = [],
  config = {},
  created = [],
  connect = true,
  timings = {},
} = {}) {
  const now = clock();
  const gladys = createFakeGladys({
    config: { language: 'en', hosts: meters.map((meter) => meter.host).join(', '), ...config },
    devices: created,
  });
  const app = registerHandlers(gladys, {
    client: new IamMeterClient({ timeoutMs: 500 }),
    timers: false,
    now,
    timings,
  });
  const world = { gladys, fake: gladys.fake, app, hub: app.hub, meters, now };
  world.stop = async () => {
    await app.stop();
    await Promise.all(meters.map((meter) => meter.stop()));
  };
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
  await world.hub.idle();
}

/** One reading cycle, a given time later. */
export async function tick(world, ms = 10_000) {
  world.now.advance(ms);
  await world.hub.pollAll();
  await world.hub.idle();
}

export const deviceId = (gladys, serial) => gladys.externalIds('meter', serial).device;
export const featureId = (gladys, serial, key) => gladys.externalIds('meter', serial).feature(key);
