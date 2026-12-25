import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import type * as Core from '../packages/es6-tween/src/core.ts';
import type { FrameCallback } from '../packages/es6-tween/src/shim.ts';

/** A ticker that knows its name, for readable update orders. */
interface NamedTicker extends Core.Ticker {
  /** Name shown in the recorded order */
  name: string;
}

/** Frames requested by the scheduler and not cancelled, by handle. */
const frames = new Map<number, FrameCallback>();
/** Last handle given out. */
let lastFrame = 0;

// The scheduler looks these up once, when it is imported. Replacing them makes
// `autoPlay` run only when a test runs the frame.
globalThis.requestAnimationFrame = (callback) => {
  frames.set(++lastFrame, callback);
  return lastFrame;
};
globalThis.cancelAnimationFrame = (handle) => {
  frames.delete(handle);
};

/** Number of module instances loaded so far. */
let instances = 0;

/**
 * Loads a scheduler of its own for a test: its state is module-level, and
 * whether `getAll` was ever called may change how it works inside.
 *
 * @returns A fresh instance of `core.ts`
 */
const load = async (): Promise<typeof Core> => {
  frames.clear();
  // A variable, because TypeScript cannot resolve a path with a query
  const url = `../packages/es6-tween/src/core.ts?instance=${++instances}`;
  return (await import(url)) as typeof Core;
};

/**
 * Makes tickers named `0`, `1`, … that record their name on every update.
 *
 * @param count - Number of tickers
 * @param order - List to record the names in
 * @param actions - What some of them do in their update, by name
 * @returns The tickers
 */
const makeTickers = (
  count: number,
  order: string[],
  actions: Record<string, () => void> = {}
): NamedTicker[] =>
  Array.from({ length: count }, (_, i) => ({
    name: String(i),
    update(): void {
      order.push(this.name);
      actions[this.name]?.();
    }
  }));

/**
 * Names from `from` up to, but not including, `to`.
 *
 * @param from - First number
 * @param to - Number after the last one
 * @returns The names
 */
const range = (from: number, to: number): string[] =>
  Array.from({ length: to - from }, (_, i) => String(from + i));

/** A short list and a long one, which an index for lookups may treat differently. */
const SIZES = [5, 3000];

