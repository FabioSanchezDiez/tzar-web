/**
 * Audio.
 *
 * Driven entirely by simulation events, never by polling world state — which is
 * what lets a client that stalled and is catching up drop the backlog instead
 * of firing three seconds of overlapping combat noise at once.
 *
 * Like the sprites, no audio ships with this repository. Music and effects from
 * the original are the rights holder's; a player who owns the game can point
 * the loader at their copy. Until they do, `WebAudioSynth` produces simple
 * synthesised cues so the game is not silent.
 */

import type { SimEvent } from '@tzar/sim';

export type SoundId =
  | 'unit-trained'
  | 'unit-died'
  | 'hero-named'
  | 'attack'
  | 'projectile'
  | 'building-placed'
  | 'building-complete'
  | 'building-destroyed'
  | 'research-complete'
  | 'resource-delivered'
  | 'spell'
  | 'rejected'
  | 'defeat';

/** Per-sound throttle in milliseconds, so a big battle does not become a wall. */
const THROTTLE_MS: Partial<Record<SoundId, number>> = {
  attack: 60,
  projectile: 80,
  'resource-delivered': 250,
  'unit-died': 90,
};

export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<SoundId, AudioBuffer>();
  private readonly lastPlayedAt = new Map<SoundId, number>();

  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;

  volume = 0.6;
  musicVolume = 0.35;
  muted = false;

  /**
   * Create the audio context.
   *
   * Must be called from a user gesture: browsers refuse to start audio
   * otherwise, and a context created too early stays suspended forever with no
   * error to show for it.
   */
  unlock(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }

    const Constructor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Constructor) return;

    this.context = new Constructor();
    this.master = this.context.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.context.destination);

    // Anything downloaded before the context existed can be decoded now.
    void this.decodePending();
  }

  get ready(): boolean {
    return this.context !== null;
  }

  /** Register a decoded sound, from player-supplied original audio. */
  registerSound(id: SoundId, buffer: AudioBuffer): void {
    this.buffers.set(id, buffer);
  }

  /**
   * Fetch and decode extracted original clips.
   *
   * The bytes are downloaded now but decoding waits for an audio context, which
   * only exists after the player's first click. Holding the encoded data means
   * the first sound of the match plays from the real sample rather than from a
   * synthesised stand-in.
   */
  async loadSamples(files: Readonly<Record<string, string>>): Promise<void> {
    await Promise.all(
      Object.entries(files).map(async ([id, file]) => {
        try {
          const response = await fetch(`game/${file}`);
          if (!response.ok) return;
          this.encoded.set(id as SoundId, await response.arrayBuffer());
        } catch {
          // A missing clip is not worth reporting: the synthesised cue covers it.
        }
      }),
    );
    await this.decodePending();
  }

  private readonly encoded = new Map<SoundId, ArrayBuffer>();

  private async decodePending(): Promise<void> {
    if (!this.context) return;
    for (const [id, data] of [...this.encoded]) {
      const buffer = await this.decode(data);
      if (buffer) this.buffers.set(id, buffer);
      this.encoded.delete(id);
    }
  }

  async decode(data: ArrayBuffer): Promise<AudioBuffer | null> {
    if (!this.context) return null;
    try {
      return await this.context.decodeAudioData(data);
    } catch {
      return null;
    }
  }

  /** Translate a tick's events into sound. */
  handleEvents(events: readonly SimEvent[], localPlayer: number): void {
    if (!this.context || this.muted) return;

    for (const event of events) {
      switch (event.kind) {
        case 'unit-trained':
          if (event.owner === localPlayer) this.play('unit-trained');
          break;
        case 'unit-died':
          this.play('unit-died');
          break;
        case 'hero-named':
          // Never throttled and always audible: a unit reaching level 12 is the
          // moment the experience system exists for.
          if (event.owner === localPlayer) this.play('hero-named', true);
          break;
        case 'attack-landed':
          this.play('attack');
          break;
        case 'projectile-fired':
          this.play('projectile');
          break;
        case 'building-placed':
          if (event.owner === localPlayer) this.play('building-placed');
          break;
        case 'building-completed':
          if (event.owner === localPlayer) this.play('building-complete');
          break;
        case 'building-destroyed':
          this.play('building-destroyed');
          break;
        case 'research-completed':
          if (event.owner === localPlayer) this.play('research-complete');
          break;
        case 'resources-delivered':
          if (event.owner === localPlayer) this.play('resource-delivered');
          break;
        case 'spell-cast':
          this.play('spell');
          break;
        case 'command-rejected':
          if (event.owner === localPlayer) this.play('rejected');
          break;
        case 'player-defeated':
          this.play('defeat', true);
          break;
        default:
          break;
      }
    }
  }

  play(id: SoundId, ignoreThrottle = false): void {
    const context = this.context;
    const master = this.master;
    if (!context || !master || this.muted) return;

    const now = context.currentTime * 1000;
    const throttle = THROTTLE_MS[id] ?? 0;
    if (!ignoreThrottle && throttle > 0) {
      const last = this.lastPlayedAt.get(id) ?? -Infinity;
      if (now - last < throttle) return;
    }
    this.lastPlayedAt.set(id, now);

    const buffer = this.buffers.get(id);
    if (buffer) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(master);
      source.start();
      return;
    }

    this.playSynthesised(id, context, master);
  }

  /**
   * A synthesised stand-in for a missing sound.
   *
   * Short, distinct blips rather than anything musical. They exist so the
   * feedback loop works while developing without original audio, not to be a
   * soundtrack.
   */
  private playSynthesised(id: SoundId, context: AudioContext, master: GainNode): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    const profile = SYNTH_PROFILES[id] ?? { frequency: 440, duration: 0.07, type: 'sine' as const };
    oscillator.type = profile.type;
    oscillator.frequency.setValueAtTime(profile.frequency, context.currentTime);
    if (profile.sweepTo) {
      oscillator.frequency.exponentialRampToValueAtTime(
        profile.sweepTo,
        context.currentTime + profile.duration,
      );
    }

    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + profile.duration);

    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start();
    oscillator.stop(context.currentTime + profile.duration + 0.02);
  }

  playMusic(buffer: AudioBuffer): void {
    const context = this.context;
    if (!context) return;

    this.stopMusic();
    this.musicGain = context.createGain();
    this.musicGain.gain.value = this.musicVolume;
    this.musicGain.connect(context.destination);

    this.musicSource = context.createBufferSource();
    this.musicSource.buffer = buffer;
    this.musicSource.loop = true;
    this.musicSource.connect(this.musicGain);
    this.musicSource.start();
  }

  stopMusic(): void {
    if (!this.musicSource) return;
    try {
      this.musicSource.stop();
    } catch {
      // Already stopped.
    }
    this.musicSource = null;
  }

  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master) this.master.gain.value = this.volume;
  }

  setMusicVolume(value: number): void {
    this.musicVolume = Math.max(0, Math.min(1, value));
    if (this.musicGain) this.musicGain.gain.value = this.musicVolume;
  }
}

