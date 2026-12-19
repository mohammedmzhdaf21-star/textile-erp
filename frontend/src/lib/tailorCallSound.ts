import api from './api';

export const TAILOR_CALL_SOUNDS = ['chime', 'bell', 'alert', 'knock', 'voice'] as const;
export type TailorCallSound = (typeof TAILOR_CALL_SOUNDS)[number];

const SOUND_KEY = 'textile-erp-tailor-call-sound';

export function parseTailorCallSound(input: unknown): TailorCallSound {
  return typeof input === 'string' && (TAILOR_CALL_SOUNDS as readonly string[]).includes(input)
    ? (input as TailorCallSound)
    : 'chime';
}

export function readCachedTailorCallSound(): TailorCallSound {
  try {
    return parseTailorCallSound(localStorage.getItem(SOUND_KEY));
  } catch {
    return 'chime';
  }
}

export function cacheTailorCallSound(sound: TailorCallSound) {
  localStorage.setItem(SOUND_KEY, sound);
}

export async function fetchTailorCallSound() {
  const { data } = await api.get<{ sound: string; sounds: string[] }>('/push/sound');
  const sound = parseTailorCallSound(data.sound);
  cacheTailorCallSound(sound);
  return { sound, sounds: TAILOR_CALL_SOUNDS };
}

export async function saveTailorCallSound(sound: TailorCallSound) {
  const { data } = await api.put<{ sound: string }>('/push/sound', { sound });
  const saved = parseTailorCallSound(data.sound);
  cacheTailorCallSound(saved);
  return saved;
}

type Tone = { frequency: number; at: number; duration: number; type?: OscillatorType };

const SOUND_TONES: Record<Exclude<TailorCallSound, 'voice'>, Tone[]> = {
  chime: [
    { frequency: 784, at: 0, duration: 0.38 },
    { frequency: 1046, at: 0.42, duration: 0.38 },
  ],
  bell: [
    { frequency: 880, at: 0, duration: 0.7, type: 'triangle' },
    { frequency: 1320, at: 0.08, duration: 0.7, type: 'sine' },
    { frequency: 880, at: 0.85, duration: 0.7, type: 'triangle' },
  ],
  alert: [
    { frequency: 980, at: 0, duration: 0.16, type: 'square' },
    { frequency: 980, at: 0.24, duration: 0.16, type: 'square' },
    { frequency: 980, at: 0.48, duration: 0.16, type: 'square' },
    { frequency: 1240, at: 0.74, duration: 0.28, type: 'square' },
  ],
  knock: [
    { frequency: 180, at: 0, duration: 0.12, type: 'triangle' },
    { frequency: 140, at: 0.22, duration: 0.12, type: 'triangle' },
    { frequency: 180, at: 0.5, duration: 0.12, type: 'triangle' },
    { frequency: 140, at: 0.72, duration: 0.12, type: 'triangle' },
  ],
};

function audioContextCtor() {
  return window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

let sharedContext: AudioContext | null = null;

function getAudioContext() {
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  if (!sharedContext || sharedContext.state === 'closed') sharedContext = new Ctor();
  return sharedContext;
}

function playTone(context: AudioContext, tone: Tone) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = tone.type || 'sine';
  oscillator.frequency.value = tone.frequency;
  gain.gain.setValueAtTime(0.0001, context.currentTime + tone.at);
  gain.gain.exponentialRampToValueAtTime(0.28, context.currentTime + tone.at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + tone.at + tone.duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(context.currentTime + tone.at);
  oscillator.stop(context.currentTime + tone.at + tone.duration + 0.02);
}

function wavUrlForSound(sound: Exclude<TailorCallSound, 'voice'>) {
  const sampleRate = 22050;
  const tones = SOUND_TONES[sound];
  const duration = Math.max(...tones.map((tone) => tone.at + tone.duration)) + 0.05;
  const samples = Math.floor(sampleRate * duration);
  const buffer = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) {
    const t = i / sampleRate;
    let sample = 0;
    for (const tone of tones) {
      if (t < tone.at || t > tone.at + tone.duration) continue;
      const local = t - tone.at;
      const envelope = Math.min(1, local / 0.02) * Math.max(0, 1 - local / tone.duration);
      sample += Math.sin(2 * Math.PI * tone.frequency * local) * envelope * 0.28;
    }
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  }
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

export async function unlockTailorCallAudio() {
  const context = getAudioContext();
  if (context) {
    if (context.state === 'suspended') await context.resume().catch(() => undefined);
    const buffer = context.createBuffer(1, 1, 22050);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(0);
  }
}

export async function playTailorCallSound(sound: TailorCallSound = readCachedTailorCallSound()) {
  if (sound === 'voice') return;
  const context = getAudioContext();
  if (context) {
    if (context.state === 'suspended') await context.resume().catch(() => undefined);
    if (context.state === 'running') {
      SOUND_TONES[sound].forEach((tone) => playTone(context, tone));
      return;
    }
  }
  const url = wavUrlForSound(sound);
  const audio = new Audio(url);
  audio.volume = 1;
  try {
    await audio.play();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  }
}

export function tailorCallSoundUsesVoice(sound: TailorCallSound) {
  return sound === 'voice' || sound === 'chime';
}
