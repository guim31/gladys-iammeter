# IAMMETER for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that reads [IAMMETER](https://www.iammeter.com) Wi-Fi energy meters over their
local API: the single-phase WEM3080 (and the older WEM3162) and the
three-phase WEM3080T, WEM3046T and WEM3050T. No account, no cloud.

> **Developed without the hardware: feedback welcome.** It was built and
> tested against the official IAMMETER simulator, the documented answers of
> the meters and a simulated meter, not against a real one. Please report what
> you see on the [Gladys forum](https://community.gladysassistant.com) or in
> the [issues](https://github.com/guim31/gladys-iammeter/issues).

User documentation: [English](docs/en.md) · [Français](docs/fr.md) ·
[Deutsch](docs/de.md) · [Español](docs/es.md).

## Features

- One Gladys device per meter, keyed on its serial number; single-phase and
  three-phase meters told apart automatically.
- Signed power (import positive, export negative), import index (used by the
  energy tab of Gladys for consumption and cost), export index (grid export),
  voltage and current; power, voltage and current per phase on three-phase
  meters.
- Refresh every 5 s, 10 s, 30 s or 1 min, by the container itself. Indexes,
  voltages and currents are sent at most once a minute, every value again
  after 30 min without change; a shared budget keeps the integration under
  the 300 states a minute of Gladys.
- "Unreachable" badge after three silent readings.
- Configuration action **Test the meters**, with a report per address.
- Scene triggers: meter stops answering, meter answers again, a phase is
  lost (under 100 V), a phase is back (180 V or more).
- Scene action **Read an IAMMETER meter**: power, indexes, voltage, frequency
  and power factor for the next actions of a scene.
- Dashboard widget **IAMMETER live**: power gauge, indexes, voltage, current
  and power factor per phase, grid frequency.
- English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1.0 or later.
- An IAMMETER meter on the same network as Gladys, with a fixed IP address,
  and the user name and password of its web page (`admin` / `admin` out of the
  box).

## Installation

In Gladys: **Integrations** → **Install from GitHub** →
`https://github.com/guim31/gladys-iammeter`. Enter the IP addresses of the
meters in the Configuration tab, run **Test the meters**, then add the meters
from the Discovery tab.

## How it works

The integration requests `GET /api/monitor` on each meter (`/monitorjson` on
older firmware, which has no `/api/monitor`), with HTTP basic authentication.
Single-phase meters answer `Data` (voltage, current, power, import, export,
then frequency and power factor on recent firmware); three-phase meters answer
`Datas`, one such row per phase, and on some firmware a fourth "net" row whose
totals are used when present (otherwise the phases are added up).

The frequency and the power factor have no unit or type in Gladys: they are
shown by the widget and given by the scene action.

## Limitations

- Local HTTP API only: MQTT, Modbus TCP and the IAMMETER cloud are not used.
  The local API has no HTTPS.
- The export index is a grid export: a meter measuring a solar inverter is not
  counted as production.
- Reactive power and energy are not read.
- No automatic discovery: the meters do not announce themselves on the
  network in a way the Gladys sandbox can relay.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

`tools/fake-iammeter.mjs` is a simulated meter (the fixtures of
`test/fixtures/iammeter`, basic authentication, both API paths), used by the
tests and to try the integration in Docker without the hardware (see
[CLAUDE.md](CLAUDE.md)).

## Credits

- The [IAMMETER documentation](https://www.iammeter.com/docs) and the
  [official simulator](https://simulator.iammeter.com): the answer layout and
  the WEM3080 and WEM3050T fixtures.
- The [iammeter Python library](https://pypi.org/project/iammeter/) (MIT,
  © yangbo1979) and the
  [Home Assistant IAMMETER integration](https://github.com/home-assistant/core/tree/dev/homeassistant/components/iammeter)
  (Apache License 2.0): the WEM3162 and "net" row layouts, the credentials.
- Cover: the IAMMETER logo, as published in the
  [Home Assistant brands](https://github.com/home-assistant/brands/tree/master/core_integrations/iammeter)
  repository.
- Built from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js).

## Disclaimer

This project is not affiliated with, endorsed by or connected to IAMMETER.
IAMMETER is a trademark of its owner.

## License

[Apache License 2.0](LICENSE).
