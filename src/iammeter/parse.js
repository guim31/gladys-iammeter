// -----------------------------------------------------------------------------
// The answer of an IAMMETER meter, normalized.
//
// GET /api/monitor (current firmware) or /monitorjson (older firmware and the
// Home Assistant library) answers the same JSON:
//   - single-phase meters (WEM3080, WEM3162): `Data` (`data` on the WEM3162),
//     [voltage V, current A, power W (signed), import kWh, export kWh,
//      frequency Hz, power factor]; the first five on older firmware;
//   - three-phase meters (WEM3080T, WEM3046T, WEM3050T): `Datas`, one such row
//     per phase A, B, C, and on some firmware a fourth "net" row (the totals
//     of the net metering mode: voltage, -, power, import, export, frequency,
//     power factor; read by the iammeter library of Home Assistant).
// Besides: `SN` (serial), `mac`, `version` (firmware), and with /api/monitor
// `model` and `sig` (Wi-Fi signal, %).
// Sources: iammeter.com "energy meter json value", the official simulator
// (simulator.iammeter.com), the iammeter Python library (MIT).
// -----------------------------------------------------------------------------

export class FormatError extends Error {}

const num = (value) => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
};

/** One row of `Data`/`Datas`. */
export function parseRow(row) {
  if (!Array.isArray(row)) {
    throw new FormatError('measurement row is not a list');
  }
  return {
    voltage: num(row[0]),
    current: num(row[1]),
    power: num(row[2]),
    importKwh: num(row[3]),
    exportKwh: num(row[4]),
    frequency: num(row[5]),
    powerFactor: num(row[6]),
  };
}

const sum = (rows, key) =>
  rows.every((row) => row[key] === null) ? null : rows.reduce((t, row) => t + (row[key] ?? 0), 0);

const cleanText = (value, max) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

/**
 * @param {unknown} json the parsed answer
 * @returns {{ serial: string, mac: string|null, model: string|null, firmware: string|null,
 *   wifi: number|null, phases: 1|3, lines: object[], total: object }}
 */
export function parseMonitor(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new FormatError('not a JSON object');
  }
  const mac =
    cleanText(json.mac, 32)
      ?.toLowerCase()
      .replace(/[^0-9a-f]/g, '') || null;
  const serial = cleanText(json.SN ?? json.sn, 32) ?? mac;
  if (!serial || !/^[\w.-]+$/.test(serial)) {
    throw new FormatError('no serial number nor MAC address');
  }
  const base = {
    serial,
    mac,
    model: cleanText(json.model, 24),
    firmware: cleanText(json.version, 32),
    wifi: num(json.sig),
  };

  const single = json.Data ?? json.data;
  if (single !== undefined) {
    const line = parseRow(single);
    if (line.power === null) {
      throw new FormatError('no power in Data');
    }
    return { ...base, phases: 1, lines: [line], total: { ...line } };
  }

  if (Array.isArray(json.Datas)) {
    if (json.Datas.length < 3) {
      throw new FormatError('Datas has fewer than three phases');
    }
    const lines = json.Datas.slice(0, 3).map(parseRow);
    if (lines.some((line) => line.power === null)) {
      throw new FormatError('no power in a phase of Datas');
    }
    const net = json.Datas.length >= 4 ? parseRow(json.Datas[3]) : null;
    const frequency = lines.find((line) => line.frequency > 0)?.frequency ?? null;
    const total = {
      power: net?.power ?? sum(lines, 'power'),
      importKwh: net?.importKwh ?? sum(lines, 'importKwh'),
      exportKwh: net?.exportKwh ?? sum(lines, 'exportKwh'),
      frequency: net?.frequency || frequency,
      powerFactor: net?.powerFactor ?? null,
      voltage: null,
      current: null,
    };
    return { ...base, phases: 3, lines, total };
  }
  throw new FormatError('neither Data nor Datas');
}

/** The model given by the meter; null when its firmware does not say. */
export function modelOf(reading) {
  return reading.model ?? null;
}
