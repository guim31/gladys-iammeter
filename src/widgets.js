// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `live_meter`.
//
// One meter at a glance: the signed power as a gauge (drawn to the right,
// sent to the grid to the left), the import and export indexes, and what the
// Gladys device boxes cannot show: voltage, current, power and power factor
// per phase, and the grid frequency.
//
// Budget (8 components, 2 texts): a gauge, two tiles, one status list. The
// tiles are bound to the features once the meter is added in Gladys (live);
// the gauge and the list are refreshed by the hub (every 10 s at most) and by
// the TTL.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { PHASES, deviceIds, deviceName } from './devices.js';
import { WIDGET_KEY } from './hub.js';

const GAUGE_MIN_RANGE_W = 3000;

export const TEXT = {
  noMeter: {
    en: 'No IAMMETER meter yet: enter its address in the configuration, then add it from the Discovery tab.',
    fr: "Aucun compteur IAMMETER pour l'instant : saisissez son adresse dans la configuration, puis ajoutez-le depuis l'onglet Découverte.",
    de: 'Noch kein IAMMETER-Zähler: Gib seine Adresse in der Konfiguration ein und füge ihn dann über den Tab „Entdecken“ hinzu.',
    es: 'Todavía no hay ningún medidor IAMMETER: introduzca su dirección en la configuración y añádalo desde la pestaña Descubrir.',
  },
  waiting: {
    en: 'Waiting for a first reading of the meter.',
    fr: 'En attente d’une première lecture du compteur.',
    de: 'Warte auf eine erste Ablesung des Zählers.',
    es: 'Esperando una primera lectura del medidor.',
  },
  power: { en: 'Power', fr: 'Puissance', de: 'Leistung', es: 'Potencia' },
  imported: { en: 'Import', fr: 'Import', de: 'Bezug', es: 'Importación' },
  exported: { en: 'Export', fr: 'Export', de: 'Einspeisung', es: 'Exportación' },
  phase: { en: 'Phase', fr: 'Phase', de: 'Phase', es: 'Fase' },
  line: { en: 'Line', fr: 'Ligne', de: 'Leitung', es: 'Línea' },
  frequency: { en: 'Frequency', fr: 'Fréquence', de: 'Frequenz', es: 'Frecuencia' },
  reading: { en: 'read', fr: 'lu', de: 'gelesen', es: 'leído' },
  unreachable: {
    en: 'not answering',
    fr: 'ne répond pas',
    de: 'antwortet nicht',
    es: 'no responde',
  },
};

const t = (text, language) => text[language] ?? text.en;

/** The meter of the widget: the one chosen, else the first one. */
function meterOf(hub, settings) {
  if (settings?.meter) {
    return hub.resolveDevice(settings.meter);
  }
  return [...hub.records.values()][0] ?? null;
}

const fixed = (value, decimals, language) =>
  value.toLocaleString(language === 'en' ? 'en-US' : language, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

/** "231 V · 7.9 A · 1,701 W · PF 0.95", what the meter gives of it. */
function lineSummary(line, withPower, language) {
  const parts = [];
  if (line.voltage !== null) {
    parts.push(`${fixed(line.voltage, 0, language)} V`);
  }
  if (line.current !== null) {
    parts.push(`${fixed(Math.abs(line.current), 1, language)} A`);
  }
  if (withPower && line.power !== null) {
    parts.push(`${fixed(line.power, 0, language)} W`);
  }
  if (line.powerFactor !== null) {
    parts.push(`PF ${fixed(line.powerFactor, 2, language)}`);
  }
  return parts.join(' · ').slice(0, 40) || '-';
}

/**
 * The widget content.
 * @param {object} hub
 * @param {object} request `{ settings, language }`
 */
export function liveMeter(hub, { settings, language = 'en' } = {}) {
  const record = meterOf(hub, settings);
  if (!record) {
    return {
      ttl_seconds: 60,
      components: [{ type: 'text', variant: 'body', text: t(TEXT.noMeter, language) }],
    };
  }
  const reading = record.reading;
  const ids = deviceIds(hub.gladys, record.serial);
  const created = hub.isCreated(record);
  const name =
    hub.gladys.devices?.find((device) => device.external_id === ids.device)?.name ??
    deviceName(record);
  const components = [];

  if (reading) {
    const power = Math.round(reading.total.power);
    const range = Math.max(GAUGE_MIN_RANGE_W, Math.ceil(Math.abs(power) / 1000) * 1000);
    components.push({
      type: 'gauge',
      label: t(TEXT.power, language),
      value: power,
      // Signed: symmetric bounds, the needle stands up at 0 W.
      min: -range,
      max: range,
      unit: 'W',
      color: power < 0 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
    });
  } else {
    components.push({ type: 'text', variant: 'caption', text: t(TEXT.waiting, language) });
  }
  components.push(
    indexTile(
      TEXT.imported,
      'download',
      reading?.total.importKwh,
      created && ids.feature('energy-import'),
      language,
    ),
    indexTile(
      TEXT.exported,
      'upload',
      reading?.total.exportKwh,
      created && ids.feature('energy-export'),
      language,
    ),
  );

  const items = [];
  if (reading && settings?.hide_phases !== true) {
    reading.lines.forEach((line, index) => {
      items.push({
        label:
          reading.phases === 3
            ? `${t(TEXT.phase, language)} ${PHASES[index].toUpperCase()}`
            : t(TEXT.line, language),
        value: lineSummary(line, reading.phases === 3, language),
        icon: 'zap',
      });
    });
    if (reading.total.frequency) {
      items.push({
        label: t(TEXT.frequency, language),
        value: `${fixed(reading.total.frequency, 2, language)} Hz`,
        icon: 'activity',
      });
    }
  }
  items.push({
    // The name given in Gladys: the card says which meter it shows.
    label: name.slice(0, 24),
    value: t(record.reachable === false ? TEXT.unreachable : TEXT.reading, language),
    color: record.reachable === false ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
  });
  components.push({ type: 'status', items });
  return { ttl_seconds: 15, components };
}

function indexTile(label, icon, value, featureId, language) {
  // Bound to the feature once the meter exists in Gladys: live.
  if (featureId) {
    return { type: 'value', label: t(label, language), icon, device_feature: featureId };
  }
  return {
    type: 'value',
    label: t(label, language),
    icon,
    value: typeof value === 'number' ? Number(value.toFixed(1)) : '-',
    unit: 'kWh',
  };
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    get: (hub, request) => liveMeter(hub, request),
  },
};
