# Changelog

All notable changes to this module are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this module uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.1.0]

Existing connections and buttons keep working. But if you use the intensity or speed variables in expressions or triggers, change fractions to percentages: `== 1` becomes `== 100`.

### Added

- Support for the LPU-1. The module finds out by itself which model it is.
- Playback names, states, cue counts and settings, as variables and feedbacks. The blackout state is known from the start.
- Actions to start or release a playback, and to change its Go Mode, Repeat, Background and Exclusive settings.
- More ready-made buttons, including knobs for intensity and speed.
- A setting for the local port that the LPU answers to.

### Changed

- Intensity and speed variables are always percentages. They used to switch between percentages and fractions such as 0.5.
- The cue variable of a stopped playback is always `-`. It used to be 256 at times.
- The intensity, speed and cue variables are numbers. They used to be text, so a comparison such as `=== '5'` has to become `== 5`.
- Playback Button: Short Press (Go) takes a tenth of a second instead of half a second. If a playback's button is set to Flash or Solo in the Cuety app, it now only flashes for a moment. Use Press and Hold and Let Go for those.
- Playback Button: Long Press (Release) holds the button for 1.25 seconds instead of 1.
- Set Playback Intensity can be 0. The lowest used to be 1.
- Some actions have clearer names, such as Playback Button: Long Press (Release), which was Control Playback Button (Release).
- The connection status shows whether the LPU is answering.

### Fixed

- Flash Playback did nothing on a real LPU-2, which needs to be told on or off. Set existing flash buttons to On when pressed and Off when released.
- Several commands at once could get lost, as an LPU can't handle many together. They are now sent one after another.
- Every restart or settings change took up one of the four places the LPU-2 has for sending its changes.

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
