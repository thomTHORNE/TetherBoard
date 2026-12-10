// The desktop capability: the dock icon inside the desktop app, and the
// "Install app" / "Open app" button (#install-app) in a browser that can
// install it (docs/architecture/modules.md §5.16). Calls no other feature.
import type { Desktop, DesktopInstallState } from '../../types/claude';
import { query } from '../../util/dom';

/** Draws the 256 px app icon and returns it as a PNG data URL. */
export function drawAppIcon(): string {
  const s = 256,
    c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  // v1 used the context unchecked and threw on its first use; nothing runs in between.
  if (!g) throw new TypeError('No 2d canvas context');
  const rr = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };
  rr(8, 8, 240, 240, 56);
  g.fillStyle = '#14171c';
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = '#272c34';
  g.stroke();
  g.lineWidth = 12;
  g.lineCap = 'round';
  g.strokeStyle = '#2783de';
  g.beginPath();
  g.moveTo(128, 90);
  g.bezierCurveTo(168, 90, 168, 166, 140, 166);
  g.stroke();
  rr(48, 56, 96, 68, 16);
  g.fillStyle = '#171a1f';
  g.fill();
  g.lineWidth = 10;
  g.strokeStyle = '#2783de';
  g.stroke();
  rr(112, 136, 96, 68, 16);
  g.fillStyle = '#171a1f';
  g.fill();
  g.strokeStyle = '#8a919c';
  g.stroke();
  g.beginPath();
  g.arc(144, 90, 11, 0, Math.PI * 2);
  g.fillStyle = '#2783de';
  g.fill();
  return c.toDataURL('image/png');
}

/**
 * Inside the desktop app, sets the dock icon; in a browser that can install
 * the app, offers #install-app. `main.ts` starts it at load without awaiting it,
 * so `use('desktop')` is asked before the other capabilities.
 */
export async function setupDesktop(): Promise<void> {
  if (!(window.claude && typeof window.claude.use === 'function')) return;
  let found: Desktop | null = null;
  try {
    found = await window.claude.use('desktop');
  } catch {
    return;
  }
  if (!found) return;
  const desktop = found;
  if (desktop.window) {
    if (desktop.app && desktop.app.dock) desktop.app.dock.setIcon(drawAppIcon()).catch(() => {});
    return;
  }
  if (!desktop.install) return;
  const btn = query('#install-app', HTMLButtonElement),
    label = btn.querySelector('span');
  // v1-quirk: v1 re-reads desktop.install (and install.open) on every call
  // instead of keeping the one it checked, and uses the label unchecked; the
  // non-null assertions keep those reads, and the TypeError v1 would throw if
  // either went missing, unchanged.
  const offer = (st: DesktopInstallState) => {
    // v1-quirk: 'opened' and 'cancelled' leave the button as it is (still
    // "Install app" after a cancelled request, still "Open app" after opening).
    if (st === 'opened' || st === 'cancelled') return;
    const canOpen = st === 'installed' && typeof desktop.install!.open === 'function';
    if (canOpen || st === 'available') {
      label!.textContent = canOpen ? 'Open app' : 'Install app';
      btn.title = canOpen
        ? 'Open Tether in its own window'
        : 'Install Tether as an app on this computer';
      btn.dataset.mode = canOpen ? 'open' : 'install';
      btn.hidden = false;
    } else btn.hidden = true;
  };
  btn.addEventListener('click', () => {
    // 'open' is set only while install.open was a function.
    const call =
      btn.dataset.mode === 'open' ? desktop.install!.open!() : desktop.install!.request();
    call
      .then((res) => {
        // v1-quirk: a request resolving 'installed' asks state() again rather
        // than trusting it, so the button becomes "Open app" only if open exists.
        if (res === 'installed') return desktop.install!.state().then(offer);
        offer(res);
      })
      .catch(() => {});
  });
  try {
    offer(await desktop.install.state());
  } catch {
    // v1 swallows a failed state(): the button stays hidden.
  }
}
