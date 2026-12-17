const HEARD_KEY = 'textile-erp-tailor-call-heard';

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

function playChime() {
  const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return;
  const context = new AudioContextCtor();
  const beep = (frequency: number, at: number) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, context.currentTime + at);
    gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + at + 0.38);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(context.currentTime + at);
    oscillator.stop(context.currentTime + at + 0.4);
  };
  beep(784, 0);
  beep(1046, 0.42);
  window.setTimeout(() => void context.close(), 1400);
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
    playChime();
    speak(speech, language);
  } catch {
    // The call is already saved. A missing speaker must not undo it.
  }
}
