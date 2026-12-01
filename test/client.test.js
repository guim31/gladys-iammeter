// -----------------------------------------------------------------------------
// The client and the parser, against the fixtures and a fake meter (a real
// HTTP server on 127.0.0.1).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { IamMeterClient, IamMeterError } from '../src/iammeter/client.js';
import { FormatError, parseMonitor } from '../src/iammeter/parse.js';
import { loadFixture } from '../tools/fake-iammeter.mjs';
import { fakeMeter } from './helpers/world.js';

const ADMIN = { username: 'admin', password: 'admin' };

test('a single-phase answer: seven values, model and Wi-Fi signal', () => {
  const reading = parseMonitor(loadFixture('WEM3080'));
  assert.equal(reading.serial, 'TESTA001');
  assert.equal(reading.model, 'WEM3080');
  assert.equal(reading.wifi, 100);
  assert.equal(reading.phases, 1);
  assert.deepEqual(reading.total, {
    voltage: 228.5,
    current: 0,
    power: 0,
    importKwh: 981.32,
    exportKwh: 0,
    frequency: 50.01,
    powerFactor: 0,
  });
});

test('an older single-phase firmware: five values, no frequency nor power factor', () => {
  const reading = parseMonitor(loadFixture('WEM3080-legacy'));
  assert.equal(reading.model, null);
  assert.equal(reading.total.power, 99);
  assert.equal(reading.total.frequency, null);
  assert.equal(reading.total.powerFactor, null);
});

test('a WEM3162 answers a lowercase list without serial: the MAC address identifies it', () => {
  const reading = parseMonitor(loadFixture('WEM3162'));
  assert.equal(reading.serial, '02000000a006');
  assert.equal(reading.total.importKwh, 75.4);
});

test('three-phase: totals are the sums of the phases', () => {
  const reading = parseMonitor(loadFixture('WEM3080T'));
  assert.equal(reading.phases, 3);
  assert.equal(reading.lines.length, 3);
  assert.equal(reading.total.power, 2198 + 1100 + 1213);
  assert.equal(Number(reading.total.importKwh.toFixed(3)), 33.351);
  assert.equal(Number(reading.total.exportKwh.toFixed(3)), 32.955);
  assert.equal(reading.total.frequency, 49.99);
  assert.equal(reading.lines[1].powerFactor, 0.5);
});

test('three-phase with a "net" row: the totals are the net ones', () => {
  const reading = parseMonitor(loadFixture('WEM3080T-net'));
  assert.equal(reading.lines.length, 3);
  assert.equal(reading.total.power, 1175);
  assert.equal(reading.total.importKwh, 3210.452);
  assert.equal(reading.total.exportKwh, 205.118);
  assert.equal(reading.total.powerFactor, 0.91);
});

test('a dead phase reads 0 Hz: the frequency comes from a live one', () => {
  const reading = parseMonitor(loadFixture('WEM3050T'));
  assert.equal(reading.total.frequency, 50.01);
  assert.equal(reading.total.power, 1700.9);
});

test('missing fields: a value absent is null, a missing power or serial is refused', () => {
  const partial = parseMonitor({ SN: 'X1', Data: [230.1, 'n/a', 120] });
  assert.equal(partial.total.current, null);
  assert.equal(partial.total.importKwh, null);
  assert.throws(() => parseMonitor({ SN: 'X1', Data: [230.1] }), FormatError);
  assert.throws(() => parseMonitor({ Data: [230, 1, 100, 1, 0] }), FormatError);
  assert.throws(() => parseMonitor({ SN: 'X1', Datas: [[230, 1, 100]] }), FormatError);
  assert.throws(() => parseMonitor({ SN: 'X1' }), FormatError);
  assert.throws(() => parseMonitor([]), FormatError);
  assert.throws(() => parseMonitor({ SN: '../etc', Data: [1, 1, 1, 1, 1] }), FormatError);
});

test('the client reads /api/monitor with basic authentication', async (t) => {
  const meter = await fakeMeter('WEM3050T');
  t.after(() => meter.stop());
  const client = new IamMeterClient();
  const reading = await client.read(meter.host, ADMIN);
  assert.equal(reading.serial, 'TESTA003');
  assert.equal(reading.model, 'WEM3050T');
  assert.deepEqual(meter.requests, ['/api/monitor']);
});

test('an older firmware without /api/monitor is read on /monitorjson, then directly', async (t) => {
  const meter = await fakeMeter('WEM3080-legacy');
  t.after(() => meter.stop());
  const client = new IamMeterClient();
  await client.read(meter.host, ADMIN);
  await client.read(meter.host, ADMIN);
  assert.deepEqual(meter.requests, ['/api/monitor', '/monitorjson', '/monitorjson']);
});

test('a wrong password is an auth error, which never shows the password', async (t) => {
  const meter = await fakeMeter({ model: 'WEM3080', password: 's3cret' });
  t.after(() => meter.stop());
  const error = await new IamMeterClient()
    .read(meter.host, { username: 'admin', password: 'wrong-pass' })
    .catch((err) => err);
  assert.ok(error instanceof IamMeterError);
  assert.equal(error.code, 'auth');
  assert.doesNotMatch(error.message, /wrong-pass|s3cret/);
  const ok = await new IamMeterClient().read(meter.host, { username: 'admin', password: 's3cret' });
  assert.equal(ok.serial, 'TESTA001');
});

test('no answer, a timeout, another device: unreachable, unreachable, format', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const host = meter.host;
  await meter.stop();
  const closed = await new IamMeterClient().read(host, ADMIN).catch((err) => err);
  assert.equal(closed.code, 'unreachable');

  const silent = createServer(() => {});
  const other = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html>router</html>');
  });
  await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    silent.closeAllConnections();
    silent.close();
    other.close();
  });
  const timeout = await new IamMeterClient({ timeoutMs: 100 })
    .read(`127.0.0.1:${silent.address().port}`, ADMIN)
    .catch((err) => err);
  assert.equal(timeout.code, 'unreachable');
  const format = await new IamMeterClient()
    .read(`127.0.0.1:${other.address().port}`, ADMIN)
    .catch((err) => err);
  assert.equal(format.code, 'format');
});
