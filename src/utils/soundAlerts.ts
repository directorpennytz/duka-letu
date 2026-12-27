const SOUND_MUTE_STORAGE_KEY = 'dp_sound_muted';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay blocks until user interacts
    });
  }
  return sharedAudioCtx;
}

export function isSoundMuted(): boolean {
  try {
    return localStorage.getItem(SOUND_MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(SOUND_MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

function playTone(
  frequency: number,
  durationSec: number,
  delaySec = 0,
  volume = 0.14,
  type: OscillatorType = 'sine',
): void {
  if (isSoundMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // Safe fallback if browser blocks Web Audio
  }
}

/** Crisp single beep on barcode scan */
export function playScanBeep(): void {
  playTone(1180, 0.09, 0, 0.16, 'triangle');
}

/** Pleasant two-note ascending chime for new customer orders */
export function playNewOrderChime(): void {
  playTone(587.33, 0.14, 0, 0.14, 'sine'); // D5
  playTone(880, 0.22, 0.12, 0.16, 'sine'); // A5
}

/** Soft chime for new internal staff messages */
export function playNewMessageChime(): void {
  playTone(740, 0.12, 0, 0.11, 'sine'); // F#5
  playTone(987.77, 0.18, 0.1, 0.11, 'sine'); // B5
}
