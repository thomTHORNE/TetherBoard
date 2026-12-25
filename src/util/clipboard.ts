import { sleep } from './async';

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

/**
 * Copies a picture that is still being made into a PNG; resolves whether it
 * worked, false also when the clipboard hasn't answered 3 s after the PNG is
 * ready. Call it inside the click or key itself: Safari refuses a write that
 * starts later, which is why it takes a promise.
 */
export async function copyImage(png: Promise<Blob>): Promise<boolean> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false;
  try {
    const written = navigator.clipboard
      .write([new ClipboardItem({ 'image/png': png })])
      .then(() => true);
    return await Promise.race([written, png.then(() => sleep(3000)).then(() => false)]);
  } catch {
    return false;
  }
}
