export type Note = string | number;
export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
export interface Envelope { attack?: number; decay?: number; sustain?: number; release?: number }
export interface Patch {
  kind?: 'synth' | 'kick' | 'snare';
  oscillator?: Wave; gain?: number; drive?: number;
  envelope?: Envelope;
  filter?: { type?: BiquadFilterType; frequency?: number; Q?: number };
  filterEnvelope?: Envelope & { amount?: number };
  oscillator2?: { enabled?: boolean; oscillator?: Wave; detune?: number; level?: number };
  pitchStart?: number; pitchEnd?: number;
}
export interface MusicEvent { beat: number; duration: number; notes: Note[]; velocity?: number }
export interface Channel { id: string; volume?: number; pan?: number; patch: Patch; events: MusicEvent[] }
export interface Song { format: 'playerpiano.v1'; title?: string; bpm: number; lengthBeats: number; channels: Channel[] }
export function validateSong(song: unknown): Song;
export function noteToMidi(note: Note): number;
export function midiToFrequency(note: Note): number;
export function importSyntherciser(input: string | object): Song;
export class PlayerPiano {
  constructor(song: Song, options?: { context?: AudioContext; volume?: number; loop?: boolean });
  state: 'stopped' | 'playing' | 'paused' | 'ended' | 'disposed';
  onEnded?: () => void;
  unlock(): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  getPosition(): number;
  setVolume(value: number): void;
  setChannelVolume(id: string, value: number): void;
  setTempo(bpm: number): Promise<void>;
  dispose(): void | Promise<void>;
}