for (const size of SIZES) {
  for (const shared of [false, true]) {
    const label = `${size} tickers, list ${shared ? 'shared' : 'private'}`;

    /**
     * Loads a scheduler and hands its list out first if the round asks for it.
     *
     * @returns A fresh instance of `core.ts`
     */
    const start = async (): Promise<typeof Core> => {
      const core = await load();
      if (shared) core.getAll();
      return core;
    };

    await test(`add, has, get, remove (${label})`, async () => {
      const core = await start();
      const order: string[] = [];
      const tickers = makeTickers(size, order);
      const [first, second] = tickers as [NamedTicker, NamedTicker];
      const stranger = makeTickers(1, order)[0]!;
      for (const ticker of tickers) core.add(ticker);
      assert.equal(core.has(first), true);
      assert.equal(core.get(first), first);
      assert.equal(core.has(stranger), false);
      assert.equal(core.get(stranger), null);

      core.remove(stranger);
      core.remove(second);
      core.remove(second);
      assert.equal(core.has(second), false);
      // Adding a listed ticker again moves it to the end
      core.add(first);
      core.update(1);
      assert.deepEqual(order, [...range(2, size), '0']);
      assert.deepEqual(core.getAll(), [...tickers.slice(2), first]);
    });

    await test(`every ticker removes itself in one frame (${label})`, async () => {
      const core = await start();
      const order: string[] = [];
      const tickers = makeTickers(size, order);
      for (const ticker of tickers) {
        const { update } = ticker;
        ticker.update = function (this: NamedTicker, time): void {
          update.call(this, time);
          core.remove(this);
          assert.equal(core.has(this), false);
        };
        core.add(ticker);
      }
      core.update(1);
      assert.deepEqual(order, range(0, size));
      core.update(2);
      assert.equal(order.length, size);
      assert.equal(core.getAll().length, 0);
    });

    await test(`list changes during an update (${label})`, async () => {
      /**
       * Runs one frame in which ticker `2` does something.
       *
       * @param action - What it does, given the scheduler and the tickers
       * @returns Names of the updated tickers, in order
       */
      const run = async (
        action: (core: typeof Core, tickers: NamedTicker[]) => void
      ): Promise<string[]> => {
        const core = await start();
        const order: string[] = [];
        let done = false;
        const tickers = makeTickers(size, order, {
          2: () => {
            if (done) return;
            done = true;
            action(core, tickers);
          }
        });
        for (const ticker of tickers) core.add(ticker);
        core.update(1);
        return order;
      };
      const [t0, t1, t2, t3] = [0, 1, 2, 3];

      // Added tickers still run in the same frame
      assert.deepEqual(
        await run((core) => core.add({ update: () => undefined })),
        range(0, size)
      );
      assert.deepEqual(await run((core, t) => core.remove(t[t2]!)), range(0, size));
      assert.deepEqual(await run((core, t) => core.remove(t[t0]!)), range(0, size));
      // Whatever is removed or moved, all others run exactly once. The running
      // ticker used to run twice when it removed a later one,
      assert.deepEqual(await run((core, t) => core.remove(t[t3]!)), [
        ...range(0, 3),
        ...range(4, size)
      ]);
      // and the next one was skipped when it removed two earlier ones,
      assert.deepEqual(
        await run((core, t) => {
          core.remove(t[t0]!);
          core.remove(t[t1]!);
        }),
        range(0, size)
      );
      // moved itself to the end, where it runs again,
      assert.deepEqual(await run((core, t) => core.add(t[t2]!)), [
        ...range(0, size),
        '2'
      ]);
      // or made room for another one, as chained tweens do.
      assert.deepEqual(
        await run((core, t) => {
          core.remove(t[t2]!);
          core.add({ update: () => t[t2]!.update(1) });
        }),
        [...range(0, size), '2']
      );
      assert.deepEqual(await run((core) => core.removeAll()), range(0, 3));
      // The list may be asked for in the middle of a frame
      assert.deepEqual(
        await run((core, t) => {
          core.remove(t[t2]!);
          assert.equal(core.getAll().length, size - 1);
          core.remove(t[t3]!);
        }),
        [...range(0, 3), ...range(4, size)]
      );
      // or changed by its holder, which the scheduler can only guess at
      assert.deepEqual(
        await run((core) => core.getAll().splice(2, 1)),
        range(0, size)
      );
      // An update inside an update visits all, then the outer one goes on
      assert.deepEqual(
        await run((core, t) => {
          core.update(2);
          core.remove(t[t2]!);
        }),
        [...range(0, 3), ...range(0, size), ...range(3, size)]
      );
      // and what the inner one removes does not upset the outer one
      assert.deepEqual(
        await run((core, t) => {
          core.remove(t[t0]!);
          core.add({
            update: () => {
              core.remove(t[t1]!);
              core.remove(t[t3]!);
            }
          });
          core.update(2);
        }),
        [...range(0, 3), ...range(1, size), ...range(4, size)]
      );
    });

    await test(`tickers that restart each other end the frame (${label})`, async () => {
      const core = await start();
      const order: string[] = [];
      const tickers: NamedTicker[] = makeTickers(size, order, {
        // `0` and `1` take turns, `2` restarts itself
        0: () => {
          core.remove(tickers[0]!);
          core.add(tickers[1]!);
        },
        1: () => {
          core.remove(tickers[1]!);
          core.add(tickers[0]!);
        },
        2: () => core.add(tickers[2]!)
      });
      core.add(tickers[0]!);
      core.update(1);
      assert.deepEqual(order, ['0']);
      core.update(2);
      assert.deepEqual(order, ['0', '1']);

      // The last ticker may start several: none of them is skipped
      core.removeAll();
      order.length = 0;
      const last: Core.Ticker = {
        update: () => {
          core.remove(last);
          core.add(tickers[3]!);
          core.add(tickers[4]!);
        }
      };
      core.add(last);
      core.update(3);
      assert.deepEqual(order, ['3', '4']);
      core.removeAll();

      for (const ticker of tickers) core.add(ticker);
      order.length = 0;
      core.update(3);
      assert.ok(order.length < size + 5, `${order.length} updates`);
      // Nobody else had to wait
      assert.deepEqual(
        order.filter((name) => Number(name) > 2),
        range(3, size)
      );
    });

    await test(`a throwing ticker ends the frame, not the loop (${label})`, async () => {
      const core = await start();
      const order: string[] = [];
      let broken = true;
      const tickers = makeTickers(size, order, {
        2: () => {
          core.remove(tickers[0]!);
          if (broken) throw new Error('broken ticker');
        }
      });
      for (const ticker of tickers) core.add(ticker);
      assert.throws(() => core.update(1), { message: 'broken ticker' });
      assert.deepEqual(order, range(0, 3));
      broken = false;
      order.length = 0;
      core.update(2);
      assert.deepEqual(order, range(1, size));
    });

    await test(`onTick and removeAll (${label})`, async () => {
      const core = await start();
      const calls: unknown[][] = [];
      for (const ticker of makeTickers(size, [])) core.add(ticker);
      assert.equal(core.onTick((...args) => calls.push(args)), size + 1);
      core.update(7, true);
      core.update(8);
      assert.deepEqual(calls, [
        [7, true],
        [8, undefined]
      ]);
      core.removeAll();
      core.update(9);
      assert.equal(calls.length, 2);
      assert.equal(core.onTick(() => undefined), 1);
    });
  }

  await test(`getAll is the live list and may be changed (${size} tickers)`, async () => {
    const core = await load();
    const order: string[] = [];
    const tickers = makeTickers(size, order);
    const outsider = makeTickers(1, order)[0]!;
    outsider.name = 'outsider';
    for (const ticker of tickers) core.add(ticker);
    const list = core.getAll();
    assert.equal(core.getAll(), list);

    // Same length before and after, so nothing but the list can tell
    list[1] = outsider;
    assert.equal(core.has(outsider), true);
    assert.equal(core.has(tickers[1]!), false);
    core.remove(tickers[1]!);
    assert.equal(list.length, size);
    core.update(1);
    assert.deepEqual(order, ['0', 'outsider', ...range(2, size)]);
    core.remove(outsider);
    assert.equal(list.includes(outsider), false);

    // The same ticker twice: the first one goes
    list.push(tickers[0]!);
    core.remove(tickers[0]!);
    assert.equal(core.has(tickers[0]!), true);
    assert.equal(list[0], tickers[2]);

    core.removeAll();
    assert.equal(list.length, 0);
    core.add(outsider);
    assert.deepEqual(list, [outsider]);
  });
}

