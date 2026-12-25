/**
 * Tests of `Tween`: events, relative end values and the preparation of values.
 * Run with `node --test`; imports the TypeScript source, so no build is needed.
 */
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { Tween, removeAll } from '../packages/es6-tween/src/index.ts';

afterEach(() => removeAll());

describe('emit', () => {
  test('fires all listeners in slot order with this and arguments', () => {
    const tween = new Tween({ x: 0 });
    const calls: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      tween.on('ev', function (this: unknown, ...args: unknown[]) {
        calls.push([i, this === tween, ...args]);
      });
    }
    assert.equal(tween.emit('ev', 1, 'b'), tween);
    assert.deepEqual(calls, [
      [0, true, 1, 'b', undefined],
      [1, true, 1, 'b', undefined],
      [2, true, 1, 'b', undefined]
    ]);
  });

  test('is a no-op without listeners and for unknown events', () => {
    const tween = new Tween({ x: 0 });
    assert.equal(tween.emit('ev'), tween);
    tween.on('other', () => assert.fail('wrong event'));
    assert.equal(tween.emit('ev'), tween);
  });

  test('a listener added while emitting fires in the same round', () => {
    const tween = new Tween({ x: 0 });
    const calls: string[] = [];
    tween.on('ev', () => {
      calls.push('first');
      if (calls.length === 1) {
        tween.on('ev', () => calls.push('late'));
      }
    });
    tween.emit('ev');
    assert.deepEqual(calls, ['first', 'late']);
  });

  test('a listener removed while emitting does not fire', () => {
    const tween = new Tween({ x: 0 });
    const calls: string[] = [];
    const gone = (): number => calls.push('gone');
    tween.on('ev', () => {
      calls.push('first');
      tween.off('ev', gone);
    });
    tween.on('ev', gone);
    tween.on('ev', () => calls.push('last'));
    tween.emit('ev');
    assert.deepEqual(calls, ['first', 'last']);
  });

  test('nothing fires once the first slot is empty (legacy)', () => {
    const tween = new Tween({ x: 0 });
    const calls: string[] = [];
    const first = (): number => calls.push('first');
    tween.on('ev', first).on('ev', () => calls.push('second'));
    tween.off('ev', first).emit('ev');
    assert.deepEqual(calls, []);
    // The free slot is used again
    tween.on('ev', first).emit('ev');
    assert.deepEqual(calls, ['first', 'second']);
  });

  test('setMaxListener limits what is added and what fires', () => {
    const tween = new Tween({ x: 0 });
    const calls: number[] = [];
    tween.setMaxListener(2);
    for (let i = 0; i < 4; i++) {
      tween.on('ev', () => calls.push(i));
    }
    tween.emit('ev');
    tween.setMaxListener(1).emit('ev');
    assert.deepEqual(calls, [0, 1, 0]);
  });

  test('works without a listener limit', () => {
    // `emit` and `off` used to count up to the limit and never returned
    const tween = new Tween({ x: 0 }).setMaxListener(Infinity);
    const calls: number[] = [];
    const listeners = Array.from(
      { length: 40 },
      (_, i) => () => calls.push(i)
    );
    listeners.forEach((listener) => tween.on('ev', listener));
    tween.off('ev', listeners[5]!).emit('ev');
    assert.equal(calls.length, 39);
    assert.ok(!calls.includes(5));
    tween.off('ev', () => {}).once('once', () => calls.push(-1));
    tween.emit('once').emit('once');
    assert.equal(calls.filter((n) => n === -1).length, 1);
  });
});
