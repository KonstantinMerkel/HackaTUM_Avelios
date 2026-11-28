const KEY_PREFIX = "voice-upload-notice:";

/**
 * Carries a non-blocking voice upload warning across the navigation from the
 * voice screen to the feedback page. sessionStorage is per tab and survives a
 * reload, so the warning is not lost when the page remounts.
 */
export function setVoiceUploadNotice(sessionId: string, message: string): void {
  try {
    window.sessionStorage.setItem(`${KEY_PREFIX}${sessionId}`, message);
  } catch {
    // Storage can be disabled; the voice screen still shows the notice.
  }
}

export function getVoiceUploadNotice(sessionId: string): string | null {
  try {
    return window.sessionStorage.getItem(`${KEY_PREFIX}${sessionId}`);
  } catch {
    return null;
  }
}

export function clearVoiceUploadNotice(sessionId: string): void {
  try {
    window.sessionStorage.removeItem(`${KEY_PREFIX}${sessionId}`);
  } catch {
    // Ignore storage failures.
  }
}
