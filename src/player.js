import { validateSong, clamp, midiToFrequency } from './format.js';

function finite(value, lo, hi, name) {
  if (!Number.isFinite(value)) throw new Error('Invalid ' + name);
  return clamp(value, lo, hi);
}
export class PlayerPiano {
  constructor(song, { context, volume = 1, loop = false } = {}) {
    this.song = validateSong(song);
    this.context = context || null;
    this.ownsContext = !context;
    this.volume = finite(volume, 0, 2, 'volume');
    this.bpm = song.bpm;
    this.loop = loop;
    this.state = 'stopped';
    this.position = 0;
    this.channels = new Map();
    this.voices = new Set();
    this.events = song.channels.flatMap(ch => ch.events.map(e => ({ ...e, channel: ch.id }))).sort((a,b) => a.beat-b.beat);
    for (const ch of song.channels) this.channels.set(ch.id, { volume: ch.volume ?? 1, pan: ch.pan ?? 0, patch: ch.patch });
    this.generation = 0;
  }
  async unlock() {
    if (this.state === 'disposed') throw new Error('Player disposed');
    if (!this.context) {
      const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContext) throw new Error('Web Audio unavailable');
      this.context = new AudioContext();
    }
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.context.destination);
      for (const ch of this.channels.values()) {
        ch.gain = this.context.createGain();
        ch.gain.gain.value = ch.volume;
        ch.panNode = this.context.createStereoPanner();
        ch.panNode.pan.value = ch.pan;
        ch.gain.connect(ch.panNode);
        ch.panNode.connect(this.master);
      }
    }
    if (this.context.state === 'suspended') await this.context.resume();
  }
  async play() {
    if (this.state === 'playing') return;
    const generation = ++this.generation;
    await this.unlock();
    if (generation !== this.generation || this.state === 'disposed') return;
    if (this.position >= this.song.lengthBeats) this.position = 0;
    this.anchorBeat = this.position;
    this.anchorTime = this.context.currentTime + 0.03;
    this.state = 'playing';
    this.cursor = this.events.findIndex(e => e.beat >= this.position);
    if (this.cursor < 0) this.cursor = this.events.length;
    this.cycle = 0;
    this.tick();
    if (this.state === 'playing') this.timer = setInterval(() => this.tick(), 25);
  }
  getPosition() {
    if (this.state !== 'playing') return this.position;
    const raw = this.anchorBeat + Math.max(0, this.context.currentTime - this.anchorTime) * this.bpm / 60;
    return this.loop ? raw % this.song.lengthBeats : Math.min(raw, this.song.lengthBeats);
  }
  tick() {
    if (this.state !== 'playing') return;
    const now = this.context.currentTime;
    const secondsPerBeat = 60 / this.bpm;
    const endTime = this.anchorTime + (this.song.lengthBeats - this.anchorBeat) * secondsPerBeat;
    while (this.events.length) {
      if (this.cursor >= this.events.length) {
        if (!this.loop) break;
        this.cursor = 0;
        this.cycle++;
      }
      const e = this.events[this.cursor];
      const time = this.anchorTime + (e.beat + this.cycle * this.song.lengthBeats - this.anchorBeat) * secondsPerBeat;
      if (time > now + 0.12) break;
      if (time >= now - 0.05) this.voice(e, Math.max(now, time), e.duration * secondsPerBeat);
      this.cursor++;
    }
    if (!this.loop && now >= endTime) {
      clearInterval(this.timer);
      this.state = 'ended';
      this.position = this.song.lengthBeats;
      this.onEnded?.();
    }
  }
  voice(event, time, duration) {
    const ctx = this.context, ch = this.channels.get(event.channel), p = ch.patch;
    const notes = p.kind === 'kick' || p.kind === 'snare' ? [event.notes[0]] : event.notes;
    for (const note of notes) {
      const env = { attack: 0.005, decay: 0.15, sustain: 0.6, release: 0.1, ...p.envelope };
      const amp = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = p.filter?.type ?? 'lowpass';
      filter.frequency.value = Math.min(ctx.sampleRate / 2, p.filter?.frequency ?? 18000);
      filter.Q.value = p.filter?.Q ?? 0.7;
      const fe = p.filterEnvelope;
      if (fe?.amount) {
        const base = p.filter?.frequency ?? 18000;
        const limit = n => clamp(n, 10, ctx.sampleRate / 2);
        const a = Math.max(0.001, fe.attack ?? 0.01);
        const d = Math.max(0.001, fe.decay ?? 0.1);
        const r = Math.max(0.005, fe.release ?? 0.1);
        const sustain = fe.sustain ?? 0;
        const off = time + Math.max(0.001, duration);
        const f = filter.frequency;
        f.setValueAtTime(limit(base), time);
        if (off >= time + a + d) {
          f.linearRampToValueAtTime(limit(base + fe.amount), time + a);
          f.linearRampToValueAtTime(limit(base + fe.amount * sustain), time + a + d);
        } else if (off >= time + a) {
          f.linearRampToValueAtTime(limit(base + fe.amount), time + a);
          f.linearRampToValueAtTime(limit(base + fe.amount * (1 - (1-sustain)*(off-time-a)/d)), off);
        } else {
          f.linearRampToValueAtTime(limit(base + fe.amount*(off-time)/a), off);
        }
        f.linearRampToValueAtTime(limit(base), off + r);
      }
      const peak = (p.gain ?? 0.5) * (event.velocity ?? 0.8) / Math.sqrt(notes.length);
      const attack = Math.max(0.001, env.attack), decay = Math.max(0.001, env.decay);
      const release = Math.max(0.005, env.release);
      const off = time + Math.max(0.001, duration, p.kind === 'kick' || p.kind === 'snare' ? attack + decay : 0);
      const param = amp.gain;
      param.setValueAtTime(0, time);
      param.linearRampToValueAtTime(peak, time + attack);
      const decayEnd = time + attack + decay;
      const levelAtOff = off < time + attack ? peak * (off-time)/attack :
        off < decayEnd ? peak * (1 - (1-env.sustain)*(off-time-attack)/decay) : peak * env.sustain;
      if (off >= time + attack) param.linearRampToValueAtTime(peak, time + attack);
      if (off >= decayEnd) param.linearRampToValueAtTime(peak * env.sustain, decayEnd);
      param.linearRampToValueAtTime(levelAtOff, off);
      param.linearRampToValueAtTime(0, off + release);
      filter.connect(amp);
      let output = amp, shaper;
      if (p.drive > 0) {
        shaper = ctx.createWaveShaper();
        const curve = new Float32Array(1024), k = p.drive * 4;
        for (let i=0;i<curve.length;i++) { const x = 2*i/(curve.length-1)-1; curve[i] = (1+k)*x/(1+k*Math.abs(x)); }
        shaper.curve = curve;
        amp.connect(shaper); output = shaper;
      }
      output.connect(ch.gain);
      const sources = [];
      if (p.kind === 'snare') {
        const source = ctx.createBufferSource();
        const length = Math.ceil(ctx.sampleRate * Math.min(2, duration + release + 0.1));
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i=0;i<length;i++) data[i] = Math.random()*2-1;
        source.buffer = buffer; source.connect(filter); sources.push(source);
      } else {
        const osc = ctx.createOscillator();
        osc.type = p.oscillator ?? 'sine';
        const freq = midiToFrequency(note);
        osc.frequency.setValueAtTime(p.kind === 'kick' ? (p.pitchStart ?? 150) : freq, time);
        if (p.kind === 'kick') osc.frequency.exponentialRampToValueAtTime(Math.max(20,p.pitchEnd ?? 45), time + 0.09);
        osc.connect(filter); sources.push(osc);
        if (p.oscillator2?.enabled) {
          const second = ctx.createOscillator(), level = ctx.createGain();
          second.type = p.oscillator2.oscillator ?? 'sine';
          second.frequency.value = freq;
          second.detune.value = p.oscillator2.detune ?? 0;
          level.gain.value = p.oscillator2.level ?? 0.25;
          second.connect(level); level.connect(filter); sources.push(second);
        }
      }
      const voice = { sources, cleanup: () => { filter.disconnect(); amp.disconnect(); shaper?.disconnect(); this.voices.delete(voice); } };
      this.voices.add(voice);
      let remaining = sources.length;
      for (const source of sources) {
        source.onended = () => { source.disconnect(); if (--remaining === 0) voice.cleanup(); };
        source.start(time); source.stop(off + release + 0.01);
      }
    }
  }
  silence() {
    clearInterval(this.timer);
    if (!this.context) return;
    for (const voice of [...this.voices]) {
      for (const source of voice.sources) { try { source.stop(); } catch {} }
    }
  }
  pause() {
    ++this.generation;
    if (this.state === 'playing') this.position = this.getPosition();
    this.silence();
    if (this.state !== 'disposed') this.state = 'paused';
  }
  stop() { this.pause(); this.position = 0; if (this.state !== 'disposed') this.state = 'stopped'; }
  setVolume(value) {
    this.volume = finite(value, 0, 2, 'volume');
    if (this.master) this.master.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.01);
  }
  setChannelVolume(id, value) {
    const ch = this.channels.get(id);
    if (!ch) throw new Error('Unknown channel: ' + id);
    ch.volume = finite(value, 0, 2, 'channel volume');
    ch.gain?.gain.setTargetAtTime(ch.volume, this.context.currentTime, 0.01);
  }
  setTempo(bpm) {
    const next = finite(bpm, 20, 400, 'tempo');
    const playing = this.state === 'playing';
    if (playing) this.pause();
    this.bpm = next;
    return playing ? this.play() : Promise.resolve();
  }
  dispose() {
    this.stop(); this.state = 'disposed';
    this.master?.disconnect();
    for (const ch of this.channels.values()) { ch.gain?.disconnect(); ch.panNode?.disconnect(); }
    if (this.ownsContext && this.context) return this.context.close();
  }
}
