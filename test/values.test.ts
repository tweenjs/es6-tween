/**
 * Text inside tweened strings.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  autoPlay,
  Tween,
  utils
} from '../packages/es6-tween/src/index.ts';

/** Values written by a tween from `a` to `b` half way and at the end. */
const run = (a: string, b: string): [string, string] => {
  autoPlay(false);
  const object = { v: a };
  const tween = new Tween(object).to({ v: b }, 100).start(0);
  tween.update(50);
  const half = object.v;
  tween.update(100);
  return [half, object.v];
};

await test('a fraction without a zero is one number', () => {
  assert.deepEqual(run('rgba(0,0,0,.5)', 'rgba(0,0,0,.7)'), [
    'rgba(0,0,0,0.6)',
    'rgba(0,0,0,0.7)'
  ]);
  assert.deepEqual(run('scale(.5)', 'scale(1.5)'), ['scale(1)', 'scale(1.5)']);
  assert.equal(run('a .5 b', 'a 1.5 b')[1], 'a 1.5 b');
  // Behind a letter or a number the dot is text, as before
  assert.deepEqual([...utils.decomposeString('img.5')], ['img.', 5]);
  assert.deepEqual([...utils.decomposeString('1.2.3')], [1.2, '.', 3]);
});
