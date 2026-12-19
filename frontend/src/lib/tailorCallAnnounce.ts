import {
  fetchTailorCallSound,
  playTailorCallSound,
  readCachedTailorCallSound,
  tailorCallSoundUsesVoice,
  unlockTailorCallAudio,
} from './tailorCallSound';

const ANSWERED_KEY = 'textile-erp-tailor-call-answered';
const RING_EVERY_MS = 2800;

let unlocked = false;
let ringingId: string | null = null;
let ringTimer: number | null = null;
let ringSpeech = '';
let ringLanguage = 'en';

function answeredIds(): Set<string> {
  try {
    const raw = sessionStorage.getItem(ANSWERED_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function rememberAnswered(id: string) {
  const ids = answeredIds();
  ids.add(id);
  sessionStorage.setItem(ANSWERED_KEY, JSON.stringify([...ids].slice(-30)));
}

export function wasTailorCallAnswered(id: string) {
  return answeredIds().has(id);
}

export function wasTailorCallHeard(id: string) {
  return wasTailorCallAnswered(id) || ringingId === id;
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
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language === 'ckb' ? 'ar' : 'en-US';
  utterance.rate = 0.86;
  window.speechSynthesis.speak(utterance);
}

function vibrateRing() {
  try {
    navigator.vibrate?.([500, 180, 500, 180, 500, 700]);
  } catch {
    // Some phones ignore vibration from the shop page.
  }
}

async function ringOnce() {
  vibrateRing();
  try {
    const sound = await playTailorCallChime();
    if (tailorCallSoundUsesVoice(sound)) speak(ringSpeech, ringLanguage);
  } catch {
    // A missing speaker must not hide the incoming call.
  }
}

export function startTailorCallRing(id: string, speech: string, language: string) {
  if (wasTailorCallAnswered(id)) return;
  if (ringingId === id) return;
  stopTailorCallRing();
  ringingId = id;
  ringSpeech = speech;
  ringLanguage = language;
  void ringOnce();
  ringTimer = window.setInterval(() => {
    if (ringingId !== id) return;
    void ringOnce();
  }, RING_EVERY_MS);
}

export function stopTailorCallRing() {
  ringingId = null;
  if (ringTimer != null) {
    window.clearInterval(ringTimer);
    ringTimer = null;
  }
  window.speechSynthesis?.cancel();
  try {
    navigator.vibrate?.(0);
  } catch {
    // Ignore phones that cannot stop vibration.
  }
}

export function answerTailorCall(id: string) {
  rememberAnswered(id);
  if (ringingId === id) stopTailorCallRing();
}

export function announceTailorCall(id: string, speech: string, language: string) {
  startTailorCallRing(id, speech, language);
}

export function tailorCallSoundUnlocked() {
  return unlocked;
}

export function ringingTailorCallId() {
  return ringingId;
}
