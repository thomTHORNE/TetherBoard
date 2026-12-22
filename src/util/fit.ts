/**
 * How many of a line's items to show before the rest fold into "+N": all of
 * them if they fit in `room`, else as many as leave room for the "+N". Always
 * at least the first, which the line then has to shrink.
 */
export function fitCount(
  widths: readonly number[],
  gap: number,
  room: number,
  more: number,
): number {
  let end = -gap;
  let folded = 0;
  widths.forEach((w, i) => {
    end += gap + w;
    if (end + gap + more <= room) folded = i + 1;
  });
  return end <= room ? widths.length : Math.max(1, folded);
}
