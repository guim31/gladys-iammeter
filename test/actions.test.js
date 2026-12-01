// -----------------------------------------------------------------------------
// The Configuration action, the scene action and the widget, through the
// SDK's fake Gladys. A failure is thrown (Gladys shows it in red) with a
// message in four languages; only a real success is returned (green).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { ACTION_TEXT } from '../src/texts.js';
import { MODELS, createAll, createWorld, deviceId, fakeMeter, tick } from './helpers/world.js';

test('"Test the meters" reports each address; green when one is read', async (t) => {
  const meter = await fakeMeter('WEM3050T');
  const world = await createWorld({
    meters: [meter],
    config: { hosts: `${meter.host}, 300.1.1.1` },
  });
  t.after(() => world.stop());
  const ack = await world.fake.action('test_meters', {});
  assert.equal(ack.success, true, JSON.stringify(ack));
  assert.match(
    ack.data.message.en,
    /IAMMETER WEM3050T TESTA003 \(127\.0\.0\.1:\d+\): read, 1,701 W/,
  );
  assert.match(ack.data.message.fr, /lu, 1\s701 W · Adresses ignorées : 300\.1\.1\.1\./);
  assert.match(ack.data.message.de, /gelesen/);
  assert.match(ack.data.message.es, /leído/);
});

test('"Test the meters" fails in red when no meter answers, or without address', async (t) => {
  const meter = await fakeMeter({ model: 'WEM3080', password: 'other' });
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  const ack = await world.fake.action('test_meters', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /identifiant ou mot de passe refusé/);
  assert.match(ack.error.en, /user name or password refused/);

  const empty = await createWorld({});
  t.after(() => empty.stop());
  const none = await empty.fake.action('test_meters', {});
  assert.equal(none.success, false);
  assert.deepEqual(none.error, ACTION_TEXT.noHost);
});

test('"Read an IAMMETER meter" gives the values; fails on an unknown or silent meter', async (t) => {
  const meter = await fakeMeter('WEM3080T-net');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  const device = deviceId(world.gladys, 'TESTA005');
  meter.setPower(-300, 1);
  const ok = await world.fake.sceneAction('read_meter', { device });
  assert.equal(ok.success, true);
  assert.deepEqual(ok.data.outputs, {
    power: 1175,
    import_kwh: 3210.452,
    export_kwh: 205.118,
    voltage: 230.5,
    frequency: 50.02,
    power_factor: 0.91,
  });

  const unknown = await world.fake.sceneAction('read_meter', { device: 'nothing' });
  assert.equal(unknown.success, false);
  assert.deepEqual(unknown.error, ACTION_TEXT.unknownMeter);

  meter.online = false;
  const silent = await world.fake.sceneAction('read_meter', { device });
  assert.equal(silent.success, false);
  assert.equal(silent.error.fr, ACTION_TEXT.meterUnreachable.fr);
});

test('the widget content is valid for every model, language and setting', async (t) => {
  const meters = await Promise.all(MODELS.map((model) => fakeMeter(model)));
  const world = await createWorld({ meters });
  t.after(() => world.stop());
  await createAll(world);
  for (const device of world.fake.discoveredDevices) {
    const featureIds = device.features.map((feature) => feature.external_id);
    for (const language of ['en', 'fr', 'de', 'es']) {
      for (const hide of [false, true]) {
        const ack = await world.fake.widgetGet('live_meter', {
          settings: { meter: device.external_id, hide_phases: hide },
          language,
        });
        assert.equal(ack.success, true);
        const content = ack.data.content;
        assert.deepEqual(validateWidgetContent(content), [], `${device.name} ${language}`);
        assert.ok(content.components.length <= 8);
        // The tiles are bound to features of the device.
        for (const component of content.components.filter((c) => c.device_feature)) {
          assert.ok(featureIds.includes(component.device_feature), component.device_feature);
        }
        const status = content.components.find((c) => c.type === 'status');
        for (const item of status.items) {
          assert.ok(String(item.value).length <= 40, item.value);
        }
        assert.equal(status.items.length === 1, hide, 'phases hidden on request only');
      }
    }
  }
});

test('the widget shows the name given in Gladys, phases, frequency, and a silent meter', async (t) => {
  const meter = await fakeMeter('WEM3050T');
  const world = await createWorld({ meters: [meter] });
  t.after(() => world.stop());
  const [device] = world.fake.discoveredDevices;
  await world.fake.deviceCreated({ ...device, name: 'Tableau général' });
  await world.hub.idle();
  const get = async () =>
    (await world.fake.widgetGet('live_meter', { settings: {}, language: 'fr' })).data.content;
  let content = await get();
  assert.equal(content.components[0].label, 'Puissance');
  assert.equal(content.components[0].value, 1701);
  const status = content.components.at(-1).items;
  assert.deepEqual(
    status.map((item) => item.label),
    ['Phase A', 'Phase B', 'Phase C', 'Fréquence', 'Tableau général'],
  );
  assert.equal(status[1].value, '229 V · 7,9 A · 1 701 W · PF 0,95');
  assert.equal(status[3].value, '50,01 Hz');

  meter.online = false;
  await tick(world);
  await tick(world);
  await tick(world);
  content = await get();
  assert.equal(content.components.at(-1).items.at(-1).value, 'ne répond pas');
});

test('the widget asks for a meter when there is none', async (t) => {
  const world = await createWorld({});
  t.after(() => world.stop());
  const ack = await world.fake.widgetGet('live_meter', { settings: {}, language: 'de' });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.match(ack.data.content.components[0].text, /Noch kein IAMMETER-Zähler/);
});
