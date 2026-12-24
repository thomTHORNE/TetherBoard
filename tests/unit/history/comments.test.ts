// Undo and comments (docs/specs/comments.md section 5): commit() adds no step
// for a change of comments alone, and a snapshot is applied through
// keepComments() and clean(), as features/history's histApply does.
import { describe, expect, it } from 'vitest';
import {
  addComment,
  deleteComment,
  editComment,
  keepComments,
  reopenComments,
  resolveComments,
} from '../../../src/comments/comments';
import { clean } from '../../../src/schema/clean';
import type { Board, Card } from '../../../src/schema/types';
import { makeRng } from './helpers';
import { commit, redoStep, resetHistory, snapState, undoStep, type HistoryState } from './subject';

const card = (id: string, title = id): Record<string, unknown> => ({
  id,
  x: 0,
  y: 0,
  title,
  desc: '',
  done: false,
  tags: [],
});

/** A board and its history, driven as features/history drives them. */
function start(...cards: Record<string, unknown>[]) {
  let state: Board = clean({ cards });
  const h: HistoryState = resetHistory(snapState(state));
  const checkpoint = (): void => commit(h, snapState(state));
  const apply = (json: string): void => {
    state = clean(keepComments(JSON.parse(json) as Board, state.cards));
    h.snap = snapState(state);
  };
  const step = (move: (h: HistoryState) => string | null): boolean => {
    checkpoint();
    const json = move(h);
    if (json === null) return false;
    const keep = h.redo;
    apply(json);
    h.redo = keep;
    return true;
  };
  const find = (id: string): Card | undefined => state.cards.find((c) => c.id === id);
  const get = (id: string): Card => {
    const c = find(id);
    if (!c) throw new Error(`no card ${id}`);
    return c;
  };
  return {
    h,
    get state(): Board {
      return state;
    },
    find,
    get,
    checkpoint,
    undo: (): boolean => step(undoStep),
    redo: (): boolean => step(redoStep),
    /** A user edit and its checkpoint. */
    title(id: string, title: string): void {
      get(id).title = title;
      checkpoint();
    },
    /** A comment and the checkpoint the writer takes at once. */
    say(id: string, cid: string, text = 'text of ' + cid): void {
      addComment(get(id), { id: cid, by: 'author', text }, 100);
      checkpoint();
    },
    remove(id: string): void {
      state.cards = state.cards.filter((c) => c.id !== id);
      checkpoint();
    },
    add(id: string): void {
      state.cards.push(clean({ cards: [card(id)] }).cards[0] as Card);
      state = clean(state);
      checkpoint();
    },
    /** Comment ids of a card. */
    said: (id: string): string[] => (get(id).comments ?? []).map((k) => k.id),
  };
}

const sizes = (h: HistoryState): [number, number] => [h.undo.length, h.redo.length];

