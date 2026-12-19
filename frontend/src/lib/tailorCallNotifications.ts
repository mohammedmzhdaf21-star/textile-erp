export async function closeTailorCallNotifications() {
  if (!navigator.serviceWorker) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const notes = await registration.getNotifications();
    notes.forEach((note) => {
      if (String(note.tag || '').startsWith('tailor-call-')) note.close();
    });
  } catch {
    // A phone that cannot list notifications still stops ringing after the answer.
  }
}
