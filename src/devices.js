// -----------------------------------------------------------------------------
// From an IAMMETER meter to a Gladys device: features, names in four
// languages, values of a reading.
//
// One Gladys device per meter, keyed on its serial number (`SN`). The features
// follow the energy categories of Gladys:
//   - the import index is the meter index the core turns into consumption and
//     cost (`energy-sensor/index`, like a HomeWizard P1 Meter);
//   - the export index is what the house sends to the grid
//     (`grid-sensor/output-index`): shown, never counted as consumption;
//   - the total power is the signed `energy-sensor/power` (positive: drawn from
//     the grid, negative: sent to it), where the core reads the power peaks;
//   - three-phase meters add power, voltage and current per phase (A, B, C,
//     the names of the IAMMETER app).
// Frequency and power factor have no unit or type in Gladys: they are in the
// widget and in the outputs of the "Read a meter" scene action.
//
// Feature keys are part of the external ids: permanent.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORIES,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'meter';
export const PHASES = ['a', 'b', 'c'];

export const NAMES = {
  en: {
    power: 'Power',
    'energy-import': 'Import index',
    'energy-export': 'Export index',
    voltage: 'Voltage',
    current: 'Current',
    'power-x': 'Power phase {p}',
    'voltage-x': 'Voltage phase {p}',
    'current-x': 'Current phase {p}',
  },
  fr: {
    power: 'Puissance',
    'energy-import': 'Index import',
    'energy-export': 'Index export',
    voltage: 'Tension',
    current: 'Courant',
    'power-x': 'Puissance phase {p}',
    'voltage-x': 'Tension phase {p}',
    'current-x': 'Courant phase {p}',
  },
  de: {
    power: 'Leistung',
    'energy-import': 'Zählerstand Bezug',
    'energy-export': 'Zählerstand Einspeisung',
    voltage: 'Spannung',
    current: 'Strom',
    'power-x': 'Leistung Phase {p}',
    'voltage-x': 'Spannung Phase {p}',
    'current-x': 'Strom Phase {p}',
  },
  es: {
    power: 'Potencia',
    'energy-import': 'Índice de importación',
    'energy-export': 'Índice de exportación',
    voltage: 'Tensión',
    current: 'Corriente',
    'power-x': 'Potencia fase {p}',
    'voltage-x': 'Tensión fase {p}',
    'current-x': 'Corriente fase {p}',
  },
};

const INDEX_MAX = 1_000_000_000;

// `slow`: published at most once a minute (indexes, voltages, currents move at
// every reading and nothing needs them faster); powers follow the reading pace.
const POWER = (limit) => ({
  category: CATEGORIES.ENERGY_SENSOR,
  type: TYPES.ENERGY_SENSOR.POWER,
  unit: UNITS.WATT,
  // Signed (export is negative): symmetric bounds for the gauge.
  min: -limit,
  max: limit,
});
const VOLTS = {
  category: CATEGORIES.ENERGY_SENSOR,
  type: TYPES.ENERGY_SENSOR.VOLTAGE,
  unit: UNITS.VOLT,
  min: 0,
  max: 500,
  slow: true,
};
const AMPS = {
  category: CATEGORIES.ENERGY_SENSOR,
  type: TYPES.ENERGY_SENSOR.CURRENT,
  unit: UNITS.AMPERE,
  min: 0,
  max: 200,
  slow: true,
};
const SPECS = {
  power1: POWER(15000),
  power3: POWER(50000),
  'energy-import': {
    category: CATEGORIES.ENERGY_SENSOR,
    type: TYPES.ENERGY_SENSOR.INDEX,
    unit: UNITS.KILOWATT_HOUR,
    min: 0,
    max: INDEX_MAX,
    slow: true,
  },
  'energy-export': {
    category: CATEGORIES.GRID_SENSOR,
    type: TYPES.GRID_SENSOR.OUTPUT_INDEX,
    unit: UNITS.KILOWATT_HOUR,
    min: 0,
    max: INDEX_MAX,
    slow: true,
  },
  voltage: VOLTS,
  current: AMPS,
  'power-x': POWER(20000),
  'voltage-x': VOLTS,
  'current-x': AMPS,
};

