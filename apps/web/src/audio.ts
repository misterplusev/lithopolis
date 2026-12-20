// Procedural ambient audio — no audio files, generated with WebAudio.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let oscillators: OscillatorNode[] = [];
let pingTimer: number | null = null;

function ensureContext(): AudioContext {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctor();
  }
  return ctx;
}

export function isAmbientOn(): boolean {
  return oscillators.length > 0;
}

export async function toggleAmbient(): Promise<boolean> {
  if (isAmbientOn()) {
    stop();
    return false;
  }
  const audio = ensureContext();
  if (audio.state === 'suspended') await audio.resume();
  master = audio.createGain();
  master.gain.value = 0.0001;
  master.connect(audio.destination);

  const freqs = [55, 82.41, 110, 164.81];
  oscillators = freqs.map((freq, index) => {
    const osc = audio.createOscillator();
    osc.type = index % 2 === 0 ? 'sine' : 'triangle';
    osc.frequency.value = freq;
    const gain = audio.createGain();
    gain.gain.value = index === 0 ? 0.5 : 0.12;
    osc.connect(gain);
    gain.connect(master as GainNode);
    osc.start();
    return osc;
  });

  master.gain.exponentialRampToValueAtTime(0.05, audio.currentTime + 2);

  pingTimer = window.setInterval(() => {
    if (!ctx || !master) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 660 + Math.random() * 440;
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(master);
    const now = ctx.currentTime;
    gain.gain.exponentialRampToValueAtTime(0.02, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
    osc.start(now);
    osc.stop(now + 1.7);
  }, 5200);

  return true;
}

function stop(): void {
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
  for (const osc of oscillators) {
    try {
      osc.stop();
    } catch {
      // already stopped
    }
  }
  oscillators = [];
  if (master && ctx) {
    try {
      master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    } catch {
      // ignore
    }
  }
  master = null;
}