await test('Random changes keep a private list equal to a plain one', async () => {
  const core = await load();
  // The reference is what the scheduler promises, written as simply as possible
  const expected: NamedTicker[] = [];
  const order: string[] = [];
  const tickers = makeTickers(4000, order);
  let seed = 1;
  const random = (limit: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 0x80000000) * limit);
  };
  // Grow, shrink and grow again so that an index, if there is one, comes and goes
  for (const [adds, removes] of [
    [3000, 500],
    [500, 4000],
    [4000, 1000]
  ] as Array<[number, number]>) {
    for (let step = adds + removes; step > 0; step--) {
      const ticker = tickers[random(tickers.length)]!;
      const i = expected.indexOf(ticker);
      assert.equal(core.has(ticker), i !== -1);
      if (i !== -1) expected.splice(i, 1);
      if (random(adds + removes) < adds) {
        core.add(ticker);
        expected.push(ticker);
      } else {
        core.remove(ticker);
      }
    }
    order.length = 0;
    core.update(1);
    assert.deepEqual(
      order,
      expected.map((ticker) => ticker.name)
    );
  }
  assert.deepEqual(core.getAll(), expected);
});

await test('onRequestTick runs on manual updates only', async () => {
  const core = await load();
  const calls: string[] = [];
  core.onRequestTick(() => {
    calls.push('first');
    // Registered during the tick: still runs in it
    if (calls.length === 1) core.onRequestTick(() => calls.push('late'));
  });
  core.add({ update: () => calls.push('ticker') });
  core.update(1);
  assert.deepEqual(calls, ['first', 'late', 'ticker']);

  calls.length = 0;
  core.autoPlay(true);
  core.add({ update: () => undefined });
  core.update(2);
  assert.deepEqual(calls, ['ticker']);
});

await test('An onRequestTick callback may ask for a tick again', async () => {
  const core = await load();
  const calls: string[] = [];
  /** Asks for the next tick every time, as with `requestAnimationFrame`. */
  const again = (): void => {
    calls.push('again');
    // Used to add itself for ever: the update never returned
    if (calls.length > 100) throw new Error('endless update');
    core.onRequestTick(again);
  };
  core.onRequestTick(again);
  core.update(1);
  core.update(2);
  assert.deepEqual(calls, ['again', 'again']);

  // Outside of an update every registration counts, as before
  core.onRequestTick(again);
  core.update(3);
  assert.equal(calls.length, 4);
});

