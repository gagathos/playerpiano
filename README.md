# PlayerPiano

A dependency-free Web Audio music player for games and apps. Store music as JSON assets, compose by hand or generate with an AI, and play through reusable synth patches.

## Install

From a checkout run `npm install /path/to/playerpiano`. Once published to npm, use `npm install playerpiano`.

```js
import { PlayerPiano } from 'playerpiano';
import song from './arcade.json' with { type: 'json' };

const player = new PlayerPiano(song, { volume: 0.6, loop: true });
button.addEventListener('click', async () => {
  await player.play();
});
player.setVolume(0.4);
await player.setTempo(140);
player.setChannelVolume('bass', 0.5);
player.pause();       // retain position
await player.play();  // resume
player.stop();        // return to start
await player.dispose();
```

Call play from a user gesture to unlock browser audio. For engines that already own an AudioContext, pass `{ context: existingContext }`. Disposal disconnects the player and leaves a supplied context open. `getPosition()` returns beats. Set `player.onEnded` to receive completion for non-looping playback. Tempo changes preserve the current beat and reschedule playback.

## Import Syntherciser

```js
import { importSyntherciser, PlayerPiano } from 'playerpiano';
const song = importSyntherciser(await (await fetch('/song.json')).text());
const player = new PlayerPiano(song);
```

The importer accepts exported full compositions and `synthercizer.chart.v1` charts. It can also be used at build time to save a playerpiano JSON asset. See [FORMAT.md](FORMAT.md) for format details and conversion limitations.

## Development

`npm test` runs the Node test suite. `npm run check` checks JavaScript syntax. No build step or runtime dependencies are required. Import through a bundler or load `src/index.js` as a browser ES module.
