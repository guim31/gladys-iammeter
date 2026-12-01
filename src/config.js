// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two readings of every meter (`poll_interval` options).
// Five seconds at least: the meter refreshes its values about once a second,
// and its small Wi-Fi web server also serves the IAMMETER cloud upload.
export const POLL_INTERVALS = [5, 10, 30, 60];

export const DEFAULT_CONFIG = {
  hosts: '',
  username: 'admin',
  password: '',
  poll_interval: '10',
  language: 'fr',
};

// The factory password of the meter web page (and of its local API).
export const FACTORY_PASSWORD = 'admin';

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HOST_NAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)*$/i;
export const MAX_HOSTS = 16;

/**
 * Parse the address list (commas, semicolons, spaces or new lines): IPv4
 * addresses or host names, with an optional port (`192.168.1.20:8080`).
 * @param {unknown} raw
 * @returns {{ hosts: string[], invalid: string[] }}
 */
export function parseHosts(raw) {
  const hosts = [];
  const invalid = [];
  const entries = typeof raw === 'string' ? raw.split(/[\s,;]+/) : [];
  for (const entry of entries) {
    // Forgive a pasted URL: http://192.168.1.20/monitorjson -> 192.168.1.20
    const text = entry
      .trim()
      .replace(/^https?:\/\//i, '')
      // Credentials pasted in a URL (admin:secret@...) are dropped, never kept.
      .replace(/^[^@/]*@/, '')
      .replace(/\/.*$/, '');
    if (!text) {
      continue;
    }
    const [, name, port] = text.match(/^([^:]+)(?::(\d{1,5}))?$/) ?? [];
    let normalized = null;
    if (name && (port === undefined || (Number(port) >= 1 && Number(port) <= 65535))) {
      const match = name.match(IPV4);
      let host = null;
      if (match) {
        if (match.slice(1).every((part) => Number(part) <= 255)) {
          host = match.slice(1).map(Number).join('.');
        }
      } else if (HOST_NAME.test(name) && !/^\d+$/.test(name.replace(/\./g, ''))) {
        host = name.toLowerCase();
      }
      if (host) {
        normalized = port === undefined || Number(port) === 80 ? host : `${host}:${Number(port)}`;
      }
    }
    if (normalized === null) {
      // Shown in the logs and the test report: without what precedes an @.
      invalid.push(text.replace(/^.*@/, '').slice(0, 64));
    } else if (!hosts.includes(normalized) && hosts.length < MAX_HOSTS) {
      hosts.push(normalized);
    }
  }
  return { hosts, invalid };
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { hosts, invalid } = parseHosts(typeof source.hosts === 'string' ? source.hosts : '');
  const interval = Number(source.poll_interval ?? DEFAULT_CONFIG.poll_interval);
  const username =
    typeof source.username === 'string' && source.username.trim()
      ? source.username.trim()
      : DEFAULT_CONFIG.username;
  const password =
    typeof source.password === 'string' && source.password !== ''
      ? source.password
      : FACTORY_PASSWORD;
  return {
    hosts,
    invalidHosts: invalid,
    username,
    password,
    pollSeconds: POLL_INTERVALS.includes(interval)
      ? interval
      : Number(DEFAULT_CONFIG.poll_interval),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
