## Visual Productions Cuety

This module controls a Visual Productions Cuety LPU-1 or LPU-2 over the network.

### Setup

Requires Companion 5.1 or later.

- **Address**: the IP address or hostname of the LPU. The module finds out by itself which model it is.
- **LPU-2 port**: 7000, unless your network changes it. Not used for an LPU-1.
- **Poll for active cue and other updates**: checks the LPU's state all the time. Leave this on to be sure that nothing is missed. When it is off, the module reads everything once when it connects, and then only shows the changes the LPU reports by itself. It doesn't report a changed name, number of cues, Go Mode, Repeat or Exclusive setting. With this on, those can take up to 20 seconds to show up.
- **Local port**: the port on the Companion computer that the LPU answers to. Several connections can use the same one. Only change it if the module says that another program uses it.

It takes a few seconds after connecting to read everything.

The LPU-2 only sends its changes to the first four devices that contact it after it is powered on. If changes only show up when polling, power cycle the LPU-2 to clear that list.

An LPU-1 also reports its changes to only a few devices at a time, and the Cuety app is one of them. Leave polling on if anything else controls the same LPU-1.

### Differences between the LPU-1 and LPU-2

The LPU-1 has no official way to be controlled by other systems. The module talks to it in the same way as the Cuety app, on UDP port 16945. This was worked out by watching the app, and tested with firmware 1.31 on an LPU-1 and 1.33 on an LPU-2. Another firmware version may behave differently.

These actions only work with an LPU-2, and are not shown for an LPU-1: go back, jump to cue, and setting the intensity or speed of all playbacks.

One action works differently on an LPU-1. Go forward presses the playback's button, so it only works while the Go Mode of the playback is Go.

The LPU-2 has an official way, which the module uses for most things. For what that can't do, it also uses the app's way: showing playback names, states, cue counts, settings and blackout, and changing the settings. If a firewall blocks port 16945, only those don't work.

### Using the Cuety app at the same time

The Cuety app only knows speeds in steps of 10%. While it is open and connected to an LPU, it changes any other speed to the nearest step, so 15% can turn into 10% or 20%. Use steps of 10% to avoid this. Intensity is not affected.

### Actions

- Set, increase or decrease the intensity or speed of a playback
- Press a playback's button: a short press is Go, and a long press releases the playback
- Start a playback, or release it when it is already active. This can't start a playback with Go Mode Flash or Solo, as those only run while their button is held. If the LPU doesn't report the Go Mode, such a playback only flashes for a moment
- Release a playback, or all of them
- Flash a playback: it runs from On until Off
- Turn blackout on or off, or toggle it
- Change the Go Mode, Repeat, Background or Exclusive setting of a playback, which are behind PROPS in the Cuety app. This changes the setting in the LPU itself, so it stays that way. In an expression, Background and Exclusive can be true, false or `toggle`
- Go forward to the next cue, or start a playback that is stopped
- LPU-2 only: go back, jump to a cue, or set the intensity or speed of all playbacks

### Feedbacks

- Blackout is on
- Any playback is active
- Playback is active
- Playback state: empty, stopped, starting, running or stopping
- Playback is at a cue
- Playback button is pressed
- Playback setting: Go Mode, Repeat, Background or Exclusive
- Playback value: gives the name, level, cue or state of a playback, to use in a local variable

### Variables

- `lpu_model`: LPU-1 or LPU-2
- `blackout_mode`: whether blackout is on
- `active_count`: how many playbacks are active
- `active_playbacks` and `active_names`: which ones they are, such as `7, 23`

For each playback (1 to 64):

- `playback_name_1`: the name given to it in the Cuety app
- `playback_state_1`: `empty`, `stopped`, `starting`, `running` or `stopping`
- `playback_active_1`: whether it is active, including while it starts or stops
- `playback_cue_1`: the current cue, or `-` when there is none
- `playback_cues_1`: how many cues it has
- `playback_intensity_1`: intensity, 0 to 100
- `playback_speed_1`: speed, -100 to 100
- `playback_button_1`: whether its button is pressed. Empty until it is first pressed
- `playback_go_mode_1`: `go`, `toggle`, `flash` or `solo`
- `playback_repeat_1`: `loop`, `bounce`, `random` or `off`
- `playback_background_1` and `playback_exclusive_1`: whether these settings are on

### Presets

There are ready-made buttons for each playback, which show its name and light up while it is active. There are also knobs for intensity and speed, and buttons for flash, cues, playback settings, blackout, setting all playbacks and releasing everything. Buttons for actions that an LPU-1 can't do are not shown for it.
