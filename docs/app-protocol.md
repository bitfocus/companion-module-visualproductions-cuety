# The Cuety app's protocol

The Cuety app controls an LPU over UDP port 16945. Visual Productions doesn't document this protocol. What follows was worked out by recording the traffic of the app for macOS and by sending messages from scripts, with an LPU-1 (firmware 1.31) and an LPU-2 (firmware 1.33). Other firmware may behave differently.

An LPU-2 also has a documented text protocol, in appendix A of the Cuety manual. Use that one where it can do the job. An LPU-1 only has this one.

The module's version of this is in [`src/app-protocol.js`](../src/app-protocol.js).

> [!WARNING]
> A message without a value isn't always a question. Some of them change or delete parts of the show straight away, and there is no undo. Don't try unknown numbers on an LPU without a backup of its show. See [Messages that change the show](#messages-that-change-the-show).

All numbers here are hexadecimal when written as `29`, and all numbers in messages are little-endian. Playbacks and cues count from 0 in messages, and from 1 in the app.

## Finding an LPU

Send the text `visual_identify`. The LPU answers with XML that ends in a zero byte:

```xml
<?xml version="1.0" ?> <visual_identify label="LPU-1"> <version>1.31</version> <os>Embedded</os> <ip>192.0.2.1</ip> <port>16945</port> </visual_identify>
```

`label` is the model. There is no login.

## Messages

Every message has a header of 20 bytes, and then the value, if there is one.

| Bytes | Meaning                                                                                 |
| ----- | --------------------------------------------------------------------------------------- |
| 0     | Object: `28` the whole LPU, `29` a playback, `2b` a cue                                 |
| 1     | Type of the value, see below                                                            |
| 2-3   | Field: what it is about                                                                 |
| 4-5   | Playback, from 0                                                                        |
| 6-7   | Cue, from 0. Only for object `2b`                                                       |
| 8-9   | Block, 0 to 3. Only for the contents of a cue                                           |
| 10-11 | `ffff` in requests and their answers, 0 in unasked messages                             |
| 12-13 | Length of the value                                                                     |
| 14-15 | Counter, chosen by the sender. The answer has the same one. It is 0 in unasked messages |
| 16-19 | 0                                                                                       |

| Type | Value                                              |
| ---- | -------------------------------------------------- |
| `00` | Text that ends in a zero byte                      |
| `01` | Number, 4 bytes                                    |
| `02` | On or off: 1 or 0, 4 bytes                         |
| `03` | Floating point number, 4 bytes                     |
| `0a` | Contents of a cue, 800 bytes                       |
| `1d` | No value: a question, or a command that needs none |

There are three kinds of messages:

- **Question**: has type `1d`. The answer has the same object, field, position and counter, with the type and value filled in.
- **Command**: has a value, or type `1d` if it needs none. The LPU answers with an exact copy.
- **Unasked message**: the LPU reports a change. `80` is added to the type, so a number has type `81`.

The LPU doesn't answer fields it doesn't know.

### Examples

Spaces are only for reading. The counter is `0100` in all of them.

```text
Press the button of playback 7:    29 02 2200 0600 0000 0000 ffff 0400 0100 00000000 01000000
Set playback 7 to 100%:            29 03 1800 0600 0000 0000 ffff 0400 0100 00000000 0000803f
Release playback 7:                29 1d 4200 0600 0000 0000 ffff 0000 0100 00000000
Ask for the state of playback 7:   29 1d 3000 0600 0000 0000 ffff 0000 0100 00000000
Its answer:                        29 01 3000 0600 0000 0000 ffff 0400 0100 00000000 02030100
Unasked, playback 7 is stopping:   29 81 2400 0600 0000 0000 0000 0400 0000 00000000 04000000
```

## Behaviour to know about

- **Counter**: the LPU ignores a message with the same counter as the last one. Use another one for every message, also when sending something again.
- **Lost messages**: an LPU loses some when more than about five arrive together. The module leaves 15 ms between messages, and repeats a question that gets no answer. It doesn't repeat commands.
- **Who gets unasked messages**: there is nothing to sign up for. The LPU remembers the address and port of whoever sends it a message with this header, and reports changes to them. It only remembers a few, and a new one takes the place of the one it heard from longest ago. An LPU-2 had up to four at a time in the recordings. An LPU-1 had two, but others on the network may have taken places that the recordings don't show. After a few minutes of silence it seems to forget a client too. So always send from the same port, and send something regularly. The documented protocol of the LPU-2 is different: there, the first four stay until it is power cycled.
- **When someone new appears**: everyone the LPU remembers gets 64 messages `29 81 0000`, one for each playback, with value 0. Ignore them.
- **Levels**: while a level moves, unasked messages about it come about every 80 to 100 ms, and the last one can be missing. The answer to the command has the final value.

## The whole LPU: object `28`

| Field | Type        | Meaning                                                                     | Seen on |
| ----- | ----------- | --------------------------------------------------------------------------- | ------- |
| `42`  | `1d`        | Command: release all playbacks                                              | LPU-1   |
| `4e`  | `1d`        | Command: **toggle** blackout, although it looks like a question             | LPU-1   |
| `4f`  | `1d` → `02` | Ask whether blackout is on. The LPU-1 also reports it unasked, as type `82` | Both    |

There is no known command to turn blackout on or off. Ask for the state first, and only toggle when it has to change.

## Playbacks: object `29`

### Questions

| Field | Answer       | Meaning                                      | Seen on |
| ----- | ------------ | -------------------------------------------- | ------- |
| `05`  | `00` text    | Name                                         | Both    |
| `15`  | `03` float   | Speed, -1 to 1                               | Both    |
| `17`  | `03` float   | Intensity, 0 to 1                            | Both    |
| `2d`  | `01` number  | Repeat, see below                            | LPU-1   |
| `30`  | `01` 4 bytes | State and settings in one message, see below | Both    |
| `39`  | `02` on/off  | Exclusive                                    | Both    |
| `3d`  | `01` number  | Number of cues                               | LPU-2   |

The 4 bytes of field `30` are:

| Byte | Bits | Meaning                                      |
| ---- | ---- | -------------------------------------------- |
| 0    | 0    | Background                                   |
| 0    | 1    | Exclusive                                    |
| 0    | 4-7  | Go mode                                      |
| 1    | 0-3  | State                                        |
| 1    | 4-7  | Repeat                                       |
| 2    | all  | Number of cues                               |
| 3    | all  | Current cue, from 0. `ff` when there is none |

A playback that isn't active can also say cue 0, so only use the cue while it is active.

| Number | State                   | Go mode | Repeat |
| ------ | ----------------------- | ------- | ------ |
| 0      | Empty: it has no cues   | Go      | Loop   |
| 1      | Stopped                 | Toggle  | Bounce |
| 2      | Starting, or fading in  | Flash   | Random |
| 3      | Running                 | Solo    | Off    |
| 4      | Stopping, or fading out |         |        |

### Commands

| Field | Type        | Meaning                                         | Reported unasked as | Seen on |
| ----- | ----------- | ----------------------------------------------- | ------------------- | ------- |
| `06`  | `00` text   | Name                                            |                     | LPU-2   |
| `16`  | `03` float  | Speed, -1 to 1                                  | `15`                | LPU-1   |
| `18`  | `03` float  | Intensity, 0 to 1                               | `17`                | LPU-1   |
| `1e`  | `02` on/off | Background                                      | `1d`                | Both    |
| `21`  | `01` number | Go mode                                         | Not reported        | Both    |
| `22`  | `02` on/off | Button: 1 when it goes down, 0 when it comes up | `50`, `2f`, `24`    | Both    |
| `23`  | `02` on/off | Flash: 1 starts it, 0 stops it                  | `2f`, `24`          | LPU-1   |
| `2e`  | `01` number | Repeat                                          | Not reported        | Both    |
| `3a`  | `02` on/off | Exclusive                                       | Not reported        | Both    |
| `42`  | `1d`        | Release                                         | `24`, `2f`          | LPU-1   |

No command was found to go back or to jump to a cue.

### Unasked messages

| Field | Type        | Meaning                                      |
| ----- | ----------- | -------------------------------------------- |
| `15`  | `83` float  | Speed                                        |
| `17`  | `83` float  | Intensity                                    |
| `1d`  | `82` on/off | Background                                   |
| `24`  | `81` number | State                                        |
| `2f`  | `81` number | Current cue, from 0. `ff` when there is none |
| `50`  | `82` on/off | Whether the button is down                   |

### How a playback reacts

These use a playback with one cue, Go Mode Go, and fades of 2 seconds.

- **Short press**: nothing happens until the button comes up. Then it reports cue 0 and starting, and running once it has faded in. When it is running already, a press goes to the next cue.
- **Long press**: the LPU does the timing itself. It starts to release an active playback when the button has been down for 1 second, without waiting for it to come up.
- **Release**: it reports stopping, and after the fade cue `ff` and stopped.
- **Flash**: it starts from the first cue and stops again, with the fades of the playback. The button isn't reported.

A press that is meant to be short has to come up within that second, also when many other messages are waiting.

## Cues: object `2b`

The module doesn't use these. The app uses them in its editor, and for SAVE and OPEN. The command is always the field after the question.

| Question | Command | Type        | Meaning                                                     |
| -------- | ------- | ----------- | ----------------------------------------------------------- |
| `05`     | `06`    | `00` text   | Name                                                        |
| `27`     | `28`    | `01` number | Condition: 0 halt, 1 follow                                 |
| `29`     | `2a`    | `01` number | Fade, in milliseconds                                       |
| `2b`     | `2c`    | `01` number | Delay, in milliseconds                                      |
| `46`     | `47`    | `0a`        | Contents, in 4 blocks of 800 bytes. Their layout is unknown |

The questions were seen on both models, and the commands on the LPU-2.

## Messages that change the show

These were tried on spare playbacks of an LPU-2. The LPU does them at once.

| Object, field | Without a value (`1d`) | With a number (`01`)    |
| ------------- | ---------------------- | ----------------------- |
| `29`, `03`    | Adds a cue             |                         |
| `29`, `31`    | Turned Exclusive off   |                         |
| `29`, `38`    | Wipes the playback     |                         |
| `29`, `43`    | Removes all its cues   |                         |
| `29`, `48`    | Removes all its cues   | Sets the number of cues |
| `29`, `4b`    | Adds a cue             |                         |

The cue commands `06`, `28`, `2a`, `2c` and `47` are also answered without a value. What that does wasn't checked, so don't send them that way.

On object `29`, the fields `04`, `19` to `1c`, `1f`, `20`, `3b` and `3c` are answered too, without a visible effect.

## The app itself

- It rounds every speed it hears about to a step of 10%, and sends that back as a command. So while the app is open, a speed of 15% doesn't last. It leaves intensity alone.
- SAVE writes what the app has read so far, without a warning when it isn't finished. Reading a full show takes about 30 seconds after selecting the LPU, so wait a minute first. OPEN writes what was missing to the LPU as empty cues.

## Unknown

The app also uses these, and the LPU answers them. Nothing in the module needs them.

- `3d 1d 4a00`: sent about every 10 seconds. The answer is a copy.
- Objects `0b`, `1f`, `2c` and `2d`: mostly read when the app connects. Object `2c`, fields `3f` and `35`, are set when its editor opens and closes.
- Unasked messages with field `00`, on objects `1f`, `29`, `2b` and `2c`. Apart from the 64 described above, they come when the show is edited.
- Other unasked messages, seen on the LPU-2: object `2c` with fields `32`, `3b` and `45`, and object `2d` with field `32`.
- Value types `05` to `08`, used by objects `2c` and `2d`.
- Short messages that start with `00`, which the app repeats every 5 seconds. A question is 9 bytes: `00`, a number in bytes 1-2, and zeros. The answer puts the length in byte 8, and then the value. Number `09` is the firmware version (`01 1f` is 1.31) and `11` is the name of the LPU.
