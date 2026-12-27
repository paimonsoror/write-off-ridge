/** The few building blocks every synthesised sound in the game is made of. */
export class SoundKit {
  readonly ctx: BaseAudioContext;
  readonly noise: AudioBuffer;
  private readonly sources: AudioScheduledSourceNode[] = [];

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  /** Highest filter frequency the output device can represent. */
  get openHz(): number {
    return Math.min(20000, this.ctx.sampleRate * 0.45);
  }

  /** Start a source that runs until `dispose`. */
  begin<T extends AudioScheduledSourceNode>(source: T): T {
    source.start();
    this.sources.push(source);
    return source;
  }

  /** Repeat a buffer until `end`. */
  loop(buffer: AudioBuffer, rate: number, out: AudioNode): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    src.connect(out);
    return this.begin(src);
  }

  /** Stop one endless source early: at once, or in so many seconds when it has to fade first. */
  end(source: AudioScheduledSourceNode, delay = 0): void {
    if (delay > 0) source.stop(this.now + delay);
    else {
      source.stop();
      source.disconnect();
    }
    this.sources.splice(this.sources.indexOf(source), 1);
  }

  gain(value: number, out: AudioNode | AudioParam): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    if (out instanceof AudioNode) g.connect(out);
    else g.connect(out);
    return g;
  }

  filter(type: BiquadFilterType, hz: number, q: number): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }

  /** Endless filtered noise. Returns the filter, for sweeping it. */
  noiseLoop(type: BiquadFilterType, hz: number, q: number, out: AudioNode): BiquadFilterNode {
    const filter = this.filter(type, hz, q);
    filter.connect(out);
    this.loop(this.noise, 1, filter);
    return filter;
  }

  burst(out: AudioNode, hz: number, q: number, level: number, seconds: number, delay = 0): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const t = this.now + delay;
    src.connect(this.filter('bandpass', hz, q)).connect(this.fade(out, t, level, seconds));
    src.start(t, Math.random());
    src.stop(t + seconds);
  }

  thud(out: AudioNode, hz: number, level: number, seconds: number): void {
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, this.now);
    osc.frequency.exponentialRampToValueAtTime(hz * 0.35, this.now + seconds);
    this.ring(out, osc, level, seconds);
  }

  /** Play an oscillator once, dying away. */
  ring(out: AudioNode, osc: OscillatorNode, level: number, seconds: number): void {
    osc.connect(this.fade(out, this.now, level, seconds));
    osc.start(this.now);
    osc.stop(this.now + seconds);
  }

  private fade(out: AudioNode, t: number, level: number, seconds: number): GainNode {
    const g = this.gain(0, out);
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    return g;
  }

  dispose(): void {
    for (const s of this.sources) s.stop();
    this.sources.length = 0;
  }
}
