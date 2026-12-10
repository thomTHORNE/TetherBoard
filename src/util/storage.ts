// localStorage that never throws. Storage can be unavailable (a sandboxed
// frame, privacy settings) or full; v1 treated a failed read as "nothing
// stored" and ignored a failed write.

export function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // v1-quirk: a full quota is swallowed here, so local mode still reports
    // "Saved in this browser" for a board that was not written (modules.md section 8, bug 4).
  }
}

export function lsRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to do: the key stays, as in v1.
  }
}
