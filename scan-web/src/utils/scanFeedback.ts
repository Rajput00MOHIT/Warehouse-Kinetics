let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  return audioCtx;
}

export function triggerScanFeedback(tone: 'success' | 'danger' | 'info'): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (tone === 'success') navigator.vibrate(40);
      else if (tone === 'danger') navigator.vibrate([80, 40, 80]);
    }
  } catch {
    // Ignore vibration errors
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone === 'danger' ? 'sawtooth' : 'sine';
    osc.frequency.value = tone === 'danger' ? 240 : tone === 'success' ? 980 : 660;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    osc.start(now);
    osc.stop(now + (tone === 'danger' ? 0.16 : 0.09));
  } catch {
    // Ignore Web Audio errors in headless environments
  }
}
