// -----------------------------------------------------------------------------
// IamMeterHub: reads every configured meter on its own timer, publishes the
// devices and their states, the reachability badges, the connection status
// and the scene events.
//
// Pace: `should_poll: false` and an internal timer (5 s to 1 min). Powers are
// sent at every reading when they change; indexes, voltages and currents at
// most once a minute; every value again after 30 min without change
// (heartbeat, so Gladys never shows "no recent value"). All meters share a budget of 240 states a minute (the core
// caps an integration at 300).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import {
  PHASES,
  buildDevice,
  deviceIds,
  deviceName,
  featureSpec,
  readingValues,
  recordFromDevice,
} from './devices.js';
import { IamMeterClient } from './iammeter/client.js';
import { modelOf } from './iammeter/parse.js';
import { CONNECTION_TEXT } from './texts.js';

const logger = createLogger({ name: 'iammeter' });

export const WIDGET_KEY = 'live_meter';

export const TRIGGERS = {
  UNREACHABLE: 'meter_unreachable',
  BACK_ONLINE: 'meter_back_online',
  PHASE_LOST: 'phase_lost',
  PHASE_RESTORED: 'phase_restored',
};

// A phase is lost under 100 V, back from 180 V (no flapping in between).
export const PHASE_LOST_BELOW_V = 100;
export const PHASE_BACK_FROM_V = 180;

export const DEFAULT_TIMINGS = {
  failuresBeforeUnreachable: 3,
  slowPublishMs: 60_000,
  heartbeatMs: 30 * 60_000,
  stateBudget: 240,
  widgetNudgeMs: 10_000,
};

