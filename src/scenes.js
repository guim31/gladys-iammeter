// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// `read_meter` reads a meter right now and gives its values to the following
// actions of the scene, frequency and power factor included (Gladys has no
// feature for them). The triggers are fired by the hub, never by an action.
// -----------------------------------------------------------------------------

import { ACTION_TEXT, ActionFailure } from './texts.js';

const round = (value, decimals) =>
  value === null || value === undefined ? null : Number(value.toFixed(decimals));

/** Average of the phases that have a value (three-phase power factor). */
function average(values) {
  const present = values.filter((value) => typeof value === 'number');
  return present.length === 0 ? null : present.reduce((t, v) => t + v, 0) / present.length;
}

export function meterOutputs(reading) {
  const { total, lines } = reading;
  const outputs = {
    power: round(total.power, 1),
    import_kwh: round(total.importKwh, 3),
    export_kwh: round(total.exportKwh, 3),
    voltage: round(total.voltage ?? average(lines.map((line) => line.voltage)), 1),
    frequency: round(total.frequency, 2),
    power_factor: round(total.powerFactor ?? average(lines.map((line) => line.powerFactor)), 2),
  };
  // Outputs are scalars: a value the meter does not give is left out.
  return Object.fromEntries(Object.entries(outputs).filter(([, value]) => value !== null));
}

export const SCENE_ACTIONS = {
  async read_meter(hub, { fields }) {
    const { record, ok } = await hub.readNow(fields.device);
    if (!record) {
      throw new ActionFailure(ACTION_TEXT.unknownMeter);
    }
    if (!ok) {
      throw new ActionFailure(ACTION_TEXT.meterUnreachable);
    }
    return meterOutputs(record.reading);
  },
};
