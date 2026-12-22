export type SoundName = 'message' | 'join' | 'leave' | 'mute' | 'unmute' | 'ring';

export class SoundPlayer {
  enabled = true;
  private ctx: AudioContext | null = null;
  private ringTimer: ReturnType<typeof setInterval> | null = null;

  private get audio(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, start: number, duration: number, type: OscillatorType = 'sine', gain = 0.12) {
    const ctx = this.audio;
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    envelope.gain.setValueAtTime(0, ctx.currentTime + start);
    envelope.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.01);
    envelope.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
    osc.connect(envelope).connect(ctx.destination);
    osc.start(ctx.currentTime + start);
    osc.stop(ctx.currentTime + start + duration + 0.02);
  }

  play(name: SoundName) {
    if (!this.enabled) return;
    try {
      switch (name) {
        case 'message':
          this.tone(880, 0, 0.12);
          this.tone(1318, 0.08, 0.18);
          break;
        case 'join':
          this.tone(523, 0, 0.12, 'triangle');
          this.tone(784, 0.09, 0.2, 'triangle');
          break;
        case 'leave':
          this.tone(784, 0, 0.12, 'triangle');
          this.tone(523, 0.09, 0.2, 'triangle');
          break;
        case 'mute':
          this.tone(440, 0, 0.08, 'triangle', 0.08);
          break;
        case 'unmute':
          this.tone(660, 0, 0.08, 'triangle', 0.08);
          break;
        case 'ring':
          this.tone(698, 0, 0.18, 'sine', 0.1);
          this.tone(880, 0.2, 0.18, 'sine', 0.1);
          this.tone(698, 0.4, 0.18, 'sine', 0.1);
          break;
      }
    } catch {
      return;
    }
  }

  startRing() {
    this.stopRing();
    this.play('ring');
    this.ringTimer = setInterval(() => this.play('ring'), 1800);
  }

  stopRing() {
    if (this.ringTimer) clearInterval(this.ringTimer);
    this.ringTimer = null;
  }
}

export const sounds = new SoundPlayer();
