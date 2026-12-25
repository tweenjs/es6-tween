/**
 * Text inside tweened strings.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  autoPlay,
  Interpolator,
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

await test('zero-padded numbers that stay keep their spelling', () => {
  assert.deepEqual(run('img007 10px', 'img007 20px'), [
    'img007 15px',
    'img007 20px'
  ]);
  assert.equal(
    run('1px solid #00ff00', '3px solid #00ff00')[0],
    '2px solid #00ff00'
  );
  assert.equal(Interpolator('a007 1', 'a007 3')(0.5), 'a007 2');
  // A padded number that changes is a number
  assert.equal(run('t 09', 't 11')[0], 't 10');
});

await test('NUM_REGEX takes linear time and finds what it found', () => {
  const old =
    /\s+|([A-Za-z?().,{}:""[\]#%]+)|([-+]=+)?([-+]+)?(?:\d+\.?\d*|\.?\d+)(?:[eE][-+]=?\d+)?/g;
  const chars = ['-', '+', '=', '1', '.', 'e', ' ', 'a', '/'];
  let seed = 1;
  for (let n = 0; n < 20000; n++) {
    let text = '';
    for (let i = n % 14; i > 0; i--) {
      seed = (seed * 48271) % 2147483647;
      text += chars[seed % chars.length];
    }
    assert.deepEqual(text.match(utils.NUM_REGEX), text.match(old), text);
  }
  const started = performance.now();
  for (const run of ['-', '+', '-=', '=-', '--=']) {
    run.repeat(100000).match(utils.NUM_REGEX);
  }
  assert.ok(performance.now() - started < 1000);
});
