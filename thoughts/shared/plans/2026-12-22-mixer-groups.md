# Mixer group buses, eight inserts, six sends, delay compensation (GF-3)

Owner decision: layout A, every insert and send in the strip.

## The graph before this change (read from the code)

- Channel strip (`engine/tone/ChannelRouting.ts`): voices, voice delay, join (plus the channel's synth lane), insert chain, filters, `Tone.Channel`, then `masterEffectsInput`, or the head of a master effect aimed at the channel. Built when the channel first plays.
- Engines that mix the song themselves enter at `nativeInput` or `synthBus` as one mix. One of their channels gets a path of its own only through an isolation slot (worklet outputs 1..N; 4 by default, 16 on libopenmpt, none on some engines). Slot: worklet output, inserts, aimed master effects, `masterEffectsInput`.
- Send bus: input, effects, volume, mute, `masterEffectsInput`. Send gains were made only when a level was set after the strip existed, so a loaded song had none.
- A loaded song put inserts, sends and send effects in the store but never in the audio.

## What changes

- Group bus (`engine/MixerGroupBuses.ts`): inserts, level and mute, pan, `masterEffectsInput`. It exists while the group exists. A group feeds the master only, so a loop cannot be made.
- A strip's base destination is its group, else the master. An aimed master effect still goes first; for a slot, that effect then feeds the group.
- Slots: a channel with a send above zero has its own slot. Channels of one group with no inserts and no sends share one.
- Send buses E and F are built on first use. Every insert chain (channel, group, send) is held by `ChannelEffectsManager`.
- Mute and solo of a group are folded into its channels (`withGroupMutes`) for every engine mask and gain.
- Delay compensation (`lib/mixer`): off by default. A delay node exists only where the computed value is above zero. An effect without a measured latency is shown as unknown and is not compensated.

## In the song file

`mixer.groups`, `mixer.delayCompensation`, `channels[].outputGroup`, six `sendLevels`, six `sendBuses`.

An old song has none of the new fields: no groups, compensation off, sends E and F at zero. Its graph is the same as before. Inserts and sends it did store are now heard again after loading; before, they were lost.

## Limits

- Channels beyond the engine's slot count, and engines without slots, keep to the whole mix. The panel says so.
- On libopenmpt songs the level and pan of a channel reach its synths only, not its samples (as before). The panel says so.
- The dub bus and instrument previews are not delay compensated.
