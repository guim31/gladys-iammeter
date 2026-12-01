// -----------------------------------------------------------------------------
// HTTP client of the local API of an IAMMETER meter.
//
// Plain HTTP on the LAN, HTTP basic authentication with the credentials of the
// meter web page (admin/admin out of the box). Current firmware serves
// /api/monitor (with `model` and Wi-Fi signal); older firmware only
// /monitorjson, which the current one still serves: the path that answered is
// remembered per address, a 404 switches to the other one.
// -----------------------------------------------------------------------------

import { FormatError, parseMonitor } from './parse.js';

export const PATHS = ['/api/monitor', '/monitorjson'];
const TIMEOUT_MS = 5000;
const MAX_BODY = 64 * 1024;

/**
 * `code`: `unreachable` (no answer, timeout), `auth` (401/403: wrong user name
 * or password), `http` (another status), `format` (not an IAMMETER answer).
 */
export class IamMeterError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class IamMeterClient {
  /**
   * @param {object} [options]
   * @param {typeof fetch} [options.fetch]
   * @param {number} [options.timeoutMs]
   */
  constructor({ fetch: fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.paths = new Map(); // host -> path that answered last
  }

  /**
   * Read a meter.
   * @param {string} host `192.0.2.10` or `192.0.2.10:8080`
   * @param {{ username: string, password: string }} credentials
   */
  async read(host, { username, password }) {
    const known = this.paths.get(host);
    const order = known ? [known, ...PATHS.filter((path) => path !== known)] : PATHS;
    let lastError = null;
    for (const path of order) {
      try {
        const json = await this.get(host, path, username, password);
        this.paths.set(host, path);
        return parseMonitor(json);
      } catch (err) {
        if (err instanceof FormatError) {
          throw new IamMeterError('format', `${host}: not an IAMMETER answer (${err.message})`);
        }
        if (!(err instanceof IamMeterError) || err.status !== 404) {
          throw err;
        }
        lastError = err;
      }
    }
    throw new IamMeterError('format', `${host}: no IAMMETER API (${lastError.message})`);
  }

  async get(host, path, username, password) {
    const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
    let response;
    try {
      response = await this.fetch(`http://${host}${path}`, {
        headers: { Authorization: authorization, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch (err) {
      const reason = err?.name === 'TimeoutError' ? 'timeout' : (err?.cause?.code ?? err?.message);
      throw new IamMeterError('unreachable', `${host}: no answer (${reason})`);
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => {});
      throw new IamMeterError('auth', `${host}: user name or password refused`);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const error = new IamMeterError('http', `${host}${path}: HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    let text;
    try {
      text = await response.text();
    } catch {
      throw new IamMeterError('unreachable', `${host}: answer cut off`);
    }
    if (text.length > MAX_BODY) {
      throw new IamMeterError('format', `${host}: answer too large`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new FormatError('not JSON');
    }
  }
}
