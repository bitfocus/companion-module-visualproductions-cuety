## Visual Productions Cuety

This module controls a Visual Productions Cuety LPU-2 over the network.

It does not work with the LPU-1, which does not have the network API this module uses.

### Setup

Requires Companion 5.1 or later.

- **LPU-2 IP address**: the address of the LPU-2.
- **LPU-2 port**: 7000, unless your network changes it.
- **Poll for active cue and other updates**: asks the LPU-2 for its state every second. Leave this on to keep the current cue up to date. When it is off, the module only shows the changes the LPU-2 reports by itself.
- **Local port**: the port on the Companion computer that the LPU-2 answers to. Several connections can use the same one. Only change it if the module says that another program uses it.

The LPU-2 only sends its changes to the first four devices that contact it after it is powered on. If changes only show up when polling, power cycle the LPU-2 to clear that list.

### Actions

- Set, increase or decrease the intensity or speed of a playback
- Press a playback's button: a short press is Go, and a long press releases the playback
- Flash a playback
- Go forward or back, or jump to a cue
- Release a playback, or all of them
- Set the intensity or speed of all playbacks
- Turn blackout on or off, or toggle it

### Feedbacks

- Blackout is on
- Playback button is pressed
- Playback is active

### Variables

For each playback (1 to 64):

- `playback_intensity_1`: intensity, 0 to 100
- `playback_speed_1`: speed, -100 to 100
- `playback_button_1`: whether its button is pressed
- `playback_active_1`: whether it is running
- `playback_cue_1`: the current cue, or `-` when there is none

And `blackout_mode`. The LPU-2 can't be asked for this, so it is empty until blackout is first turned on or off.

### Changes in version 2

- Intensity and speed variables are always percentages. In version 1 they switched between percentages and fractions such as 0.5.
- The Increase and Decrease Speed ready-made buttons now work. Existing ones are fixed automatically.
- Flash Playback can be turned on and off. The LPU-2 ignores what version 1 sent, so set existing flash buttons to On when pressed and Off when released.
- The connection status now shows whether the LPU-2 is answering.
