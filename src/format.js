export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export function noteToMidi(note) {
  if (typeof note === 'number' && Number.isInteger(note) && note >= 0 && note <= 127) return note;
  const match = typeof note === 'string' && /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(note);
  if (!match) throw new Error('Invalid note: ' + note);
  const pitch = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1].toUpperCase()];
  const midi = (Number(match[3]) + 1) * 12 + pitch + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0);
  if (midi < 0 || midi > 127) throw new Error('Note outside MIDI range: ' + note);
  return midi;
}
export const midiToFrequency = note => 440 * 2 ** ((noteToMidi(note) - 69) / 12);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function number(v, lo, hi, name) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error('Invalid ' + name);
}
export function validateSong(song) {
  if (!object(song) || song.format !== 'playerpiano.v1') throw new Error('Expected playerpiano.v1');
  number(song.bpm, 20, 400, 'bpm');
  number(song.lengthBeats, 0.01, 100000, 'lengthBeats');
  if (!Array.isArray(song.channels) || !song.channels.length || song.channels.length > 64) throw new Error('Invalid channels');
  const ids = new Set();
  for (const ch of song.channels) {
    if (!object(ch) || typeof ch.id !== 'string' || !ch.id || ids.has(ch.id)) throw new Error('Invalid or duplicate channel id');
    ids.add(ch.id);
    if (ch.volume !== undefined) number(ch.volume, 0, 2, 'channel volume');
    if (ch.pan !== undefined) number(ch.pan, -1, 1, 'pan');
    const p = ch.patch;
    if (!object(p)) throw new Error('Missing patch: ' + ch.id);
    if (p.kind !== undefined && !['synth','kick','snare'].includes(p.kind)) throw new Error('Invalid patch kind');
    for (const osc of [p.oscillator, p.oscillator2?.oscillator]) {
      if (osc !== undefined && !['sine','square','sawtooth','triangle'].includes(osc)) throw new Error('Invalid oscillator');
    }
    if (p.gain !== undefined) number(p.gain, 0, 2, 'patch gain');
    if (p.envelope !== undefined) {
      if (!object(p.envelope)) throw new Error('Invalid envelope');
      for (const k of ['attack','decay','release']) if (p.envelope[k] !== undefined) number(p.envelope[k], 0, 30, k);
      if (p.envelope.sustain !== undefined) number(p.envelope.sustain, 0, 1, 'sustain');
    }
    if (p.filter !== undefined) {
      if (!object(p.filter)) throw new Error('Invalid filter');
      if (p.filter.type !== undefined && !['lowpass','highpass','bandpass','notch'].includes(p.filter.type)) throw new Error('Invalid filter type');
      if (p.filter.frequency !== undefined) number(p.filter.frequency, 10, 24000, 'filter frequency');
      if (p.filter.Q !== undefined) number(p.filter.Q, 0, 30, 'filter Q');
    }
    if (p.oscillator2 !== undefined && !object(p.oscillator2)) throw new Error('Invalid oscillator2');
    if (p.oscillator2?.detune !== undefined) number(p.oscillator2.detune, -1200, 1200, 'detune');
    if (p.oscillator2?.level !== undefined) number(p.oscillator2.level, 0, 1, 'oscillator2 level');
    for (const k of ['pitchStart','pitchEnd']) if (p[k] !== undefined) number(p[k], 20, 24000, k);
    if (p.drive !== undefined) number(p.drive, 0, 1, 'drive');
    if (p.filterEnvelope !== undefined) {
      if (!object(p.filterEnvelope)) throw new Error('Invalid filter envelope');
      for (const k of ['attack','decay','release']) if (p.filterEnvelope[k] !== undefined) number(p.filterEnvelope[k], 0, 30, k);
      if (p.filterEnvelope.sustain !== undefined) number(p.filterEnvelope.sustain, 0, 1, 'filter sustain');
      if (p.filterEnvelope.amount !== undefined) number(p.filterEnvelope.amount, -24000, 24000, 'filter amount');
    }
    if (!Array.isArray(ch.events)) throw new Error('Invalid events');
    for (const e of ch.events) {
      if (!object(e)) throw new Error('Invalid event');
      number(e.beat, 0, song.lengthBeats, 'event beat');
      if (e.beat >= song.lengthBeats) throw new Error('Event outside song');
      number(e.duration, 0.001, 10000, 'event duration');
      if (e.velocity !== undefined) number(e.velocity, 0, 1, 'velocity');
      if (!Array.isArray(e.notes) || !e.notes.length || e.notes.length > 32) throw new Error('Invalid notes');
      e.notes.forEach(noteToMidi);
    }
  }
  return song;
}
