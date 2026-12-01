// -----------------------------------------------------------------------------
// What the integration writes at the default level (LOG_LEVEL=info): the life
// cycle only. A normal run writes nothing; a failure that repeats at every
// reading is written once, then once when it heals; never a password.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAll, createWorld, fakeMeter, tick } from './helpers/world.js';

function captureLogs(t) {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'info';
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) {
    t.mock.method(console, name, (...args) => lines.push(args.join(' ')));
  }
  return lines;
}

test('a normal run writes nothing at the info level', async (t) => {
  const meter = await fakeMeter('WEM3080T');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  const lines = captureLogs(t);
  const sent = world.fake.states.length;
  for (const watts of [300, 1500, -1200, 800]) {
    meter.setPower(watts, 0);
    meter.addImport(0.02, 0);
    await tick(world, 30_000);
  }
  assert.ok(world.fake.states.length > sent, 'states were published');
  assert.deepEqual(lines, []);
});

test('a lost meter is logged once when lost, once when back', async (t) => {
  const meter = await fakeMeter('WEM3080');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  await createAll(world);
  const lines = captureLogs(t);
  meter.online = false;
  for (let i = 0; i < 6; i += 1) {
    await tick(world);
  }
  meter.online = true;
  await tick(world);
  await tick(world);
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /TESTA001 .*does not answer/);
  assert.match(lines[1], /TESTA001 answers again/);
});

test('a refused password is written once, and never shows the password', async (t) => {
  const meter = await fakeMeter({ model: 'WEM3080', password: 'meter-pass' });
  const lines = captureLogs(t);
  const world = await createWorld({ meters: [meter], config: { password: 'typo-pass' } });
  t.after(() => world.stop());
  for (let i = 0; i < 4; i += 1) {
    await tick(world);
  }
  const refused = lines.filter((line) => /refused/.test(line));
  assert.equal(refused.length, 1, lines.join('\n'));
  assert.ok(lines.every((line) => !/typo-pass|meter-pass/.test(line)));
});
