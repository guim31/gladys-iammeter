// -----------------------------------------------------------------------------
// The hub against fake meters and the SDK's fake Gladys: devices, states and
// their pace, reachability, scene events, connection status, configuration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONNECTION_TEXT } from '../src/texts.js';
import { createAll, createWorld, deviceId, fakeMeter, featureId, tick } from './helpers/world.js';

const statesOf = (world, serial, key) =>
  world.fake.states.filter(
    (state) => state.device_feature_external_id === featureId(world.gladys, serial, key),
  );

test('one device per meter, keyed on its serial, read by the container', async (t) => {
  const mono = await fakeMeter('WEM3080');
  const tri = await fakeMeter('WEM3080T');
  const world = await createWorld({ meters: [mono, tri] });
  t.after(() => world.stop());
  const devices = world.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((device) => device.external_id).sort(),
    [deviceId(world.gladys, 'TESTA001'), deviceId(world.gladys, 'TESTA004')].sort(),
  );
  for (const device of devices) {
    assert.equal(device.should_poll, false);
    assert.equal(device.poll_frequency, undefined);
  }
  const single = devices.find((device) => device.model === 'WEM3080');
  assert.equal(single.name, 'IAMMETER WEM3080 TESTA001');
  assert.deepEqual(
    single.features.map((feature) => feature.name),
    ['Power', 'Import index', 'Export index', 'Voltage', 'Current'],
  );
  assert.equal(single.params.find((param) => param.name === 'HOST').value, mono.host);
  const three = devices.find((device) => device.external_id.endsWith('TESTA004'));
  assert.equal(three.name, 'IAMMETER TESTA004', 'older firmware: no model');
  assert.equal(three.features.length, 12);
  assert.ok(three.features.some((feature) => feature.name === 'Voltage phase C'));
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  // Nothing is published for meters not added in Gladys.
  assert.equal(world.fake.states.length, 0);
});

test('adding a meter publishes every value, its badge and nudges the widget', async (t) => {
  const meter = await fakeMeter('WEM3080T-net');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  assert.equal(world.fake.states.length, 12);
  assert.equal(statesOf(world, 'TESTA005', 'power').at(-1).state, 1175);
  assert.equal(statesOf(world, 'TESTA005', 'energy-import').at(-1).state, 3210.452);
  assert.equal(statesOf(world, 'TESTA005', 'power-b').at(-1).state, -210);
  assert.equal(statesOf(world, 'TESTA005', 'current-a').at(-1).state, 4.21);
  assert.deepEqual(world.fake.transports.at(-1), {
    device_external_id: deviceId(world.gladys, 'TESTA005'),
    transport: 'local',
  });
  assert.ok(world.fake.widgetRefreshes.includes('live_meter'));
});

test('powers follow the readings, indexes and voltages once a minute, all after 30 min', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  const count = (key) => statesOf(world, 'TESTA001', key).length;
  assert.equal(count('power'), 1);

  meter.setPower(1500);
  meter.addImport(0.01);
  meter.setVoltage(231.4);
  await tick(world, 10_000);
  assert.equal(count('power'), 2);
  assert.equal(count('energy-import'), 1, 'index waits for the minute');
  assert.equal(count('voltage'), 1);

  await tick(world, 10_000); // nothing changed
  assert.equal(count('power'), 2);

  await tick(world, 45_000); // a minute after the creation
  assert.equal(count('energy-import'), 2);
  assert.equal(statesOf(world, 'TESTA001', 'energy-import').at(-1).state, 981.33);
  assert.equal(count('voltage'), 2);
  assert.equal(count('current'), 1, 'unchanged current not sent again');

  await tick(world, 31 * 60_000); // heartbeat
  assert.equal(count('current'), 2);
  assert.equal(count('power'), 3);
});

test('all meters share a budget of states per minute', async (t) => {
  const meter = await fakeMeter('WEM3080T');
  const world = await createWorld({ meters: [meter], timings: { stateBudget: 14 } });
  t.after(() => world.stop());
  await createAll(world); // 12 states, forced
  meter.setPower(10, 0);
  meter.setPower(20, 1);
  meter.setPower(30, 2);
  await tick(world, 1000);
  // Four powers changed (total and three phases), two fit.
  const sent = world.fake.states.length - 12;
  assert.equal(sent, 2);
  await tick(world, 60_000);
  assert.equal(statesOf(world, 'TESTA004', 'power').at(-1).state, 60);
  assert.equal(statesOf(world, 'TESTA004', 'power-c').at(-1).state, 30);
});

