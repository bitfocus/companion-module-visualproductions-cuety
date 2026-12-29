# Visual Productions Cuety

Controls the playbacks of a Visual Productions Cuety LPU over UDP.

## Setup

Enter the address of the device and its UDP port. The port is 7000 by default.

Leave the last setting on to keep the intensities, speeds, active playbacks and cues up to date.
When it is off, they are only read once, when the connection starts.

## Actions

- **One playback**: set or change its intensity and speed, press or release its button, flash, release, go forward, go back, or jump to a cue
- **All playbacks**: set the intensity or speed, or release them
- **Blackout**: on, off or toggle

**Control Playback Button (Go)** holds the button for half a second, and **Control Playback Button (Release)** for one second.

The intensity and speed of one playback are percentages. For all playbacks, the intensity goes from 0 to 1 and the speed from -1 to 1.

## Feedbacks

- Blackout is On
- Playback Button is pressed
- Playback is Active

## Variables

`N` is the number of the playback, from 1 to 64.

| Variable               | Contents                       |
| ---------------------- | ------------------------------ |
| `playback_intensity_N` | Intensity                      |
| `playback_speed_N`     | Speed                          |
| `playback_button_N`    | `true` while the button is on  |
| `playback_active_N`    | `true` while the playback runs |
| `playback_cue_N`       | Current cue                    |
| `blackout_mode`        | `true` during a blackout       |

A variable stays empty until the device has sent its value.

## Limits

UDP doesn't confirm delivery, so the connection shows OK even when the device is off.
