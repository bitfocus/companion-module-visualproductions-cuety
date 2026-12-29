# Changelog

All notable changes to this module are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this module uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.0]

Requires Companion 5.1 or later. Existing buttons keep working, and their feedback colours are kept.

### Added

- Playback numbers and values can come from variables.
- Hostnames can be used as the address.

### Changed

- Moved to the current Companion module API.
- Feedbacks use the normal button style settings.
- The ready-made buttons are grouped by function.

### Fixed

- The ready-made speed buttons did not send an amount. Existing ones are corrected.
- The ready-made buttons only showed values when the connection was named "cuety".
- Turning off the setting that asks for updates every second had no effect until Companion restarted.
- Saving the settings left the old connection open.

## [1.0.3]

- Last release for Companion 2.
