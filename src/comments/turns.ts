// How a conversation reads (docs/proposals/card-comments.md section 2): name
// and time once per turn, and a line where the day changes. Pure; days and
// times are the viewer's own.
import type { Comment } from '../schema/types';

export interface Turn {
  by: Comment['by'];
  /** "10:02", or empty when the time is unknown. */
  time: string;
  /** The day, on the first turn of each; null for today and when the time is unknown. */
  day: string | null;
  comments: Comment[];
}

// Written out, so they read the same in every browser.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

const two = (n: number): string => String(n).padStart(2, '0');

const dayKey = (at: number): string => {
  const d = new Date(at);
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
};

export function timeText(at: number): string {
  const d = new Date(at);
  return at > 0 && !Number.isNaN(d.getTime()) ? two(d.getHours()) + ':' + two(d.getMinutes()) : '';
}

function dayText(at: number, now: number): string {
  const d = new Date(at),
    today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(at) === dayKey(yesterday.getTime())) return 'Yesterday';
  const year = d.getFullYear() === today.getFullYear() ? '' : ' ' + d.getFullYear();
  return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + year;
}

export function turnsOf(comments: readonly Comment[], now: number): Turn[] {
  const out: Turn[] = [];
  // Before the first comment the reader is in today, so a conversation of today has no line.
  let day = dayKey(now);
  let last: Turn | undefined;
  for (const c of comments) {
    const time = timeText(c.at);
    const key = time ? dayKey(c.at) : day;
    if (last && last.by === c.by && key === day) {
      last.comments.push(c);
      continue;
    }
    const today = key === dayKey(now);
    last = {
      by: c.by,
      time,
      day: key === day ? null : today ? 'Today' : dayText(c.at, now),
      comments: [c],
    };
    out.push(last);
    day = key;
  }
  return out;
}