await test('autoPlay schedules frames while there are tickers', async () => {
  const core = await load();
  const ticker = makeTickers(1, [])[0]!;
  core.add(ticker);
  assert.equal(core.isRunning(), false);
  assert.equal(frames.size, 0);

  core.autoPlay(true);
  core.add(ticker);
  assert.equal(core.isRunning(), true);
  assert.equal(frames.size, 1);
  const [[handle, frame]] = [...frames] as [[number, FrameCallback]];
  frames.delete(handle);
  frame(1);
  assert.equal(frames.size, 1);

  core.remove(ticker);
  assert.equal(core.isRunning(), false);
  assert.equal(frames.size, 0);

  core.add(ticker);
  core.removeAll();
  assert.equal(core.isRunning(), false);
  assert.equal(frames.size, 0);
});

await test('The loop stops after too many empty frames', async () => {
  const core = await load();
  assert.equal(core.isLagSmoothing(), true);
  core.FrameThrottle(2); // stops once 2 * 1.05 frames were empty
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((time) => core.update(time)),
    [true, true, true, false, true]
  );
  core.ToggleLagSmoothing(false);
  assert.equal(core.isLagSmoothing(), false);
  for (let time = 6; time < 20; time++) assert.equal(core.update(time), true);
  core.ToggleLagSmoothing();
  assert.equal(core.isLagSmoothing(), true);
  assert.equal(core.update(20), false);
  // A new ticker starts the count again
  core.update(21);
  core.add({ update: () => undefined });
  core.removeAll();
  core.FrameThrottle();
  for (let count = 0; count < 126; count++) {
    assert.equal(core.update(count), true);
  }
  assert.equal(core.update(126), false);
});

await test('now is a millisecond clock that never goes back', async () => {
  const { now } = await load();
  const start = now();
  assert.equal(typeof start, 'number');
  assert.ok(now() >= start);
});

await test('An element named process does not become the clock', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'process')!;
  // `<form id="process"><input name="hrtime"></form>`; an `<object>` as the
  // field can be called in old browsers
  const fields = [{ nodeType: 1 }, Object.assign(() => null, { nodeType: 1 })];
  for (const process of [null, {}, ...fields.map((hrtime) => ({ hrtime }))]) {
    Object.defineProperty(globalThis, 'process', {
      value: process,
      configurable: true
    });
    let time: unknown;
    try {
      time = (await load()).now();
    } finally {
      Object.defineProperty(globalThis, 'process', original);
    }
    assert.ok(Number.isFinite(time), String(time));
  }
});

await test('Removed tickers are not kept in memory', async (t) => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as (() => void) | undefined;
  if (typeof collect !== 'function') return t.skip('no access to the collector');
  const core = await load();
  for (const count of [100, 5000]) {
    const refs: Array<WeakRef<Core.Ticker>> = [];
    // In a function of its own, so that no variable keeps the last one
    ((): void => {
      const tickers = makeTickers(count, []);
      for (const ticker of tickers) core.add(ticker);
      // Not all: an emptied list would prove less
      for (const ticker of tickers.slice(0, -40)) {
        core.remove(ticker);
        refs.push(new WeakRef(ticker));
      }
    })();
    await new Promise((resolve) => setTimeout(resolve, 5));
    collect();
    assert.equal(refs.filter((ref) => ref.deref()).length, 0);
  }
});

await test('Plugins starts empty and keeps what is registered', async () => {
  const { Plugins } = await load();
  assert.deepEqual(Object.keys(Plugins), []);
  const plugin: Core.TweenPlugin = { skipProcess: true };
  Plugins.example = plugin;
  assert.equal(Plugins.example, plugin);
  assert.deepEqual(Object.keys(Plugins), ['example']);
});

await test('entries that cannot be updated are passed over', async () => {
  for (const invalid of [undefined, null, 5, {}, { update: 1 }]) {
    for (const size of [2, 1500]) {
      const core = await load();
      const order: string[] = [];
      const tickers = makeTickers(size, order);
      core.add(tickers[0]!);
      core.add(invalid as unknown as Core.Ticker);
      for (const ticker of tickers.slice(1)) {
        core.add(ticker);
      }
      core.update(0);
      assert.deepEqual(order, range(0, size));
      core.remove(invalid as unknown as Core.Ticker);
      core.update(1);
      assert.equal(order.length, 2 * size);
    }
  }
  // Written into the list by whoever holds it
  const core = await load();
  const order: string[] = [];
  const [first, second] = makeTickers(2, order);
  core.add(first!);
  core.getAll().push(undefined as unknown as Core.Ticker, second!);
  core.update(0);
  assert.deepEqual(order, ['0', '1']);
});
