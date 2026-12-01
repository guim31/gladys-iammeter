// -----------------------------------------------------------------------------
// A simulated IAMMETER meter: the local API of the real ones (HTTP basic
// authentication, /api/monitor and /monitorjson), answering a fixture of
// test/fixtures/iammeter. Used by the tests (on 127.0.0.1) and by the Docker
// check, where it runs in its own container:
//
//   node tools/fake-iammeter.mjs --model WEM3080T --port 80 [--password secret]
//
// Fixture names: WEM3080, WEM3080-legacy (old firmware: /monitorjson only,
// five values), WEM3050T, WEM3080T, WEM3080T-net (fourth "net" row), WEM3162.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FIXTURES = new URL('../test/fixtures/iammeter/', import.meta.url);

export function loadFixture(name) {
  const json = JSON.parse(readFileSync(new URL(`${name}.json`, FIXTURES), 'utf8'));
  delete json._source;
  return json;
}

export class FakeIamMeter {
  /**
   * @param {object} options
   * @param {string} options.model fixture name
   * @param {string} [options.serial] replaces `SN`
   * @param {string} [options.username]
   * @param {string} [options.password]
   * @param {number} [options.port] 0: a free port
   * @param {string} [options.bind]
   */
  constructor({
    model,
    serial,
    username = 'admin',
    password = 'admin',
    port = 0,
    bind = '127.0.0.1',
  }) {
    this.model = model;
    this.data = loadFixture(model);
    if (serial) {
      this.data.SN = serial;
    }
    this.username = username;
    this.password = password;
    this.port = port;
    this.bind = bind;
    // Older firmware has no /api/monitor.
    this.legacy = model === 'WEM3080-legacy' || model === 'WEM3162';
    this.online = true;
    this.requests = [];
    this.server = createServer((req, res) => this.handle(req, res));
  }

  async start() {
    await new Promise((resolve) => this.server.listen(this.port, this.bind, resolve));
    this.port = this.server.address().port;
    this.host = this.port === 80 ? this.bind : `${this.bind}:${this.port}`;
    return this;
  }

  async stop() {
    this.server.closeAllConnections?.();
    await new Promise((resolve) => this.server.close(() => resolve()));
  }

  handle(req, res) {
    this.requests.push(req.url);
    if (!this.online) {
      // A meter gone from the network: the connection drops.
      req.socket.destroy();
      return;
    }
    const expected = `Basic ${Buffer.from(`${this.username}:${this.password}`).toString('base64')}`;
    if (req.headers.authorization !== expected) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="IAMMETER"' });
      res.end('401 Unauthorized');
      return;
    }
    const path = req.url.split('?')[0];
    if (path === '/monitorjson' || (path === '/api/monitor' && !this.legacy)) {
      const body = { ...this.data };
      if (path === '/monitorjson') {
        // /monitorjson has neither the model nor the Wi-Fi signal.
        delete body.model;
        delete body.sig;
        delete body.ssid;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 page not found');
  }

  rows() {
    return this.data.Datas ?? [this.data.Data ?? this.data.data];
  }

  /** Total power (single-phase) or the power of a phase (0, 1, 2). */
  setPower(watts, phase = 0) {
    this.rows()[phase][2] = watts;
  }

  setVoltage(volts, phase = 0) {
    this.rows()[phase][0] = volts;
  }

  addImport(kwh, phase = 0) {
    const row = this.rows()[phase];
    row[3] = Number((row[3] + kwh).toFixed(3));
  }
}

// Command line: one meter on a port, until stopped.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : fallback;
  };
  const meter = await new FakeIamMeter({
    model: option('model', 'WEM3080T'),
    password: option('password', 'admin'),
    port: Number(option('port', 80)),
    bind: option('bind', '0.0.0.0'),
  }).start();
  console.log(`Fake IAMMETER ${meter.model} listening on port ${meter.port}`);
  const stop = () => meter.stop().then(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
