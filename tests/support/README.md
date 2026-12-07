# Test support

Two pieces every other test builds on:

- **`fake-claude/`**: a fake `window.claude` that follows the platform contract in `docs/runtime/`. It runs in Vitest and in a Playwright page.
- **`v1-oracle/`**: loads the live `reference/v1.html` into a fresh happy-dom window and gives tests v1's top-level functions and state, for differential tests.

The app-facing types live in `src/types/claude.d.ts`. The fake's config and control types are in `fake-claude/types.ts`.

## The fake Claude runtime

One implementation, `fake-claude/runtime.ts`. Playwright serializes it into the page (`init-script.ts`), and Vitest calls it directly. It must stay self-contained (see the header of `runtime.ts`).

**What it reproduces** (from `docs/runtime/`):

- `use(name)` always answers in a later task. Per capability it can resolve the namespace (`'available'`), `null`, or `null` after 10 s (`'unanswered'`). By default `db`, `assets` and `downloads` are available and `desktop` is absent. `useDelayMs` delays the answers, either as one number or per capability (`{ assets: 500 }`).
- `db.collection(path)` supports `.doc(id).set(body)`, `.doc(id).delete()` and `.onSnapshot(next, error)`:
  - The first snapshot comes from the cache (`fromCache: true`): by default a copy of the store, or configurable as `'empty'`, `'none'`, or a stale copy. The confirmed snapshot follows on its own (`confirm: 'auto'`), when the test calls `confirm()` (`'manual'`), or never (`'never'`, a store that can't be reached).
  - The page's own writes show at once with `hasPendingWrites: true`, then are confirmed. Writes can be delayed (`writeDelayMs`) or held and released (`writes: 'hold'`, `releaseWrites()`). While the store is unreachable (`confirm: 'never'`), writes stay pending and their promises stay unresolved until `confirm()` makes it reachable.
  - Snapshots, their `docs` and `data()` bodies are deep-frozen, and an unchanged document keeps the same object across deliveries.
  - Documents are ordered by id, and `docChanges()` is provided.
  - Path grammar errors throw `TypeError`. A body that is not an object, is over 256 KiB, or is nested over 32 levels rejects with `invalid_argument`. The 65th listener fails with `resource_exhausted`.
- Errors:
  - `failNext({op, code, ...})` fails upcoming calls on any capability. db operations take only the platform's codes (`DbErrorCode`, plus `queue_overflow`); the other capabilities take any string.
  - For db writes, a failure can hit at call time (`at: 'call'`) or at commit (`at: 'commit'`, after which the page's view rolls back). A commit failure is matched when the write commits, so it also hits a write that is already held.
  - `failListeners(code)` sends one terminal error to every live listener.
  - `revoke()` makes `revoked` terminal: listeners end, and unconfirmed and later calls fail.
- `assets` (upload, list, delete, served at `/_blob/<id>`), `downloads.save` (recorded) and `desktop` (`{kind: 'browser'}` or `{kind: 'app'}`, both recorded).
- "Another viewer": `remoteSet(path, body)` and `remoteDelete(path)`. To read what the page wrote:
  - `serverDocs(collection)` and `serverDoc(path)`;
  - `writes()`: every write with its status, plus an `overlapped` flag when the page didn't await the previous write;
  - `deliveries()`: every snapshot and error the page got.
- Page loads: the store and the assets survive reloads within one Playwright page, as the platform's store does. A returning page first gets what it last saw as a `fromCache: true` snapshot, then the confirmed one. See Playwright below.

**Assumptions.** Where the docs are silent, the fake makes a choice, marked `// assumption:` in `runtime.ts`:

- **Commit order** (`db.confirmOrder`). When the page's own write commits, by default the `set()` promise resolves first and the confirmed snapshot follows in a later task (`'resolve-first'`). `'snapshot-first'` reverses that. v1 behaves differently under the two orders (with `'snapshot-first'` it takes its own write for a remote change), so each test can pick one in its config.
- **Unreachable store**: writes show as pending and don't commit or resolve until the store is reachable (Firestore-like).
- **Errors** are plain frozen `{code, message}` objects, for every capability.
- **Own writes** appear in a microtask after the call. A write that fails at commit is rolled back from the page's view.
- **Bodies** are normalized as JSON (`undefined` members dropped, `NaN` turned into `null`).
- **Metadata-only changes**: a document whose metadata changes (pending to confirmed, cache to store) gets a new snapshot object reported as `modified`. Its `data()` body stays the same object.
- **Callback exceptions**: an exception thrown by a listener's `next` is reported through `reportError`, and the listener stays alive.
- **After `revoke()`**: later calls fail with `revoked`, unconfirmed writes fail with `revoked`, and a new listener gets a terminal `revoked`.
- **Test-side calls** (`remoteSet`, `remoteDelete`, `confirm`, `releaseWrites`, `failListeners`, `revoke`) deliver to the page synchronously, inside the call. The platform delivers in a later task, but the page is never on the stack when a test calls in.
- **`use()` order**: with equal delays, `use()` answers in call order.
- **After a reload**, the cache holds what the page last saw of the store.
- **Assets**: `url` is `"/_blob/" + id`, ids are `asset-1`, `asset-2`, ... (continuing across reloads), the shape of `usage` is a guess, deleting an unknown id resolves, and the 20 MiB cap isn't enforced.
- **`downloads.save`** resolves `undefined`. **Desktop**: the install state values come from v1, and a `request()` that resolves `'installed'` makes later `state()` calls return `'installed'`.

### Vitest

```ts
import { createFakeClaude } from '../support/fake-claude';

const { claude, control } = createFakeClaude({ db: { docs: { 'boards/b1': { name: 'A' } } } });
const db = await claude!.use('db');
db!.collection('boards').onSnapshot((snap) => { /* cached first, then confirmed */ });
await control.settle();                       // let scheduled deliveries run
control.remoteSet('boards/b1', { name: 'B' }); // another viewer; delivered before it returns
```

Timers come from the `env` argument (default: the test's global scope), so `vi.useFakeTimers()` controls them. To carry the store across "page loads" in Vitest, give successive runtimes the same `env.storage` (see the `page loads` self-tests).

To use the fake with the v1 oracle, pass `fake: config` to `loadV1Oracle` instead. The oracle builds the fake on the sandbox's clock, so `v1.fake.settle()` throws: use `v1.advance(ms)`.

### Playwright

```ts
import { installFakeClaude } from '../support/fake-claude/playwright';

test('saves to the db', async ({ page }) => {
  const fake = await installFakeClaude(page, { db: { writes: 'hold' } }); // before goto
  await page.goto('');
  await page.locator('#new-card').click();
  await expect.poll(async () => (await fake.writes()).length).toBe(1);
  await fake.releaseWrites();
  expect(Object.keys(await fake.serverDocs('boards'))).toHaveLength(1);
});
```

- `installFakeClaude(page, config)` adds an init script, so `window.claude` exists before v1's (or dist's) script runs. It also routes `/_blob/<id>` to the fake's assets. The returned handle has every control method, typed and async. Its state lives in the page, under the non-enumerable global `__fakeClaude`.
- **Reloads**: `page.reload()` and `page.goto(...)` keep the store and the assets. The fake saves them in the page's sessionStorage under `__fakeClaude:state` (v1 never uses sessionStorage), so a reload is a returning viewer: its cached snapshot shows what the page last saw, then the confirmed snapshot follows.
  - Everything else starts afresh with each load, from the same config: the logs (`writes()`, `deliveries()`, `useCalls()`), queued failures and held writes. Writes still unconfirmed when the page unloads are lost, as on the platform.
  - `persistAcrossLoads: false` makes every load start from the config.
- Local mode: `installFakeClaude(page, { absent: true })` installs nothing, so the page has no `window.claude`.
- Time: `page.clock.install()` drives the fake's timers too (for example `confirm: 'never'` plus `page.clock.runFor(10_000)` for v1's loading note). `settle()` doesn't work under a fake clock: advance the clock instead.

The in-browser self-checks are in `fake-claude/__tests__/in-page.spec.ts`. They need a build first:

```
npm run build && npx playwright test -c tests/support/playwright.config.ts
```

## The v1 oracle

`loadV1Oracle(options)` reads `reference/v1.html` at test time and finds v1's IIFE and its top-level bindings with the TypeScript parser, so no line numbers are involved. It runs the script, unchanged except for one inserted statement, in a new happy-dom window holding v1's own markup. That statement exposes a direct `eval` inside v1's closure.

- `v1.fn.<name>(...)` calls any top-level function or arrow-function constant. Unknown names throw.
- `v1.get(name)` reads any top-level binding. `v1.set(name, value)` assigns a top-level `let` (v1's state: `state`, `view`, `multi`, `boards`, `mode`, ...).
- `v1.names` lists `functions`, `state` and `constants`.
- Every call gives a fresh, isolated instance: its own window, DOM, localStorage, clock, `crypto`, `Math.random` and fake. Call `close()` in `afterEach`.
- Local mode by default (no `window.claude`). Pass `fake: FakeClaudeConfig` to boot in db mode, then use `v1.fake` to control it. `v1.fake.settle()` throws; use `v1.advance(ms)`.
- **Time is manual.** `v1.advance(ms)` runs due timers and `requestAnimationFrame` callbacks in order, and moves `performance.now()` with them. `Date.now()` starts at `epoch` (default 2026-01-01Z), and `Date()` without `new` returns a string, as in browsers. `loadV1Oracle` resolves after `advance(0)`, so boot has settled. It throws if v1 reported errors while booting.
- **Randomness is repeatable.**
  - `ids: 'sequential'` (default): `crypto.randomUUID` counts up, so v1's ids are `0000000100`, `0000000200`, ...
  - `ids: 'random'`: real UUIDs.
  - `ids: 'no-uuid'`: crypto has no `randomUUID`, so v1's `uid()` takes its `Math.random` fallback.
  - `Math.random` is seeded (`random: 1` by default, or `'native'`). v1 uses it in that fallback and for its 1.5–3 s save-retry delay.
- `localStorage` and `url` (for example `#b-<id>`) set the scene before boot.
- **Layout.** happy-dom has no layout: by default every `getBoundingClientRect()`, `offsetWidth`/`offsetHeight`/`offsetLeft`/`offsetTop`, `clientWidth`/`clientHeight` and `scrollHeight` is 0. Code that measures (Tidy, `fitAll`, `rectOf`, link routing, the initial view) then sees zero-size elements, not what a browser shows.
  - Pass `layout: (el) => box | null` to size the elements a test cares about. `box` is `{ width, height, left?, top?, offsetLeft?, offsetTop?, scrollHeight? }`; `left`/`top` are viewport coordinates for `getBoundingClientRect`. `client*` equals `offset*` (no borders or scrollbars), and an element the function returns `null` for keeps the zero layout.
  - `viewport: { width, height }` sets `innerWidth`/`innerHeight` (default 1280 × 720).
  - The hook is per sandbox: it never affects another oracle or the test's own window. Anything that depends on real CSS layout still belongs in Playwright.
- Realms: v1's values come from the sandbox's realm. `toEqual` accepts v1's plain objects and arrays, but compare its `Map` and `Set` through `v1.toTestRealm(value)`. For v1 code that checks `instanceof`, pass inputs through `v1.toV1Realm(value)`.
- v1 runs as the classic, non-strict script it was. Writes to frozen db data fail silently here. Strict mode (dist) is exercised by the Playwright scenarios.

```ts
import { afterEach, expect, it } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../support/v1-oracle';

let v1: V1Oracle;
afterEach(() => v1.close());

it('clean matches v1', async () => {
  v1 = await loadV1Oracle();
  const input = { cards: [{ id: 'a', title: 7 }] };
  expect(clean(input)).toEqual(v1.fn.clean(input)); // `clean`: the new module under test
});

it('rectOf with sized cards', async () => {
  v1 = await loadV1Oracle({
    layout: (el) => (el.classList.contains('card') ? { width: 264, height: 120 } : null),
  });
  v1.fn.addCardAtCenter();
  const [card] = (v1.get('state') as { cards: { id: string }[] }).cards;
  expect(v1.fn.rectOf(card!.id)).toMatchObject({ w: 264, h: 120 });
});
```

The self-tests (`npm run test:unit`) are in `fake-claude/__tests__/` and `v1-oracle/__tests__/`.
