// Optional layout for the v1 sandbox. happy-dom computes no layout: every
// size and position is 0. A test that needs sizes (Tidy, fitAll, rectOf, link
// routing) gives the oracle a function from element to box, and the layout
// properties v1 reads answer from it.
//
// happy-dom's element classes are shared by every window in the process
// (Vitest's own environment window included), so the prototypes are patched
// once and look up the box function by the element's document. Elements of
// any other document, and elements the function returns null for, keep
// happy-dom's own answer.

import type { Element as DomElement, Window } from 'happy-dom';

/** One element's box, in CSS pixels. `left`/`top` are viewport coordinates
 * (getBoundingClientRect); `offsetLeft`/`offsetTop` are relative to the
 * offset parent. Missing fields are 0; `scrollHeight` defaults to `height`. */
export type LayoutBox = {
  width: number;
  height: number;
  left?: number;
  top?: number;
  offsetLeft?: number;
  offsetTop?: number;
  scrollHeight?: number;
};

/** Gives an element its box, or null to keep happy-dom's (zero) layout. */
export type LayoutFn = (element: DomElement) => LayoutBox | null | undefined;

const boxFns = new WeakMap<object, LayoutFn>();
const PATCHED = Symbol.for('tetherboard.v1-oracle.layout');

const boxOf = (el: unknown): LayoutBox | null => {
  const doc = (el as { ownerDocument?: object | null }).ownerDocument;
  const fn = doc ? boxFns.get(doc) : undefined;
  return fn ? (fn(el as DomElement) ?? null) : null;
};

type Getter = (this: unknown) => unknown;

function patchGetter(proto: object, name: string, value: (box: LayoutBox) => number): void {
  const desc = Object.getOwnPropertyDescriptor(proto, name);
  const original = desc?.get as Getter | undefined;
  if (!desc || !original) throw new Error(`v1-oracle layout: no ${name} getter to patch`);
  Object.defineProperty(proto, name, {
    ...desc,
    get(this: unknown) {
      const box = boxOf(this);
      return box ? value(box) : original.call(this);
    },
  });
}

function patchPrototypes(window: Window): void {
  const elementProto = window.Element.prototype as unknown as Record<PropertyKey, unknown>;
  if (elementProto[PATCHED]) return;
  elementProto[PATCHED] = true;

  const originalRect = elementProto.getBoundingClientRect as (this: unknown) => unknown;
  elementProto.getBoundingClientRect = function (this: DomElement) {
    const box = boxOf(this);
    if (!box) return originalRect.call(this);
    const view = this.ownerDocument.defaultView as unknown as Window;
    return new view.DOMRect(box.left ?? 0, box.top ?? 0, box.width, box.height);
  };
  patchGetter(elementProto, 'scrollHeight', (b) => Math.round(b.scrollHeight ?? b.height));

  const htmlProto = window.HTMLElement.prototype;
  patchGetter(htmlProto, 'offsetWidth', (b) => Math.round(b.width));
  patchGetter(htmlProto, 'offsetHeight', (b) => Math.round(b.height));
  patchGetter(htmlProto, 'clientWidth', (b) => Math.round(b.width));
  patchGetter(htmlProto, 'clientHeight', (b) => Math.round(b.height));
  patchGetter(htmlProto, 'offsetLeft', (b) => Math.round(b.offsetLeft ?? 0));
  patchGetter(htmlProto, 'offsetTop', (b) => Math.round(b.offsetTop ?? 0));
}

/** Makes `window`'s elements answer layout queries from `fn`. */
export function installLayout(window: Window, fn: LayoutFn): void {
  patchPrototypes(window);
  boxFns.set(window.document, fn);
}
