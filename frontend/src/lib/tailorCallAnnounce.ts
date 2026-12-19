import {
  fetchTailorCallSound,
  playTailorCallSound,
  readCachedTailorCallSound,
  tailorCallSoundUsesVoice,
  unlockTailorCallAudio,
} from './tailorCallSound';

const HEARD_KEY = 'textile-erp-tailor-call-heard';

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

export async function unlockTailorCallSound() {
  await unlockTailorCallAudio();
  unlocked = true;
}

export async function playTailorCallChime() {
  try {
    await fetchTailorCallSound();
  } catch {
    // Offline playback uses the last saved shop sound.
  }
  const sound = readCachedTailorCallSound();
  await playTailorCallSound(sound);
  return sound;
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
    void playTailorCallChime().then((sound) => {
      if (tailorCallSoundUsesVoice(sound)) speak(speech, language);
    });
  } catch {
    // The call is already saved. A missing speaker must not undo it.
  }
}

export function tailorCallSoundUnlocked() {
  return unlocked;
}
