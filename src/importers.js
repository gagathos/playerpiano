import { validateSong, noteToMidi, clamp } from './format.js';

const defaults = {
  kick: { kind: 'kick', oscillator: 'sine', gain: 0.9, envelope: { attack: 0.001, decay: 0.15, sustain: 0, release: 0.05 }, filter: { type: 'lowpass', frequency: 200, Q: 1 } },
  snare: { kind: 'snare', oscillator: 'triangle', gain: 0.7, envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.04 }, filter: { type: 'highpass', frequency: 800, Q: 0.7 } },
  bass: { kind: 'synth', oscillator: 'square', gain: 0.55, drive: 0.15, envelope: { attack: 0.005, decay: 0.2, sustain: 0.3, release: 0.1 }, filter: { type: 'lowpass', frequency: 600, Q: 2 } },
  lead: { kind: 'synth', oscillator: 'square', gain: 0.45, drive: 0.1, envelope: { attack: 0.002, decay: 0.08, sustain: 0.4, release: 0.06 }, filter: { type: 'lowpass', frequency: 2400, Q: 1 } }
};
const builtins = ['kick','snare','bass','lead'];
const drums = {
  kick: {}, snare: {},
  boom: { envelope: { decay: 0.4 }, filter: { frequency: 150 }, gain: 1 },
  punch: { envelope: { decay: 0.1 }, drive: 0.3 },
  clap: { envelope: { decay: 0.08, attack: 0.005 }, filter: { frequency: 1200, Q: 0.5 }, drive: 0.2 },
  hat: { envelope: { decay: 0.02 }, filter: { frequency: 3500, type: 'highpass' }, gain: 0.5 }
};
function patchFor(type, ...overrides) {
  const base = structuredClone(defaults[type] || defaults.lead);
  for (const patch of overrides) {
    if (!patch) continue;
    const { id, type: ignored, envelope, filter, oscillator2, filterEnvelope, ...rest } = patch;
    Object.assign(base, rest);
    if (envelope) base.envelope = { ...base.envelope, ...envelope };
    if (filter) base.filter = { ...base.filter, ...filter };
    if (oscillator2) base.oscillator2 = { ...base.oscillator2, ...oscillator2 };
    if (filterEnvelope) base.filterEnvelope = { ...base.filterEnvelope, ...filterEnvelope };
  }
  return base;
}
function drumType(id) { return ['snare','clap','hat'].includes(id) ? 'snare' : 'kick'; }
function parsePattern(pattern, kind, count) {
  if (typeof pattern !== 'string') throw new Error('Expected track pattern');
  const steps = [];
  let i = 0;
  while (i < pattern.length && steps.length < count) {
    const c = pattern[i];
    if (c === '.' || c === '-') { steps.push(null); i++; continue; }
    let notes = [], velocity = 0.8, duration = 1;
    if (kind === 'drum') {
      if (c !== 'x' && c !== 'X') throw new Error('Invalid drum pattern at ' + i);
      velocity = c === 'X' ? 1 : 0.8; notes = [36]; i++;
    } else {
      while (true) {
        const m = /^([A-G][#b]?\d)/.exec(pattern.slice(i));
        if (!m) throw new Error('Invalid note pattern at ' + i);
        notes.push(noteToMidi(m[1])); i += m[1].length;
        if (pattern[i] !== '|') break;
        i++;
      }
    }
    while (pattern[i] === '@' || pattern[i] === '~') {
      const mod = pattern[i++], m = /^(?:\d+\.?\d*|\.\d+)/.exec(pattern.slice(i));
      if (!m) throw new Error('Invalid pattern modifier');
      i += m[0].length;
      if (mod === '@') velocity = clamp(Number(m[0]), 0.05, 1);
      else duration = clamp(Number(m[0]), 0.05, 16);
    }
    steps.push({ notes, velocity, duration });
    if (kind !== 'drum') {
      let sustain = 0;
      while (pattern[i] === '-' && steps.length < count) { steps.push(null); i++; sustain++; }
      // A gate modifier overrides the number of sustained steps.
      const tokenEnd = i - sustain;
      const previous = pattern.slice(0, tokenEnd).match(/~(?:\d+\.?\d*|\.\d+)(?:@(?:\d+\.?\d*|\.\d+))?$/);
      if (!previous) steps[steps.length - sustain - 1].duration = 1 + sustain;
    }
  }
  return steps;
}
function chartToSong(chart) {
  if (!Array.isArray(chart.loops) || !chart.loops.length) throw new Error('Missing loops');
  const ids = [...new Set(chart.loops.flatMap(l => Object.keys(l.tracks || {})))];
  if (!ids.length || ids.length > 64) throw new Error('Invalid tracks');
  const channels = ids.map(id => {
    const meta = chart.tracksMeta?.[id] || {};
    const pattern = chart.loops.map(l => l.tracks?.[id]).find(Boolean) || '';
    const kind = meta.kind || (['kick','snare'].includes(id) || /^[xX.\-@\d]+$/.test(pattern) && /[xX]/.test(pattern) ? 'drum' : 'synth');
    const type = meta.type || (kind === 'drum' ? (id === 'snare' ? 'snare' : 'kick') : builtins.includes(id) ? id : 'lead');
    const preset = meta.drumPresetId;
    const sound = chart.sounds?.[id] || {};
    return { id, kind, patch: patchFor(type, preset ? drums[preset] : null, sound.patch),
      volume: sound.mix?.volume ?? 1, pan: sound.mix?.pan ?? 0, events: [] };
  });
  const sections = new Map();
  for (const loop of chart.loops) {
    const [beats, division] = (loop.meter || '4/4').split('/').map(Number);
    if (!Number.isInteger(beats) || beats < 2 || beats > 8 || ![2,4].includes(division) ||
        !Number.isInteger(loop.bars) || loop.bars < 1 || loop.bars > 256 || sections.has(loop.id)) throw new Error('Invalid loop');
    sections.set(loop.id, { loop, division, length: loop.bars * beats * division });
  }
  const song = { format: 'playerpiano.v1', title: chart.title, bpm: chart.bpm ?? 120, lengthBeats: 0, channels };
  const arrangement = (chart.song || chart.loops[0].id).trim().split(/\s+/);
  for (const token of arrangement) {
    const m = /^([^*\s]+)(?:\*(\d+))?$/.exec(token);
    const section = m && sections.get(m[1]);
    if (!section) throw new Error('Unknown arrangement section: ' + token);
    const repeat = Number(m[2] || 1);
    if (repeat < 1 || repeat > 16) throw new Error('Invalid repeat');
    for (let r=0; r<repeat; r++) {
      for (const ch of channels) {
        const steps = parsePattern(section.loop.tracks?.[ch.id] || '', ch.kind, section.length);
        steps.forEach((s,i) => { if (s) ch.events.push({ beat: song.lengthBeats + i/section.division,
          duration: s.duration/section.division, velocity: s.velocity, notes: s.notes }); });
      }
      song.lengthBeats += section.length / section.division;
    }
  }
  channels.forEach(({kind, ...ch}, i) => { delete channels[i].kind; });
  return validateSong(song);
}
function compositionToSong(c) {
  if (!Array.isArray(c.tracks) || !Array.isArray(c.instruments)) throw new Error('Invalid composition');
  const sections = new Map((c.sections || []).map(s => [s.id,s]));
  const arrangement = c.arrangement?.length ? c.arrangement.map(a => {
    const section = sections.get(a.sectionId);
    if (!section) throw new Error('Unknown section');
    return [section, a.repeatCount || 1];
  }) : [[c,1]];
  const channels = new Map();
  let lengthBeats = 0;
  for (const [section, repeats] of arrangement) {
    const division = section.beatDivision || c.beatDivision || 4;
    const beats = section.beatsPerBar || c.beatsPerBar || 4;
    if (![2,4].includes(division) || !Number.isInteger(repeats) || repeats < 1 || repeats > 16) throw new Error('Invalid section');
    for (let r=0; r<repeats; r++) {
      for (const track of section.tracks || []) {
        const inst = c.instruments.find(p => p.id === track.instrumentId);
        if (!inst) throw new Error('Missing instrument: ' + track.instrumentId);
        const state = c.trackStates || {};
        const audible = !state[track.id]?.muted && (!Object.values(state).some(s => s.soloed) || state[track.id]?.soloed);
        if (!channels.has(track.id)) {
          const mix = c.trackMixes?.[track.id] || track.mix || {};
          channels.set(track.id, { id: track.id, volume: audible ? (mix.volume ?? 1) : 0, pan: mix.pan ?? 0,
            patch: patchFor(inst.type, inst), events: [] });
        }
        track.steps.forEach((step,i) => {
          if (!step.on) return;
          const notes = track.kind === 'drum' ? [36] : step.notes?.length ? step.notes : step.note ? [step.note] : [];
          if (notes.length) channels.get(track.id).events.push({ beat: lengthBeats + i/division,
            duration: (step.gateSteps ?? step.lengthSteps ?? 1)/division, velocity: step.velocity ?? 0.8, notes: notes.map(noteToMidi) });
        });
      }
      lengthBeats += section.bars * beats;
    }
  }
  return validateSong({ format: 'playerpiano.v1', title: c.title, bpm: c.bpm, lengthBeats, channels: [...channels.values()] });
}
export function importSyntherciser(input) {
  const value = typeof input === 'string' ? JSON.parse(input.trim().replace(/^SYNTHERCIZER_(?:CHART|COMPOSITION)_V1\s*\n/, '')) : input;
  if (value?.format === 'synthercizer.chart.v1') return chartToSong(value);
  if (value?.version === 1) return compositionToSong(value);
  throw new Error('Unsupported Synthercizer format');
}
