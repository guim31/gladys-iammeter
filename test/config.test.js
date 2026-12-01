import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseHosts } from '../src/config.js';

test('addresses: IPs, names and ports, pasted URLs forgiven, mistakes set aside', () => {
  assert.deepEqual(
    parseHosts(
      'http://192.168.001.20/monitorjson, meter.lan;192.168.1.21:8080 192.168.1.22:80 300.1.1.1 a:99999 192.168.1.20',
    ),
    {
      hosts: ['192.168.1.20', 'meter.lan', '192.168.1.21:8080', '192.168.1.22'],
      invalid: ['300.1.1.1', 'a:99999'],
    },
  );
  assert.deepEqual(parseHosts(undefined), { hosts: [], invalid: [] });
  // Credentials pasted in a URL are dropped, even from the ignored entries.
  assert.deepEqual(parseHosts('http://admin:s3cret@192.0.2.5/ http://admin:s3cret@bad_host/'), {
    hosts: ['192.0.2.5'],
    invalid: ['bad_host'],
  });
});

test('defaults: admin/admin, 10 s, French names; an unknown value falls back', () => {
  assert.deepEqual(normalizeConfig({}), {
    hosts: [],
    invalidHosts: [],
    username: 'admin',
    password: 'admin',
    pollSeconds: 10,
    language: 'fr',
  });
  const config = normalizeConfig({
    hosts: '192.0.2.10',
    username: ' user ',
    password: 'p',
    poll_interval: '2',
    language: 'it',
  });
  assert.equal(config.username, 'user');
  assert.equal(config.password, 'p');
  assert.equal(config.pollSeconds, Number(DEFAULT_CONFIG.poll_interval));
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ poll_interval: '5' }).pollSeconds, 5);
});
