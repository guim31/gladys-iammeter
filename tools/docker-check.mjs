// -----------------------------------------------------------------------------
// Checks run inside the integration image, in the Gladys sandbox constraints
// (see CLAUDE.md, "Vérification Docker"), against a fake meter running in
// another container (FAKE_HOST): the real client, its error cases, then the
// whole integration against the SDK's fake Gladys.
// -----------------------------------------------------------------------------

import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { IamMeterClient } from '../src/iammeter/client.js';

process.env.LOG_LEVEL ??= 'warn';
const host = process.env.FAKE_HOST;
assert.ok(host, 'FAKE_HOST is required');

const client = new IamMeterClient({ timeoutMs: 2000 });
const reading = await client.read(host, { username: 'admin', password: 'admin' });
console.log(
  `client: ${reading.model ?? '?'} ${reading.serial}, ${reading.phases} phase(s), ${reading.total.power} W`,
);

const refused = await client
  .read(host, { username: 'admin', password: 'wrong' })
  .catch((err) => err);
assert.equal(refused.code, 'auth');
const silent = await new IamMeterClient({ timeoutMs: 1000 })
  .read(`${host.split(':')[0]}:9`, { username: 'admin', password: 'admin' })
  .catch((err) => err);
assert.equal(silent.code, 'unreachable');
console.log('client errors: auth and unreachable as expected');

const gladys = createFakeGladys({ config: { hosts: host, language: 'fr' } });
const app = registerHandlers(gladys, { timers: false });
await gladys.connect();
await app.ready;
const [device] = gladys.fake.discoveredDevices;
assert.ok(device, 'a device is discovered');
await gladys.fake.deviceCreated(device);
await app.hub.idle();
console.log(
  `integration: ${device.name}, ${device.features.length} features, ${gladys.fake.states.length} states`,
);
const ack = await gladys.fake.action('test_meters', {});
assert.equal(ack.success, true);
console.log(`action: ${ack.data.message.fr}`);
const scene = await gladys.fake.sceneAction('read_meter', { device: device.external_id });
assert.equal(scene.success, true);
console.log(`scene action: ${JSON.stringify(scene.data.outputs)}`);
await app.stop();
console.log(`memory: ${Math.round(process.memoryUsage().rss / 1e6)} MB RSS`);
console.log('docker check OK');
