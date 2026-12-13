// Measures text without laying anything out: one canvas, made on first use.
let ctx: CanvasRenderingContext2D | null | undefined;

/** The width in px of `text` set in `font` (a CSS font shorthand); 0 where canvas can't measure. */
export function textWidth(text: string, font: string): number {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return 0;
  ctx.font = font;
  return ctx.measureText(text).width;
}