test('a meter silent for three readings is unreachable, then back, with scene events', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  const device = deviceId(world.gladys, 'TESTA001');
  meter.online = false;
  await tick(world);
  await tick(world);
  assert.equal(world.fake.sceneEvents.length, 0, 'two failures are not enough');
  await tick(world);
  assert.deepEqual(world.fake.sceneEvents, [{ key: 'meter_unreachable', data: { device } }]);
  assert.deepEqual(world.fake.transports.at(-1), {
    device_external_id: device,
    transport: 'unreachable',
  });
  assert.deepEqual(world.fake.connectionStatus.message, CONNECTION_TEXT.noAnswer);
  await tick(world);
  assert.equal(world.fake.sceneEvents.length, 1, 'one event per transition');

  meter.online = true;
  await tick(world);
  assert.deepEqual(world.fake.sceneEvents.at(-1), { key: 'meter_back_online', data: { device } });
  assert.deepEqual(world.fake.transports.at(-1), {
    device_external_id: device,
    transport: 'local',
  });
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('readings asked by an action do not count towards the unreachable detection', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  meter.online = false;
  await tick(world);
  await world.fake.action('test_meters', {});
  await world.fake.action('test_meters', {});
  await world.fake.sceneAction('read_meter', { device: deviceId(world.gladys, 'TESTA001') });
  assert.equal(world.fake.sceneEvents.length, 0);
  assert.notEqual(world.hub.records.get('TESTA001').reachable, false);
});

test('a phase going down and up fires one event each, with its letter and voltage', async (t) => {
  const meter = await fakeMeter('WEM3080T');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  const device = deviceId(world.gladys, 'TESTA004');
  meter.setVoltage(0, 1);
  await tick(world);
  meter.setVoltage(150, 1); // between the thresholds: still lost
  await tick(world);
  meter.setVoltage(229.6, 1);
  await tick(world);
  assert.deepEqual(world.fake.sceneEvents, [
    { key: 'phase_lost', data: { device, phase: 'B', voltage: 0 } },
    { key: 'phase_restored', data: { device, phase: 'B', voltage: 230 } },
  ]);
});

test('no phase event on the first reading, nor for a meter not added in Gladys', async (t) => {
  const meter = await fakeMeter('WEM3050T'); // phase A reads 0 A but 228.5 V, phase C 220 V
  meter.setVoltage(0, 2);
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  meter.setVoltage(230, 2);
  await tick(world);
  assert.equal(world.fake.sceneEvents.length, 0);
});

test('a meter added in Gladys but off at start is marked unreachable, without event', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const first = await createWorld({ meters: [meter] });
  const created = first.fake.discoveredDevices;
  await first.app.stop();
  meter.online = false;
  const world = await createWorld({ meters: [meter], created });
  t.after(() => world.stop());
  await tick(world);
  await tick(world);
  assert.deepEqual(world.fake.transports.at(-1), {
    device_external_id: deviceId(world.gladys, 'TESTA001'),
    transport: 'unreachable',
  });
  assert.equal(world.fake.sceneEvents.length, 0);
  assert.equal(world.fake.discoveredDevices.at(-1).name, 'IAMMETER WEM3080 TESTA001');
  meter.online = true;
  await tick(world);
  assert.deepEqual(world.fake.transports.at(-1).transport, 'local');
  assert.equal(world.fake.sceneEvents.length, 0, 'no "back" without a "lost" before');
});

test('connection status: no address, refused password, then healed by the configuration', async (t) => {
  const empty = await createWorld({});
  t.after(() => empty.stop());
  assert.deepEqual(empty.fake.connectionStatus.message, CONNECTION_TEXT.noHost);

  const meter = await fakeMeter({ model: 'WEM3080', password: 'meter-pass' });
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  assert.deepEqual(world.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.badCredentials,
  });
  assert.equal(world.fake.discoveredDevices.length, 0);
  await world.fake.configUpdated({ ...world.fake.config, password: 'meter-pass' });
  await world.hub.idle();
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  assert.equal(world.fake.discoveredDevices.length, 1);
});

test('the timer reads the meters by itself, without any poll from Gladys', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  meter.setPower(-640.5);
  world.hub.timersEnabled = true;
  world.hub.config = { ...world.hub.config, pollSeconds: 0.05 };
  world.hub.startTimers();
  const feature = featureId(world.gladys, 'TESTA001', 'power');
  for (let wait = 0; wait < 100 && world.fake.lastState(feature) !== -640.5; wait += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(world.fake.lastState(feature), -640.5);
});

test('a poll from Gladys reads the meter, unless the timer just did', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  const [device] = world.fake.discoveredDevices;
  const before = meter.requests.length;
  await world.fake.poll(device);
  assert.equal(meter.requests.length, before);
  world.now.advance(6000);
  await world.fake.poll(device);
  assert.equal(meter.requests.length, before + 1);
});

test('Gladys restarting gets the devices and states again', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  const states = world.fake.states.length;
  const published = world.fake.discoveredDevices.length;
  await world.hub.resync(world.hub.config);
  await world.hub.idle();
  assert.ok(world.fake.states.length >= states + 5);
  assert.ok(world.fake.discoveredDevices.length >= published);
});
