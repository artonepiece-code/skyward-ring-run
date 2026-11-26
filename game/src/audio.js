// All sound is synthesised in the browser: a piston engine, wind, gate chimes and a crash. No audio
// files, no network. The audio context is only created after the first key press or click, as
// browsers require, and stays silent if that is never given.
export function createAudio() {
  let ctx = null;
  let master = null;
  let engine = null;
  let engineGain = null;
  let engineFilter = null;
  let windGain = null;
  let windFilter = null;
  let muted = false;

  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      ctx = new AudioCtor();
    } catch {
      ctx = null;
      return;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);

    engine = ctx.createOscillator();
    engine.type = 'sawtooth';
    engine.frequency.value = 58;
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 340;
    engineFilter.Q.value = 1.4;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0001;
    engine.connect(engineFilter).connect(engineGain).connect(master);
    engine.start();

    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      data[index] = (Math.random() * 2 - 1) * 0.55;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.55;
    windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    noise.connect(windFilter).connect(windGain).connect(master);
    noise.start();
  }

  function update(state) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const speed = Math.min(1, state.speed / 165);
    const throttle = state.over ? 0 : state.throttle;
    engine.frequency.setTargetAtTime(46 + throttle * 76 + speed * 28, now, 0.08);
    engineFilter.frequency.setTargetAtTime(220 + throttle * 760 + speed * 340, now, 0.1);
    engineGain.gain.setTargetAtTime(0.012 + throttle * 0.032 + speed * 0.012, now, 0.12);
    windGain.gain.setTargetAtTime(0.001 + speed * speed * 0.028, now, 0.18);
    windFilter.frequency.setTargetAtTime(420 + speed * 980, now, 0.18);
  }

  function tone(frequency, duration, type, volume, sweep = 0) {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    if (sweep) osc.frequency.exponentialRampToValueAtTime(Math.max(40, frequency + sweep), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  function chime(kind) {
    if (!ctx) return;
    if (kind === 'ring') {
      tone(880, 0.16, 'sine', 0.11);
      setTimeout(() => tone(1320, 0.22, 'sine', 0.08), 70);
    } else if (kind === 'miss') {
      tone(220, 0.2, 'triangle', 0.08, -70);
    } else if (kind === 'stall') {
      tone(560, 0.12, 'square', 0.035, -120);
    } else if (kind === 'land') {
      tone(392, 0.24, 'sine', 0.1);
      setTimeout(() => tone(523, 0.3, 'sine', 0.09), 120);
      setTimeout(() => tone(784, 0.5, 'sine', 0.07), 250);
    } else if (kind === 'crash') {
      tone(90, 0.7, 'sawtooth', 0.16, -50);
      if (windGain) windGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2);
    }
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.5, ctx.currentTime, 0.05);
    return muted;
  }

  return { unlock, update, chime, toggleMute, isMuted: () => muted };
}
