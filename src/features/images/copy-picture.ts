// Copying an image card's picture to the clipboard, and saving it as a file
// where the clipboard refuses (docs/proposals/duplicate-and-copy-image.md
// section 2). Only reads the board, so it works locked and view-only.
import type { Card } from '../../schema/types';
import { IMG_KEY } from '../../schema/keys';
import { store } from '../../store/store';
import { copyImage } from '../../util/clipboard';
import { query } from '../../util/dom';
import { lsGet } from '../../util/storage';
import { hideToast, showToast } from '../shell/shell';
import { assetUrl, dataUrlToBlob } from './images';

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

/** What the toast's Save picture saves. Fetched already, so the save starts inside the click. */
let offered: { filename: string; data: Blob } | null = null;

/** The picture as it is stored. Throws when it is gone. */
async function storedPicture(asset: string): Promise<Blob> {
  if (asset.startsWith('local:')) {
    const data = lsGet(IMG_KEY + asset.slice(6));
    if (!data) throw new Error('No stored image');
    return dataUrlToBlob(data);
  }
  const r = await fetch(assetUrl(asset));
  if (!r.ok) throw new Error('No stored image');
  return r.blob();
}

/** PNG is the one picture type every browser's clipboard takes. */
async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')?.drawImage(bmp, 0, 0);
  bmp.close();
  const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!png) throw new Error('No PNG');
  return png;
}

/** Copies the card's picture, without its pins, and says how it went in a toast. */
export async function copyPicture(card: Card): Promise<void> {
  if (!card.image) return;
  const filename = 'card-' + card.num;
  const stored = storedPicture(card.image.asset);
  // Not awaited first: the clipboard write has to start inside the click.
  const copied = copyImage(stored.then(toPng));
  let data: Blob;
  try {
    data = await stored;
  } catch {
    showToast('That picture couldn\u2019t be read.', false);
    return;
  }
  if (await copied) {
    showToast('Picture copied', false);
    return;
  }
  offered = { filename: filename + '.' + (EXT[data.type] ?? 'png'), data };
  // Inside Claude without the downloads capability a download link does nothing.
  const canSave = !!store.downloadsCap || !window.claude;
  showToast('Copying pictures is blocked here.', false, canSave);
}

async function savePicture(): Promise<void> {
  if (!offered) return;
  const file = offered;
  offered = null;
  hideToast();
  if (store.downloadsCap) {
    try {
      await store.downloadsCap.save(file);
    } catch (err) {
      const code: unknown = err && (err as { code?: unknown }).code;
      if (code === 'declined') return;
      showToast(
        code === 'rate_limited'
          ? 'Another save is open. Try again in a moment.'
          : 'Saving isn\u2019t available in this view.',
        false,
      );
    }
    return;
  }
  const url = URL.createObjectURL(file.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Registers the toast's Save picture. */
export function initCopyPicture(): void {
  query('#toast-save', HTMLButtonElement).addEventListener('click', () => void savePicture());
}
