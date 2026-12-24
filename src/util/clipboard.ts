/**
 * Copies `text`, then calls `done` once with whether it worked. Tries the
 * synchronous copy command first; if that is refused, the async clipboard,
 * reporting the copy as blocked if it fails or hasn't settled after 800 ms.
 */
export function copyText(text: string, done: (ok: boolean) => void): void {
  const t = document.createElement('textarea');
  t.value = text;
  t.style.position = 'fixed';
  t.style.opacity = '0';
  document.body.appendChild(t);
  t.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  t.remove();
  if (ok) {
    done(true);
    return;
  }
  if (!navigator.clipboard || !navigator.clipboard.writeText) {
    done(false);
    return;
  }
  let settled = false;
  const late = setTimeout(() => {
    if (!settled) done(false);
  }, 800);
  const settle = (worked: boolean): void => {
    settled = true;
    clearTimeout(late);
    done(worked);
  };
  navigator.clipboard.writeText(text).then(
    () => settle(true),
    () => settle(false),
  );
}
