// A new job being typed survives the phone closing the tab. Kept per account, dropped after a week.
const PREFIX = 'heatwave:new-job-draft:';
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export function saveDraft(userId: string | undefined, draft: object) {
  if (!userId) return;
  try {
    localStorage.setItem(PREFIX + userId, JSON.stringify({ savedAt: Date.now(), draft }));
  } catch {
    // Storage full or blocked: the form still works, it just won't be remembered.
  }
}

export function loadDraft<T>(userId: string | undefined): T | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(PREFIX + userId);
    if (!raw) return null;
    const { savedAt, draft } = JSON.parse(raw);
    if (!draft || Date.now() - savedAt > MAX_AGE) {
      localStorage.removeItem(PREFIX + userId);
      return null;
    }
    return draft as T;
  } catch {
    localStorage.removeItem(PREFIX + userId);
    return null;
  }
}

export function clearDraft(userId: string | undefined) {
  if (userId) localStorage.removeItem(PREFIX + userId);
}

/** Signing out on purpose removes every unsaved draft from this device. */
export function clearAllDrafts() {
  Object.keys(localStorage)
    .filter((key) => key.startsWith(PREFIX))
    .forEach((key) => localStorage.removeItem(key));
}