export class IamMeterHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake)
   * @param {IamMeterClient} [options.client]
   * @param {boolean} [options.timers] false in the tests: they call pollAll()
   * @param {() => number} [options.now] clock
   * @param {object} [options.timings]
   */
  constructor({ gladys, client = new IamMeterClient(), timers = true, now = Date.now, timings }) {
    this.gladys = gladys;
    this.client = client;
    this.timersEnabled = timers;
    this.now = now;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.config = null;
    this.records = new Map(); // serial -> meter
    this.hosts = new Map(); // host -> { serial, problem }
    this.spent = [];
    this.timer = null;
    this.polling = null;
    this.devicesDirty = false;
    this.statusKey = null;
    this.lastWidgetNudge = -Infinity;
    this.pending = new Set();
  }

  // --- Life cycle --------------------------------------------------------------

  async start(config) {
    this.config = config;
    // Meters already added in Gladys exist even when they do not answer yet.
    for (const device of this.gladys.devices ?? []) {
      const known = recordFromDevice(this.gladys, device);
      if (known && !this.records.has(known.serial)) {
        this.records.set(known.serial, this.newRecord(known));
      }
    }
    logger.info(`Reading ${config.hosts.length} IAMMETER address(es)`);
    if (config.invalidHosts.length > 0) {
      logger.warn(`Ignored addresses: ${config.invalidHosts.join(', ')}`);
    }
    try {
      await this.pollAll();
      this.devicesDirty = true;
      await this.publishDevices();
      await this.publishTransports();
    } finally {
      this.startTimers();
    }
  }

  async reconfigure(config) {
    this.stopTimers();
    await this.idle();
    const credentialsChanged =
      config.username !== this.config?.username || config.password !== this.config?.password;
    this.config = config;
    for (const host of this.hosts.keys()) {
      if (!config.hosts.includes(host) || credentialsChanged) {
        this.hosts.delete(host);
      }
    }
    logger.info(`Configuration updated: ${config.hosts.length} address(es)`);
    this.statusKey = null;
    try {
      await this.pollAll();
      this.devicesDirty = true;
      await this.publishDevices();
    } finally {
      this.startTimers();
    }
  }

  /** Gladys came back: send again what it may have lost. */
  async resync(config) {
    this.config = config;
    this.statusKey = null;
    this.devicesDirty = true;
    await this.publishDevices();
    for (const record of this.records.values()) {
      record.slowAt = -Infinity;
      await this.publishStates(record, { force: true }).catch(() => {});
    }
    await this.publishTransports();
    await this.publishConnectionStatus();
  }

  startTimers() {
    if (!this.timersEnabled || this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      this.pollAll().catch((err) => logger.debug(`Reading cycle failed: ${err.message}`));
    }, this.config.pollSeconds * 1000);
    this.timer.unref?.();
  }

  stopTimers() {
    clearInterval(this.timer);
    this.timer = null;
  }

  async stop() {
    this.stopTimers();
    await this.idle();
  }

  async idle() {
    await this.polling;
    await Promise.allSettled([...this.pending]);
  }

  track(promise) {
    const tracked = promise
      .catch((err) => logger.debug(`Background task failed: ${err.message}`))
      .finally(() => this.pending.delete(tracked));
    this.pending.add(tracked);
    return tracked;
  }

  newRecord({ serial, host, phases, model, firmware = null }) {
    return {
      serial,
      host,
      phases,
      model,
      firmware,
      reachable: null,
      failures: 0,
      reading: null,
      readAt: -Infinity,
      slowAt: -Infinity,
      phaseUp: {},
      sent: {}, // key -> { value, at }: what Gladys has, for the dedup and heartbeat
    };
  }

  // --- Reading -----------------------------------------------------------------

  /** Read every configured address once (the timer's job); one cycle at a time. */
  pollAll() {
    this.polling ??= (async () => {
      try {
        const hosts = new Set(this.config.hosts);
        await Promise.all([...hosts].map((host) => this.readHost(host)));
        // A meter added in Gladys whose address left the configuration.
        for (const record of this.records.values()) {
          if (!hosts.has(record.host)) {
            this.markFailure(record);
          }
        }
        if (this.devicesDirty) {
          await this.publishDevices().catch((err) =>
            logger.debug(`Devices not published: ${err.message}`),
          );
        }
        await this.publishConnectionStatus().catch(() => {});
      } finally {
        this.polling = null;
      }
    })();
    return this.polling;
  }

  /**
   * Read one address. `count`: whether a failure counts towards the
   * unreachable detection (the timer's readings only, at a steady pace).
   * @returns {Promise<{ ok: boolean, code?: string, record?: object }>}
   */
  async readHost(host, { count = true } = {}) {
    const entry = this.hosts.get(host) ?? { serial: null, problem: null };
    this.hosts.set(host, entry);
    let reading;
    try {
      reading = await this.client.read(host, this.config);
    } catch (err) {
      const code = err.code ?? 'unreachable';
      if (entry.problem !== code) {
        // Once per address and kind of failure, once again when it heals.
        const unknown = !entry.serial;
        if (code === 'auth' || code === 'format' || unknown) {
          logger.warn(err.message);
        } else {
          logger.debug(err.message);
        }
      }
      entry.problem = code;
      const record = entry.serial
        ? this.records.get(entry.serial)
        : [...this.records.values()].find((known) => known.host === host);
      if (record && count) {
        this.markFailure(record);
      }
      return { ok: false, code };
    }
    if (entry.problem) {
      // A warned problem (credentials, not a meter, never read) gets its line when it heals.
      const warned = ['auth', 'format'].includes(entry.problem) || !entry.serial;
      logger[warned ? 'info' : 'debug'](`${host}: answering again`);
    }
    entry.problem = null;
    if (entry.serial && entry.serial !== reading.serial) {
      // Another meter at this address: the previous one is not read any more.
      const previous = this.records.get(entry.serial);
      if (previous && previous.host === host && count) {
        previous.failures = this.timings.failuresBeforeUnreachable - 1;
        this.markFailure(previous);
      }
    }
    entry.serial = reading.serial;
    const record = this.onReading(host, reading);
    return { ok: true, record };
  }

  onReading(host, reading) {
    const model = modelOf(reading);
    let record = this.records.get(reading.serial);
    if (!record) {
      record = this.newRecord({ serial: reading.serial, host, phases: reading.phases, model });
      this.records.set(record.serial, record);
      logger.info(`Found ${deviceName(record)} at ${host}`);
      this.devicesDirty = true;
    }
    if (
      record.host !== host ||
      record.phases !== reading.phases ||
      record.model !== model ||
      (reading.firmware && record.firmware !== reading.firmware)
    ) {
      record.host = host;
      record.phases = reading.phases;
      record.model = model;
      record.firmware = reading.firmware ?? record.firmware;
      this.devicesDirty = true;
    }
    const wasUnreachable = record.reachable === false;
    record.failures = 0;
    record.reachable = true;
    record.reading = reading;
    record.readAt = this.now();
    if (wasUnreachable) {
      logger.info(`IAMMETER ${record.serial} answers again`);
      // "Back" only after a "lost" event: never for a meter not read since the start.
      this.onReachabilityChange(record, record.lostNotified ? TRIGGERS.BACK_ONLINE : null);
      record.lostNotified = false;
    }
    this.checkPhases(record, wasUnreachable);
    this.track(this.publishStates(record));
    this.requestWidgetRefresh();
    return record;
  }

  markFailure(record) {
    record.failures += 1;
    if (record.reachable !== false && record.failures >= this.timings.failuresBeforeUnreachable) {
      const known = record.reachable === true;
      record.reachable = false;
      record.lostNotified = known && this.isCreated(record);
      record.phaseUp = {};
      logger.info(`IAMMETER ${record.serial} (${record.host}) does not answer`);
      this.onReachabilityChange(record, known ? TRIGGERS.UNREACHABLE : null);
    }
  }

  onReachabilityChange(record, trigger) {
    if (this.isCreated(record)) {
      this.track(this.publishTransports([record]));
      if (trigger) {
        this.track(
          this.gladys.publishSceneEvent(trigger, { device: this.deviceExternalId(record) }),
        );
      }
    }
    this.requestWidgetRefresh(true);
  }

  /**
   * One event per phase going down or up (three-phase meters). Nothing on the
   * first reading, nor on the first one after a loss of contact.
   */
  checkPhases(record, afterGap) {
    if (record.phases !== 3) {
      return;
    }
    record.reading.lines.forEach((line, index) => {
      const phase = PHASES[index];
      const voltage = line.voltage;
      if (voltage === null) {
        return;
      }
      const before = record.phaseUp[phase];
      let now = before;
      if (voltage < PHASE_LOST_BELOW_V) {
        now = false;
      } else if (voltage >= PHASE_BACK_FROM_V) {
        now = true;
      }
      record.phaseUp[phase] = now;
      if (before === undefined || now === undefined || before === now || afterGap) {
        return;
      }
      if (this.isCreated(record)) {
        this.track(
          this.gladys.publishSceneEvent(now ? TRIGGERS.PHASE_RESTORED : TRIGGERS.PHASE_LOST, {
            device: this.deviceExternalId(record),
            phase: phase.toUpperCase(),
            voltage: Math.round(voltage),
          }),
        );
      }
      logger.info(
        `IAMMETER ${record.serial}: phase ${phase.toUpperCase()} ${now ? 'back' : 'lost'} (${Math.round(voltage)} V)`,
      );
    });
  }

  // --- Publication -------------------------------------------------------------

  deviceExternalId(record) {
    return deviceIds(this.gladys, record.serial).device;
  }

  isCreated(record) {
    const id = this.deviceExternalId(record);
    return (this.gladys.devices ?? []).some((device) => device.external_id === id);
  }

  /** The record of a Gladys device external id. */
  resolveDevice(externalId) {
    if (typeof externalId !== 'string') {
      return null;
    }
    for (const record of this.records.values()) {
      if (this.deviceExternalId(record) === externalId) {
        return record;
      }
    }
    return null;
  }

  async publishDevices() {
    const devices = [...this.records.values()].map((record) =>
      buildDevice(this.gladys, record, this.config.language),
    );
    if (devices.length > 0) {
      await this.gladys.publishDiscoveredDevices(devices);
    }
    this.devicesDirty = false;
  }

  /**
   * Publish the values of a reading that changed. Only for meters added in
   * Gladys: the core drops the states of the others.
   */
  async publishStates(record, { force = false } = {}) {
    if (!record.reading || !this.isCreated(record)) {
      return 0;
    }
    const now = this.now();
    const slowDue = force || now - record.slowAt >= this.timings.slowPublishMs;
    const values = readingValues(record.reading);
    const ids = deviceIds(this.gladys, record.serial);
    const slow = [];
    const fast = [];
    for (const [key, value] of Object.entries(values)) {
      const last = record.sent[key];
      const fresh = last && now - last.at < this.timings.heartbeatMs;
      if (value === null || (!force && fresh && last.value === value)) {
        continue;
      }
      if (featureSpec(key, record.phases).slow) {
        if (slowDue) {
          slow.push(key);
        }
      } else {
        fast.push(key);
      }
    }
    // Slow values first: they are rare, and a power comes back at the next reading.
    const candidates = [...slow, ...fast];
    const keys = force ? candidates : candidates.slice(0, this.budgetLeft(now));
    if (keys.length < candidates.length) {
      logger.debug(`State budget reached: ${candidates.length - keys.length} value(s) wait`);
    }
    if (slowDue && slow.every((key) => keys.includes(key))) {
      record.slowAt = now;
    }
    if (keys.length === 0) {
      return 0;
    }
    // The hub keeps its own record of what was sent (its clock is injectable),
    // and sends what it decided to: unchanged values only for the heartbeat.
    await this.gladys.publishStates(
      keys.map((key) => ({ device_feature_external_id: ids.feature(key), state: values[key] })),
    );
    for (const key of keys) {
      record.sent[key] = { value: values[key], at: now };
    }
    this.spent.push({ at: now, count: keys.length });
    return keys.length;
  }

  budgetLeft(now) {
    this.spent = this.spent.filter((entry) => now - entry.at < 60_000);
    const used = this.spent.reduce((total, entry) => total + entry.count, 0);
    return Math.max(this.timings.stateBudget - used, 0);
  }

  /** The user added a meter: send everything again, nudge the widget. */
  async onDeviceCreated(device) {
    const record = this.resolveDevice(device?.external_id);
    if (!record) {
      return;
    }
    await this.publishStates(record, { force: true });
    await this.publishTransports([record]);
    this.requestWidgetRefresh(true);
  }

  async publishTransports(records = [...this.records.values()]) {
    const entries = records
      .filter((record) => record.reachable !== null && this.isCreated(record))
      .map((record) => ({
        external_id: this.deviceExternalId(record),
        transport: record.reachable ? 'local' : 'unreachable',
      }));
    if (entries.length > 0) {
      await this.gladys.publishTransports(entries);
    }
  }

  async publishConnectionStatus() {
    const problems = [...this.hosts.values()].map((entry) => entry.problem);
    let key;
    if (this.config.hosts.length === 0) {
      key = 'noHost';
    } else if (problems.some((problem) => problem === null)) {
      key = 'ok';
    } else if (problems.includes('auth')) {
      key = 'badCredentials';
    } else {
      key = 'noAnswer';
    }
    if (key === this.statusKey) {
      return;
    }
    if (key === 'ok') {
      await this.gladys.setConnectionStatus(true);
    } else {
      await this.gladys.setConnectionStatus(false, CONNECTION_TEXT[key]);
    }
    // Only once Gladys took it: a failed call is sent again at the next cycle.
    this.statusKey = key;
  }

  /** Nudge the widget; `now` skips the pacing (reachability or structure changed). */
  requestWidgetRefresh(now = false) {
    const at = this.now();
    if (!now && at - this.lastWidgetNudge < this.timings.widgetNudgeMs) {
      return;
    }
    this.lastWidgetNudge = at;
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  // --- Actions -----------------------------------------------------------------

  /** Read every address now: the report of the "Test the meters" action. */
  async testAll() {
    await this.polling;
    const results = await Promise.all(
      this.config.hosts.map(async (host) => {
        const result = await this.readHost(host, { count: false });
        if (!result.ok) {
          return { host, ok: false, code: result.code };
        }
        const { record } = result;
        return {
          host,
          ok: true,
          name: deviceName(record),
          power: record.reading.total.power,
        };
      }),
    );
    if (this.devicesDirty) {
      await this.publishDevices();
    }
    await this.publishConnectionStatus();
    return { results, invalidHosts: this.config.invalidHosts };
  }

  /** Read one meter now (scene action); null when it does not answer. */
  async readNow(externalId) {
    const record = this.resolveDevice(externalId);
    if (!record) {
      return { record: null };
    }
    const result = await this.readHost(record.host, { count: false });
    return { record, ok: result.ok && result.record === record };
  }

  /** Gladys polls anyway (fallback): read unless the timer just did. */
  async poll(externalId) {
    const record = this.resolveDevice(externalId);
    if (record && this.now() - record.readAt >= (this.config.pollSeconds * 1000) / 2) {
      await this.readHost(record.host, { count: false });
    }
  }
}
