# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-01

### Added

- IAMMETER Wi-Fi energy meters read over their local API (HTTP, basic
  authentication): single-phase WEM3080 and WEM3162, three-phase WEM3080T,
  WEM3046T and WEM3050T, told apart automatically; `/api/monitor`, or
  `/monitorjson` on older firmware.
- One Gladys device per meter, keyed on its serial number: signed power,
  import index (energy tab of Gladys), export index, voltage and current, and
  power, voltage and current per phase on three-phase meters.
- Refresh every 5 s to 1 min; indexes, voltages and currents sent at most once
  a minute, every value again after 30 min; "unreachable" badge after three
  silent readings.
- "Test the meters" action, with a report per address.
- Scene triggers: meter stops answering, meter answers again, a phase is lost,
  a phase is back. Scene action "Read an IAMMETER meter" (power, indexes,
  voltage, frequency, power factor).
- "IAMMETER live" dashboard widget: power gauge, indexes, voltage, current and
  power factor per phase, grid frequency.
- English, French, German and Spanish texts and documentation.

[Unreleased]: https://github.com/guim31/gladys-iammeter/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-iammeter/releases/tag/v1.0.0