describe('commit: a change of comments alone is no undo step', () => {
  const changes: [string, (c: Card) => boolean][] = [
    ['added', (c) => addComment(c, { id: 'n', by: 'contributor', text: 'new' }, 200)],
    ['edited', (c) => editComment(c, 'a', 'edited')],
    ['deleted', (c) => deleteComment(c, 'b')],
    ['resolved', resolveComments],
  ];

  /** One undo step and one redo step around a card with two comments. */
  function prepared() {
    const app = start(card('c1', 'A'), card('c2'));
    app.say('c1', 'a');
    app.say('c1', 'b');
    app.title('c1', 'B');
    app.title('c1', 'C');
    app.undo();
    expect(sizes(app.h)).toEqual([1, 1]);
    return app;
  }

  it.each(changes)('%s: the stacks stay and only the snapshot moves on', (_name, change) => {
    const app = prepared();
    const undo = [...app.h.undo];
    const redo = [...app.h.redo];
    expect(change(app.get('c1'))).toBe(true);
    app.checkpoint();
    expect(app.h.undo).toEqual(undo);
    expect(app.h.redo).toEqual(redo);
    expect(app.h.snap).toBe(snapState(app.state));
  });

  it('reopened: the same', () => {
    const app = prepared();
    resolveComments(app.get('c1'));
    app.checkpoint();
    reopenComments(app.get('c1'));
    app.checkpoint();
    expect(sizes(app.h)).toEqual([1, 1]);
    expect(app.h.snap).toBe(snapState(app.state));
  });

  it('the first comment and the last deletion add no step either', () => {
    const app = start(card('c1'));
    app.say('c1', 'a');
    expect(sizes(app.h)).toEqual([0, 0]);
    expect(app.h.snap).toContain('"text of a"');
    deleteComment(app.get('c1'), 'a');
    app.checkpoint();
    expect(sizes(app.h)).toEqual([0, 0]);
    expect(app.h.snap).not.toContain('comments');
  });

  it('comments with another change are a step, pushing the old snapshot and clearing redo', () => {
    const app = prepared();
    const old = app.h.snap as string;
    addComment(app.get('c1'), { id: 'n', by: 'author', text: 't' }, 300);
    app.get('c2').title = 'moved on';
    app.checkpoint();
    expect(app.h.undo).toHaveLength(2);
    expect(app.h.undo.at(-1)).toBe(old);
    expect(app.h.redo).toEqual([]);
  });

  it('a card added or removed with its comments is a step', () => {
    const app = start(card('c1'), card('c2'));
    app.say('c1', 'a');
    app.remove('c1');
    expect(sizes(app.h)).toEqual([1, 0]);
  });
});

describe('undo and redo keep the comments of cards that exist', () => {
  it('undo of an older edit keeps today’s comments, and redo too', () => {
    const app = start(card('c1', 'A'));
    app.title('c1', 'B');
    app.say('c1', 'a');
    expect(app.undo()).toBe(true);
    expect(app.get('c1').title).toBe('A');
    expect(app.said('c1')).toEqual(['a']);
    expect(app.redo()).toBe(true);
    expect(app.get('c1').title).toBe('B');
    expect(app.said('c1')).toEqual(['a']);
  });

  it('one undo goes back over the edit even when the comment had no checkpoint yet', () => {
    const app = start(card('c1', 'A'));
    app.title('c1', 'B');
    addComment(app.get('c1'), { id: 'a', by: 'author', text: 't' }, 100);
    expect(app.undo()).toBe(true);
    expect(app.get('c1').title).toBe('A');
    expect(app.said('c1')).toEqual(['a']);
  });

  it('there is nothing to undo after comments alone', () => {
    const app = start(card('c1'));
    app.say('c1', 'a');
    expect(app.undo()).toBe(false);
    expect(app.said('c1')).toEqual(['a']);
  });

  it('keeps a deletion, an edit and a resolve made since', () => {
    const app = start(card('c1', 'A'));
    app.say('c1', 'a');
    app.say('c1', 'b');
    app.title('c1', 'B');
    editComment(app.get('c1'), 'a', 'edited');
    deleteComment(app.get('c1'), 'b');
    resolveComments(app.get('c1'));
    app.checkpoint();
    app.undo();
    expect(app.get('c1').title).toBe('A');
    expect(app.get('c1').comments?.map((k) => [k.id, k.text])).toEqual([['a', 'edited']]);
    expect(app.get('c1').commentsResolved).toBe(true);
  });

  it('does not bring back comments that were all deleted, nor resolved after a reopen', () => {
    const app = start(card('c1', 'A'), card('c2'));
    app.say('c1', 'a');
    app.say('c2', 'b');
    resolveComments(app.get('c2'));
    app.checkpoint();
    app.title('c1', 'B');
    deleteComment(app.get('c1'), 'a');
    reopenComments(app.get('c2'));
    app.checkpoint();
    app.undo();
    expect('comments' in app.get('c1')).toBe(false);
    expect('commentsResolved' in app.get('c2')).toBe(false);
    expect(app.said('c2')).toEqual(['b']);
  });

  it('a deleted card comes back with its latest comments', () => {
    const app = start(card('c1'), card('c2'));
    app.say('c1', 'a');
    app.title('c2', 'edit');
    app.say('c1', 'b');
    editComment(app.get('c1'), 'a', 'edited');
    resolveComments(app.get('c1'));
    app.checkpoint();
    app.remove('c1');
    expect(app.undo()).toBe(true);
    expect(app.get('c1').comments?.map((k) => k.text)).toEqual(['edited', 'text of b']);
    expect(app.get('c1').commentsResolved).toBe(true);
    // Redo deletes it again; undo brings the same comments back.
    expect(app.redo()).toBe(true);
    expect(app.find('c1')).toBeUndefined();
    expect(app.undo()).toBe(true);
    expect(app.said('c1')).toEqual(['a', 'b']);
    expect(app.get('c1').commentsResolved).toBe(true);
  });

  it('a card that redo brings back has the comments it had when undone', () => {
    const app = start(card('c1'));
    app.add('c2');
    app.say('c2', 'a');
    app.undo();
    expect(app.find('c2')).toBeUndefined();
    app.redo();
    expect(app.said('c2')).toEqual(['a']);
  });

  it('several undos and redos in a row', () => {
    const app = start(card('c1', 'v0'), card('c2'));
    app.title('c1', 'v1');
    app.say('c1', 'a');
    app.title('c1', 'v2');
    app.say('c1', 'b');
    app.title('c1', 'v3');
    app.say('c2', 'z');
    const seen = (): unknown[] => [app.get('c1').title, app.said('c1'), app.said('c2')];
    const at = (title: string): unknown[] => [title, ['a', 'b'], ['z']];
    for (const title of ['v2', 'v1', 'v0']) {
      expect(app.undo()).toBe(true);
      expect(seen()).toEqual(at(title));
    }
    expect(app.undo()).toBe(false);
    for (const title of ['v1', 'v2']) {
      expect(app.redo()).toBe(true);
      expect(seen()).toEqual(at(title));
    }
    // A comment in the middle of the stack keeps the redo entry.
    app.say('c1', 'c');
    expect(app.redo()).toBe(true);
    expect(seen()).toEqual(['v3', ['a', 'b', 'c'], ['z']]);
    expect(app.redo()).toBe(false);
  });

  it('keeps comments on cards with ids such as __proto__ and constructor', () => {
    const app = start(card('__proto__', 'A'), card('constructor', 'A'));
    app.title('constructor', 'B');
    app.say('__proto__', 'a');
    app.say('constructor', 'b');
    app.undo();
    expect(app.get('constructor').title).toBe('A');
    expect(app.said('__proto__')).toEqual(['a']);
    expect(app.said('constructor')).toEqual(['b']);
  });
});