interface SynthProfile {
  readonly frequency: number;
  readonly duration: number;
  readonly type: OscillatorType;
  readonly sweepTo?: number;
}

const SYNTH_PROFILES: Partial<Record<SoundId, SynthProfile>> = {
  'unit-trained': { frequency: 620, duration: 0.09, type: 'triangle', sweepTo: 880 },
  'unit-died': { frequency: 220, duration: 0.14, type: 'sawtooth', sweepTo: 90 },
  'hero-named': { frequency: 520, duration: 0.5, type: 'triangle', sweepTo: 1320 },
  attack: { frequency: 180, duration: 0.05, type: 'square' },
  projectile: { frequency: 900, duration: 0.04, type: 'sine', sweepTo: 500 },
  'building-placed': { frequency: 300, duration: 0.08, type: 'square' },
  'building-complete': { frequency: 440, duration: 0.22, type: 'triangle', sweepTo: 660 },
  'building-destroyed': { frequency: 140, duration: 0.35, type: 'sawtooth', sweepTo: 60 },
  'research-complete': { frequency: 700, duration: 0.3, type: 'sine', sweepTo: 1050 },
  'resource-delivered': { frequency: 780, duration: 0.05, type: 'sine' },
  spell: { frequency: 400, duration: 0.3, type: 'sine', sweepTo: 1200 },
  rejected: { frequency: 160, duration: 0.12, type: 'square', sweepTo: 110 },
  defeat: { frequency: 200, duration: 0.9, type: 'sawtooth', sweepTo: 60 },
};
