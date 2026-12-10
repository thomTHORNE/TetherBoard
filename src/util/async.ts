/** Resolves after `ms` milliseconds (a plain setTimeout, as v1's `sleep`). */
export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
