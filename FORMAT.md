# playerpiano.v1

A UTF-8 JSON object with `format`, `bpm` (20–400), `lengthBeats` and `channels`. A beat is a quarter note. Optional `title` is informational. Events use absolute beat offsets, so the format supports fractional timing and chords without a fixed grid.

Each channel has a unique string `id`, a `patch` and an `events` array. Optional `volume` ranges from 0–2 and `pan` from -1–1. Each event has `beat`, `duration` in beats, `notes` (MIDI integers 0–127 or names such as C4 and Bb3), and optional `velocity` from 0–1. Events must start before the end of the song. Durations can extend beyond the boundary.

Patch fields are optional. `kind` is synth (default), kick or snare. `oscillator` is sine, square, sawtooth or triangle. `gain` is 0–2. `envelope` contains attack, decay and release in seconds and sustain as a 0–1 level. `filter` contains type (lowpass, highpass, bandpass or notch), frequency in Hz and Q. `filterEnvelope` contains the same envelope fields plus amount in Hz. `oscillator2` contains enabled, oscillator, detune in cents and level. `drive` is 0–1. Kick patches can specify pitchStart and pitchEnd in Hz.

The canonical schema is implemented by `validateSong` and documented in the TypeScript declarations. Unknown fields are retained by validation and ignored by playback. Patch rendering may evolve between major versions. See examples/arcade.json for a complete asset.

## Syntherciser conversion

`importSyntherciser` accepts chart JSON, full composition JSON or their legacy envelope-prefixed text. It expands section repeats and step patterns into absolute events. Track volume, pan, mute and solo from full compositions are applied. Conversion uses the playback engine's subtractive, kick and noise voices. Syntherciser's specialized pluck, epiano and upright models, master effects, sends, humanization and choreography are currently not reproduced. Playback is an approximation of the editor's sound.
