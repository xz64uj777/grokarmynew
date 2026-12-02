// Procedural equipment audio; no external assets or network requests.
export type MachineKind = "dozer" | "excavator" | "truck" | "pump" | "dredger" | "heli";
export type MachineSound = { kind: MachineKind; drive: number; work: number; running?: boolean };
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const profiles: Record<MachineKind, [number, number, number]> = {
  dozer: [30, 56, 0.115], excavator: [35, 42, 0.10], truck: [42, 80, 0.115],
  pump: [76, 18, 0.08], dredger: [31, 38, 0.105], heli: [19, 12, 0.12],
};

export class EquipmentAudio {
  enabled = true;
  private ctx: AudioContext | null = null;
  private engine: OscillatorNode | null = null;
  private harmonic: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private noiseGain: GainNode | null = null;
  private master: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;

  constructor() {
    try { this.enabled = localStorage.getItem("corps-equipment-audio") !== "off"; } catch { /* optional storage */ }
    const unlock = () => {
      if (!this.enabled || document.hidden) return;
      try {
        if (!this.ctx) this.initialize();
        if (this.ctx?.state === "suspended") void this.ctx.resume().catch(() => {});
      } catch { /* audio unavailable; gameplay unaffected */ }
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.ctx) {
        this.master?.gain.setValueAtTime(0, this.ctx.currentTime);
        void this.ctx.suspend().catch(() => {});
      } else if (this.enabled && this.ctx) void this.ctx.resume().catch(() => {});
    });
    window.addEventListener("pagehide", () => { if (this.ctx) void this.ctx.suspend().catch(() => {}); });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    try { localStorage.setItem("corps-equipment-audio", enabled ? "on" : "off"); } catch { /* optional storage */ }
    if (this.ctx) {
      if (!enabled) this.master?.gain.setValueAtTime(0, this.ctx.currentTime);
      else void this.ctx.resume().catch(() => {});
    }
  }

  private initialize(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createGain(); master.gain.value = 0;
    const motorGain = ctx.createGain(); motorGain.gain.value = 0;
    const low = ctx.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 270; low.Q.value = 0.6;
    const engine = ctx.createOscillator(); engine.type = "sawtooth"; engine.frequency.value = 35;
    const harmonic = ctx.createOscillator(); harmonic.type = "triangle"; harmonic.frequency.value = 70;
    const harmonicGain = ctx.createGain(); harmonicGain.gain.value = 0.22;
    engine.connect(low); harmonic.connect(harmonicGain); harmonicGain.connect(low); low.connect(motorGain); motorGain.connect(master);
    const noise = ctx.createBufferSource();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noise.buffer = buffer; noise.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = "bandpass"; filter.frequency.value = 500; filter.Q.value = 0.8;
    const noiseGain = ctx.createGain(); noiseGain.gain.value = 0;
    noise.connect(filter); filter.connect(noiseGain); noiseGain.connect(master);
    const limiter = ctx.createDynamicsCompressor(); master.connect(limiter); limiter.connect(ctx.destination);
    engine.start(); harmonic.start(); noise.start();
    this.master = master; this.motorGain = motorGain; this.engine = engine;
    this.harmonic = harmonic; this.noiseGain = noiseGain; this.filter = filter;
  }

  update(state: MachineSound | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.engine || !this.harmonic || !this.motorGain || !this.noiseGain || !this.filter) return;
    if (ctx.state !== "running") return;
    const now = ctx.currentTime;
    const active = !!state && this.enabled && !document.hidden && state.running !== false;
    this.master.gain.setTargetAtTime(active ? 0.65 : 0, now, 0.06);
    if (!state || !active) return;
    const [base, range, gain] = profiles[state.kind];
    const drive = clamp(state.drive), work = clamp(state.work);
    const load = Math.max(drive, work * 0.65);
    const hz = base + range * load;
    this.engine.frequency.setTargetAtTime(hz, now, 0.09);
    this.harmonic.frequency.setTargetAtTime(hz * 2, now, 0.09);
    this.motorGain.gain.setTargetAtTime(gain * (0.52 + load * 0.48), now, 0.08);
    this.filter.frequency.setTargetAtTime(state.kind === "heli" ? 160 : 460 + 520 * work, now, 0.1);
    this.noiseGain.gain.setTargetAtTime(state.kind === "heli" ? 0.055 + drive * 0.035 : work * 0.065 + drive * 0.018, now, 0.08);
  }
}