/** The feature keys of a meter, in display order. */
export function featureKeys(phases) {
  if (phases === 3) {
    return [
      'power',
      'energy-import',
      'energy-export',
      ...['power', 'voltage', 'current'].flatMap((name) => PHASES.map((p) => `${name}-${p}`)),
    ];
  }
  return ['power', 'energy-import', 'energy-export', 'voltage', 'current'];
}

const baseOf = (key) => key.replace(/-[abc]$/, '-x');

/** Spec of a feature key (`slow` tells the publication pace). */
export function featureSpec(key, phases) {
  const base = baseOf(key);
  return base === 'power' ? SPECS[phases === 3 ? 'power3' : 'power1'] : SPECS[base];
}

/** Name of a feature key in a language (`voltage-b` -> "Tension phase B"). */
export function featureName(key, language) {
  const names = NAMES[language] ?? NAMES.en;
  const match = key.match(/-([abc])$/);
  return match ? names[baseOf(key)].replace('{p}', match[1].toUpperCase()) : names[key];
}

export const deviceIds = (gladys, serial) => gladys.externalIds(DEVICE_TYPE, serial);

export function deviceName(record) {
  return record.model ? `IAMMETER ${record.model} ${record.serial}` : `IAMMETER ${record.serial}`;
}

const round = (value, decimals) =>
  value === null || value === undefined ? null : Number(value.toFixed(decimals));

/** The values of a reading, by feature key (null: not given by the meter). */
export function readingValues(reading) {
  const values = {
    power: round(reading.total.power, 1),
    'energy-import': round(reading.total.importKwh, 3),
    'energy-export': round(reading.total.exportKwh, 3),
  };
  if (reading.phases === 3) {
    reading.lines.forEach((line, index) => {
      const p = PHASES[index];
      values[`power-${p}`] = round(line.power, 1);
      values[`voltage-${p}`] = round(line.voltage, 1);
      // The meter gives a current without sign: kept positive anyway.
      values[`current-${p}`] = line.current === null ? null : round(Math.abs(line.current), 3);
    });
  } else {
    values.voltage = round(reading.total.voltage, 1);
    values.current =
      reading.total.current === null ? null : round(Math.abs(reading.total.current), 3);
  }
  return values;
}

/**
 * The Gladys device of a meter.
 * @param {object} gladys GladysIntegration (for externalIds)
 * @param {{ serial: string, model: string, phases: 1|3, host: string, firmware?: string }} record
 * @param {string} language
 */
export function buildDevice(gladys, record, language) {
  const ids = deviceIds(gladys, record.serial);
  const params = [
    { name: 'HOST', value: record.host },
    { name: 'SERIAL_NUMBER', value: record.serial },
    { name: 'PHASES', value: String(record.phases) },
  ];
  if (record.firmware) {
    params.push({ name: 'FIRMWARE', value: record.firmware });
  }
  return {
    name: deviceName(record),
    external_id: ids.device,
    model: record.model ?? 'IAMMETER',
    // Read by the container at the pace chosen in the configuration.
    should_poll: false,
    params,
    features: featureKeys(record.phases).map((key) => {
      const spec = featureSpec(key, record.phases);
      return {
        name: featureName(key, language),
        external_id: ids.feature(key),
        category: spec.category,
        type: spec.type,
        unit: spec.unit,
        min: spec.min,
        max: spec.max,
        read_only: true,
        has_feedback: false,
      };
    }),
  };
}

/** A record rebuilt from a device already created in Gladys (meter not read yet). */
export function recordFromDevice(gladys, device) {
  const param = (name) => device.params?.find((entry) => entry.name === name)?.value;
  const serial = param('SERIAL_NUMBER');
  const host = param('HOST');
  if (!serial || !host || device.external_id !== deviceIds(gladys, serial).device) {
    return null;
  }
  return {
    serial,
    host,
    phases: param('PHASES') === '3' ? 3 : 1,
    model: device.model && device.model !== 'IAMMETER' ? device.model : null,
  };
}