describe('property: undo and redo never change the comments of a card that exists', () => {
  it('over random edits, comments, undos and redos', () => {
    const rng = makeRng(0x24a5);
    const keys = (c: Card): string => JSON.stringify([c.comments, c.commentsResolved]);
    let compared = 0;
    for (let run = 0; run < 60; run++) {
      const app = start(card('c1'), card('c2'));
      let next = 0;
      for (let i = 0; i < 30; i++) {
        const label = `run ${run}, step ${i}`;
        const roll = rng.int(10);
        const c = app.state.cards.length ? rng.pick(app.state.cards) : undefined;
        if (roll < 2 || !c) app.add('n' + next++);
        else if (roll < 3) app.title(c.id, 't' + next++);
        else if (roll < 4) app.remove(c.id);
        else if (roll < 7) {
          const before = sizes(app.h);
          const first = c.comments?.[0]?.id;
          if (first && rng.chance(0.3)) deleteComment(c, first);
          else if (first && rng.chance(0.3)) resolveComments(c);
          else addComment(c, { id: 'k' + next++, by: 'author', text: 't' }, i);
          app.checkpoint();
          expect(sizes(app.h), label).toEqual(before);
        } else {
          const now = new Map(app.state.cards.map((x) => [x.id, keys(x)]));
          if (roll < 9) app.undo();
          else app.redo();
          for (const x of app.state.cards) {
            if (!now.has(x.id)) continue;
            compared++;
            expect(keys(x), label).toBe(now.get(x.id));
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(200);
  });
});
