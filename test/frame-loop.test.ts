import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import {
  Easing,
  Plugins,
  Tween,
  add,
  has,
  remove,
  removeAll,
  update
} from '../packages/es6-tween/src/index.ts';

afterEach(() => {
  removeAll();
});

describe('update loop', () => {
  test('tweens run in the order they were started, whatever is removed', () => {
    let order: number[] = [];
    const tweens = Array.from({ length: 100 }, (_, i) =>
      new Tween({ x: 0 })
        .to({ x: 1 }, 1000)
        .on('update', () => order.push(i))
        .start(0)
    );
    let expected = tweens.map((_, i) => i);
    for (let frame = 1; frame < 20; frame++) {
      // Some leave, one of them comes back at the end
      const gone = expected.filter((_, k) => k % 7 === frame % 7);
      for (const i of gone) remove(tweens[i]!);
      expected = expected.filter((i) => !gone.includes(i));
      if (gone[0] !== undefined) {
        assert.equal(has(tweens[gone[0]]!), false);
        add(tweens[gone[0]]!);
        expected.push(gone[0]);
      }
      order = [];
      update(frame);
      assert.deepEqual(order, expected);
    }
  });

  test('a tween can be in the lists of two copies of the library', async () => {
    const copy = '../packages/es6-tween/src/core.ts?second-copy';
    const other = (await import(copy)) as {
      add: typeof add;
      has: typeof has;
      remove: typeof remove;
    };
    const tween = new Tween({ x: 0 }).to({ x: 1 }, 1000).start(0);
    other.add(tween);
    assert.equal(has(tween), true);
    assert.equal(other.has(tween), true);
    other.remove(tween);
    assert.equal(other.has(tween), false);
    assert.equal(has(tween), true);
    remove(tween);
    assert.equal(has(tween), false);
    add(tween);
    assert.equal(has(tween), true);
  });

  test('removeAll() lets go of every tween', () => {
    const tween = new Tween({ x: 0 }).to({ x: 1 }, 1000).start(0);
    removeAll();
    assert.equal(has(tween), false);
    add(tween);
    assert.equal(has(tween), true);
  });
});

describe('properties of a running tween', () => {
  test('end values added, changed and removed on the way count at once', () => {
    const object: Record<string, number> = { a: 0, b: 0, c: 0 };
    const to: Record<string, number> = { a: 10, b: 10, c: 10 };
    const tween = new Tween(object).to(to, 1000).start(0);
    tween.update(100);
    delete to.a;
    to.b = 20;
    tween.update(500);
    assert.deepEqual(object, { a: 1, b: 10, c: 5 });
    to.a = 100;
    tween.update(500);
    assert.deepEqual(object, { a: 50, b: 10, c: 5 });
  });

  test('a plugin registered while the tween runs is used', (t) => {
    t.after(() => delete Plugins.frameLoopLate);
    const seen: unknown[] = [];
    const tween = new Tween({ a: 0, frameLoopLate: 0 })
      .to({ a: 1, frameLoopLate: 10 }, 1000)
      .start(0);
    tween.update(100);
    Plugins.frameLoopLate = {
      update(value) {
        seen.push(value);
      }
    };
    tween.update(500);
    assert.deepEqual(seen, [5]);
  });

  test('easing maps only offer their own functions', () => {
    const object = { a: 0, b: 0, valueOf: 0 };
    const map = { a: Easing.Quadratic.In };
    new Tween(object)
      .to({ a: 100, b: 100, valueOf: 100 }, 1000)
      .easing(map)
      .start(0)
      .update(500);
    assert.deepEqual({ ...object }, { a: 25, b: 50, valueOf: 50 });
  });
});
