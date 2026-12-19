const HEARD_KEY = 'textile-erp-tailor-call-heard';

let sharedContext: AudioContext | null = null;
let unlocked = false;

function heardIds(): Set<string> {
  try {
    const raw = sessionStorage.getItem(HEARD_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function remember(id: string) {
  const ids = heardIds();
  ids.add(id);
  const next = [...ids].slice(-30);
  sessionStorage.setItem(HEARD_KEY, JSON.stringify(next));
}

export function wasTailorCallHeard(id: string) {
  return heardIds().has(id);
}

function audioContextCtor() {
  return window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function getAudioContext() {
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  if (!sharedContext || sharedContext.state === 'closed') {
    sharedContext = new Ctor();
  }
  return sharedContext;
}

function beep(context: AudioContext, frequency: number, at: number) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, context.currentTime + at);
  gain.gain.exponentialRampToValueAtTime(0.28, context.currentTime + at + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + at + 0.38);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(context.currentTime + at);
  oscillator.stop(context.currentTime + at + 0.4);
}

function wavChimeUrl() {
  const sampleRate = 22050;
  const duration = 0.9;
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
    const freq = t < 0.42 ? 784 : 1046;
    const envelope = t < 0.4 || (t > 0.42 && t < 0.82) ? 0.35 : 0;
    const sample = Math.sin(2 * Math.PI * freq * t) * envelope;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  }
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

async function playHtmlChime() {
  const url = wavChimeUrl();
  const audio = new Audio(url);
  audio.volume = 1;
  try {
    await audio.play();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

export async function unlockTailorCallSound() {
  const context = getAudioContext();
  if (context) {
    if (context.state === 'suspended') await context.resume();
    const buffer = context.createBuffer(1, 1, 22050);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(0);
  }
  try {
    await playHtmlChime();
  } catch {
    // A later call can try the speaker again.
  }
  unlocked = true;
}

export async function playTailorCallChime() {
  const context = getAudioContext();
  if (context) {
    if (context.state === 'suspended') await context.resume().catch(() => undefined);
    if (context.state === 'running') {
      beep(context, 784, 0);
      beep(context, 1046, 0.42);
      return;
    }
  }
  await playHtmlChime();
}

function speak(text: string, language: string) {
  if (!window.speechSynthesis || !text) return;
  const say = () => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'ckb' ? 'ar' : 'en-US';
    utterance.rate = 0.86;
    window.speechSynthesis.speak(utterance);
  };
  window.speechSynthesis.cancel();
  say();
  window.setTimeout(say, 2400);
}

export function announceTailorCall(id: string, speech: string, language: string) {
  if (wasTailorCallHeard(id)) return;
  remember(id);
  try {
    void playTailorCallChime();
    speak(speech, language);
  } catch {
    // The call is already saved. A missing speaker must not undo it.
  }
}

export function tailorCallSoundUnlocked() {
  return unlocked;
}
