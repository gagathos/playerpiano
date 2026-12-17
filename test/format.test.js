import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateSong, noteToMidi, midiToFrequency, importSyntherciser, PlayerPiano } from '../src/index.js';
const song = JSON.parse(await readFile(new URL('../examples/arcade.json', import.meta.url)));
test('notes and example', () => {
  assert.equal(noteToMidi('C4'), 60);
  assert.equal(noteToMidi('Bb3'), 58);
  assert.equal(midiToFrequency(69), 440);
  assert.equal(validateSong(song), song);
  assert.throws(() => noteToMidi('H4'));
});
test('reject duplicate channels and invalid events', () => {
  assert.throws(() => validateSong({ ...song, channels: [song.channels[0], song.channels[0]] }));
  const bad = structuredClone(song); bad.channels[0].events[0].beat = 4;
  assert.throws(() => validateSong(bad));
});
test('convert chart arrangement, chords, gates and rests', () => {
  const result = importSyntherciser({format:'synthercizer.chart.v1',title:'Test',bpm:120,
    loops:[{id:'A',bars:1,meter:'4/4',tracks:{kick:'X---x',lead:'C4|E4@0.7~2--.G4'}}],song:'A*2'});
  assert.equal(result.lengthBeats, 8);
  const lead = result.channels.find(c => c.id === 'lead').events;
  assert.deepEqual(lead[0], {beat:0,duration:0.5,velocity:0.7,notes:[60,64]});
  assert.equal(lead[1].beat, 1);
  assert.equal(lead[2].beat, 4);
});
test('convert full composition and legacy envelope', () => {
  const c = {version:1,title:'Full',bpm:100,bars:1,beatsPerBar:4,beatDivision:4,
    instruments:[{id:'i',type:'bass',oscillator:'sine'}],
    tracks:[{id:'bass',instrumentId:'i',kind:'synth',steps:[{on:true,notes:['C2'],lengthSteps:2,velocity:0.5}]}]};
  const result = importSyntherciser('SYNTHERCIZER_COMPOSITION_V1\n' + JSON.stringify(c));
  assert.equal(result.channels[0].patch.oscillator,'sine');
  assert.equal(result.channels[0].events[0].duration,0.5);
});
test('control values and lifecycle before audio unlock', async () => {
  const p = new PlayerPiano(song);
  p.setVolume(0.4); p.setChannelVolume('bass', 0.2); await p.setTempo(140);
  assert.equal(p.bpm,140);
  assert.throws(() => p.setChannelVolume('missing',1));
  p.stop(); assert.equal(p.getPosition(),0); p.dispose();
  assert.equal(p.state,'disposed');
  await assert.rejects(p.play());
});
