/**
 * Pins down the present behaviour of the multi-point interpolations and their
 * building blocks, known quirks included. Tests named "quirk" describe
 * behaviour that is probably wrong but that callers may see today.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decomposeString } from '../packages/es6-tween/src/constants.ts';
import type { TweenValue } from '../packages/es6-tween/src/constants.ts';
import Interpolation from '../packages/es6-tween/src/Interpolation.ts';
import { Tween } from '../packages/es6-tween/src/index.ts';

const { Linear, Bezier, CatmullRom, Utils } = Interpolation;

/**
 * Splits strings into tokens, the way the tween prepares array end values.
 *
 * @param values - Strings to split
 * @returns The token lists
 */
const split = (...values: string[]): TweenValue[] =>
  values.map((value) => decomposeString(value));

test('Linear walks the segments and extrapolates outside 0..1', () => {
  const v = [0, 10, 30];
  assert.equal(Linear(v, 0), 0);
  assert.equal(Linear(v, 0.25), 5);
  assert.equal(Linear(v, 0.5), 10);
  assert.equal(Linear(v, 0.75), 20);
  assert.equal(Linear(v, 1), 30);
  assert.equal(Linear(v, -0.5), -10);
  assert.equal(Linear(v, 1.5), 50);
  assert.equal(Linear(v, NaN), undefined);
  assert.equal(Linear([7], 0.5), 7);
  assert.equal(Linear([], 0.5), undefined);
});

test('Utils.Linear on scalars', () => {
  assert.equal(Utils.Linear(0.1, 0.7, 0.3), 0.1 + (0.7 - 0.1) * 0.3);
  assert.equal(Utils.Linear(1, '3', 0.5), 2);
  assert.ok(Object.is(Utils.Linear(0, -0, 0.5), -0));
  assert.ok(Number.isNaN(Utils.Linear(NaN, 1, 0.5)));
  assert.ok(Number.isNaN(Utils.Linear(1, undefined, 0.5)));
  assert.equal(Utils.Linear('a', 'b', 0), 'b');
  assert.equal(Utils.Linear(null, 5, 0.5), undefined);
  assert.equal(Utils.Linear(undefined, 5, 0.5), undefined);
  assert.equal(Utils.Linear(true, false, 0.5), undefined);
  assert.equal(Utils.Linear(true, true, 0.5), true);
});

test('Utils.Linear writes arrays and objects into the buffer', () => {
  const list = [0, 0];
  assert.equal(Utils.Linear([0, 10], [10, 30], 0.5, list), list);
  assert.deepEqual(list, [5, 20]);

  const record = { x: 0, deep: { y: 0 }, label: '' };
  const result = Utils.Linear(
    { x: 0, deep: { y: 2 }, label: 'a' },
    { x: 1, deep: { y: 4 }, label: 'b' },
    0.5,
    record
  );
  assert.equal(result, record);
  assert.deepEqual(record, { x: 0.5, deep: { y: 3 }, label: 'b' });

  assert.equal(Utils.Linear([1], [2], 0.5), undefined);
  assert.equal(Utils.Linear({ x: 1 }, { x: 2 }, 0.5), undefined);
  assert.throws(() => Utils.Linear([1], null, 0.5, [0]), TypeError);
});

test('Utils.Linear joins split strings', () => {
  const [a = null, b = null] = split('0px a 1.5em', '10px a 2.5em');
  assert.equal(Utils.Linear(a, b, 0), '0px a 1.5em');
  assert.equal(Utils.Linear(a, b, 0.5), '5px a 2em');
  assert.equal(Utils.Linear(a, b, 1), '10px a 2.5em');
  assert.equal(Utils.Linear(b, b, 0.5), '10px a 2.5em');
  assert.equal(Utils.Linear(['a', 1], ['b', 2], 0.5), 'b1.5');
  assert.equal(Utils.Linear(['STRING_PROP', 1], ['', 2], 0.5), '1.5');
  assert.equal(Utils.Linear(['x', 1], ['y'], 0.5), 'yNaN');
});

test('Utils.Linear keeps colour channels whole', () => {
  const tight = split('rgb(0,0,0)', 'rgb(5,7,9)');
  assert.equal(Linear(tight, 0.5), 'rgb(2,3,4)');
  const tightAlpha = split('rgba(0,0,0,0)', 'rgba(5,7,9,1)');
  assert.equal(Linear(tightAlpha, 0.5), 'rgba(2,3,4,0.5)');
  // rgb( channels are only rounded strictly between the two values
  const [a = null, b = null] = split('rgb(0.5,0,0)', 'rgb(5.5,7,9)');
  assert.equal(Utils.Linear(a, b, 0), 'rgb(0.5,0,0)');
  assert.equal(Utils.Linear(a, b, 1), 'rgb(5.5,7,9)');
  const [c = null, d = null] = split('rgba(0.5,0,0,1)', 'rgba(5.5,7,9,1)');
  assert.equal(Utils.Linear(c, d, 0), 'rgba(0,0,0,1)');
  assert.equal(Utils.Linear(c, d, 1), 'rgba(5,7,9,1)');
});

test('Colour channels written with spaces stay whole', () => {
  const v = split('rgb(0, 0, 0)', 'rgb(5, 7, 9)');
  assert.equal(Linear(v, 0.5), 'rgb(2, 3, 4)');
  const wide = split('rgb( 0 , 0 , 0 )', 'rgb( 5 , 7 , 9 )');
  assert.equal(Linear(wide, 0.5), 'rgb( 2 , 3 , 4 )');
  // Alpha and numbers after the colour keep their fraction
  const alpha = split(
    'rgba(0, 0, 0, 0) 0px',
    'rgba(5, 7, 9, 1) 3px'
  );
  assert.equal(Linear(alpha, 0.5), 'rgba(2, 3, 4, 0.5) 1.5px');
});

test('Bezier on numbers', () => {
  assert.equal(Bezier([0, 10], 0.5, 0), 5);
  assert.equal(Bezier([0, 10, 0], 0.5, 0), 5);
  assert.equal(Bezier([3, 1, 4, 1, 5], 0, 0), 3);
  assert.equal(Bezier([3, 1, 4, 1, 5], 1, 0), 5);
  assert.equal(Bezier([1, 2, 3, 4], 2, 0), 7);
  assert.equal(Bezier([0, '10'], 0.5, 0), 5);
  assert.equal(Bezier([42], 0.3, 0), 42);
  assert.equal(Bezier([], 0.3, 9), 0);
  assert.ok(Number.isNaN(Bezier([0, 1], NaN, 0)));

  const v = [0.1, 0.7, -3.3, 12.9];
  let expected = 0;
  for (let i = 0; i <= 3; i++) {
    expected +=
      Math.pow(1 - 0.37, 3 - i) *
      Math.pow(0.37, i) *
      (v[i] as number) *
      Utils.Bernstein(3, i);
  }
  assert.equal(Bezier(v, 0.37, 0), expected);
});

test('Bezier on arrays, objects and other values', () => {
  const list = [9, 9, 'x'];
  assert.equal(
    Bezier(
      [
        [0, 0, 'a'],
        [10, 20, 'b']
      ],
      0.5,
      list
    ),
    list
  );
  assert.deepEqual(list, [5, 10, 'b']);
  const record = { x: 9 };
  assert.equal(Bezier([{ x: 0 }, { x: 4 }, { x: 0 }], 0.5, record), record);
  assert.deepEqual(record, { x: 2 });
  assert.equal(Bezier([0, 1], 0.5), undefined);
  assert.equal(Bezier([0, 1], 0.5, null), null);
  assert.equal(Bezier([0, 1], 0.5, true), true);
  assert.equal(Bezier([], 0.5, 'kept'), 'kept');
});

test('Bezier leaves a string untouched when the points are no list', () => {
  const points = {} as TweenValue[];
  assert.equal(Bezier(points, 0.5, 'kept'), 'kept');
});

test('Bezier on strings keeps the whole nearest point', () => {
  const v = split('rgb(1,2,3)', 'rgb(4,5,6)');
  assert.equal(Bezier(v, 0.2, 'x'), 'rgb(1,2,3)');
  assert.equal(Bezier(v, 0.8, 'x'), 'rgb(4,5,6)');
  assert.equal(Bezier(['ab', 'cd'], 0.8, 'x'), 'cd');
  assert.equal(Bezier([['STRING_PROP', 1, 'px']], 0, 'x'), '1px');
});

test('Bezier interpolates nested values and leaves the points alone', () => {
  const nested = [1, 2];
  const points: TweenValue[] = [[[5, 6]], [nested]];
  const buffer: TweenValue[] = [[0, 0]];
  for (let frame = 0; frame < 2; frame++) {
    Bezier(points, 0.5, buffer);
    assert.deepEqual(buffer, [[3, 4]]);
  }
  assert.deepEqual(points, [[[5, 6]], [[1, 2]]]);
  // A buffer that shares a nested value with a point gets its own copy
  const shared: TweenValue[] = [nested];
  Bezier(points, 0.5, shared);
  assert.deepEqual(shared, [[3, 4]]);
  assert.deepEqual(nested, [1, 2]);
});

test('Bezier tweens nested objects without damaging the end values', () => {
  const object = { p: { q: { y: 0 }, list: [1, 2], label: 'a' } };
  const ends = [
    { q: { y: 10 }, list: [3, 4], label: 'b' },
    { q: { y: 20 }, list: [5, 6], label: 'c' }
  ];
  const copy = structuredClone(ends);
  const tween = new Tween(object)
    .to({ p: ends }, 100)
    .interpolation(Bezier)
    .start(0);
  tween.update(50);
  assert.deepEqual(object.p, { q: { y: 10 }, list: [3, 4], label: 'c' });
  tween.update(100);
  assert.deepEqual(object.p, copy[1]);
  // The tween puts the start value in front of the list
  assert.notEqual(object.p.q, ends[2]?.q);
  assert.deepEqual(ends.slice(-2), copy);
});

test('Bezier works with more points than factorials allow', () => {
  // Points on a straight line: the curve is that line, `n * k`
  const ramp = (length: number): number[] =>
    Array.from({ length }, (_, i) => i);
  for (const length of [171, 172, 1000, 100_000]) {
    const n = length - 1;
    for (const k of [0, 0.001, 0.25, 0.5, 0.999, 1]) {
      const got = Bezier(ramp(length), k, 0) as number;
      assert.ok(Math.abs(got - n * k) <= 1e-9 * n, `${length} ${k} ${got}`);
    }
  }
  const points = ramp(200).map((i) => ({ x: i }));
  const record = { x: 0 };
  Bezier(points, 0.5, record);
  assert.ok(Math.abs(record.x - 99.5) < 1e-9);
  const list = [0];
  Bezier(
    ramp(200).map((i) => [i]),
    0.5,
    list
  );
  assert.equal(list[0], record.x);
  // Outside 0..1 a long curve is held at its ends
  assert.equal(Bezier(ramp(200), -0.5, 0), 0);
  assert.equal(Bezier(ramp(200), 1.5, 0), 199);
  assert.ok(Number.isNaN(Bezier(ramp(200), NaN, 0)));
});

test('CatmullRom on open and closed paths', () => {
  const open = [0, 10, 30, 20];
  assert.equal(CatmullRom(open, 0), 0);
  assert.equal(CatmullRom(open, 0.5), 21.25);
  assert.equal(CatmullRom(open, 1), 20);
  assert.equal(CatmullRom(open, -0.5), 5);
  assert.equal(CatmullRom(open, 1.5), 27.5);
  assert.ok(Number.isNaN(CatmullRom(open, NaN)));
  const closed = [0, 10, 20, 0];
  assert.equal(CatmullRom(closed, 0), 0);
  assert.equal(CatmullRom(closed, 0.5), 16.875);
  assert.equal(CatmullRom(closed, -0.5), 16.875);
});

test('Utils.CatmullRom by type', () => {
  assert.equal(Utils.CatmullRom(0, 1, 2, 3, 0.5), 1.5);
  assert.equal(Utils.CatmullRom(0, '1', '2', '3', 0.5), 1.5);
  assert.ok(Number.isNaN(Utils.CatmullRom(0, undefined, 2, 3, 0.5)));
  assert.equal(Utils.CatmullRom('a', 'b', 'c', 'd', 0.5), 'b');
  assert.equal(Utils.CatmullRom(null, 1, 2, 3, 0.5), undefined);
  assert.equal(Utils.CatmullRom(true, 1, 2, 3, 0.5), undefined);

  const list = [0];
  assert.equal(Utils.CatmullRom([0], [1], [2], [3], 0.5, list), list);
  assert.deepEqual(list, [1.5]);
  const record = { x: 0, deep: { y: 0 } };
  const point = (n: number): TweenValue => ({ x: n, deep: { y: n } });
  Utils.CatmullRom(point(0), point(1), point(2), point(3), 0.5, record);
  assert.deepEqual(record, { x: 1.5, deep: { y: 1.5 } });

  const legacy = (n: number): TweenValue => ['STRING_PROP', 'rgb(', n, ' ', n];
  assert.equal(
    Utils.CatmullRom(legacy(0), legacy(1), legacy(2), legacy(3), 0.5),
    'rgb(1 1'
  );
});

test('CatmullRom on split strings', () => {
  const v = split('1px', '2px', '3px');
  assert.equal(CatmullRom(v, 0, '1px'), '1px');
  assert.equal(CatmullRom(v, 0.5), '2px');
  assert.equal(CatmullRom(v, 1, '1px'), '3px');
  assert.equal(
    CatmullRom(v, 0.3, '1px'),
    `${CatmullRom([1, 2, 3], 0.3)}px`
  );
  const colours = split('rgb(0,0,0)', 'rgb(5,7,9)');
  assert.equal(CatmullRom(colours, 0.5), 'rgb(2,3,4)');
  const object = { width: '1px' };
  const tween = new Tween(object)
    .to({ width: ['2px', '3px'] }, 100)
    .interpolation(CatmullRom)
    .start(0);
  tween.update(50);
  assert.equal(object.width, '2px');
});

test('Utils.Reset zeroes numbers in place', () => {
  const value = { x: 1, list: [2, 'a', [3]], none: null, on: true };
  assert.equal(Utils.Reset(value), value);
  assert.deepEqual(value, { x: 0, list: [0, 'a', [0]], none: null, on: true });
  assert.equal(Utils.Reset(NaN), 0);
  assert.equal(Utils.Reset('a'), 'a');
  assert.equal(Utils.Reset(null), null);
  assert.equal(Utils.Reset(undefined), undefined);
});

test('Utils.Factorial', () => {
  assert.equal(Utils.Factorial(0), 1);
  assert.equal(Utils.Factorial(5), 120);
  assert.equal(Utils.Factorial(5), 120);
  assert.equal(Utils.Factorial(-3), 1);
  assert.equal(Utils.Factorial(NaN), 1);
  assert.equal(Utils.Factorial(2.5), 3.75);
  assert.equal(Utils.Factorial(170), 7.257415615308004e306);
  assert.equal(Utils.Factorial(170.5), 1.0700834396314365e308);
  assert.equal(Utils.Factorial(171), Infinity);
  assert.equal(Utils.Factorial(1e9), Infinity);
});

test('Utils.Bernstein', () => {
  const row = [0, 1, 2, 3, 4].map((i) => Utils.Bernstein(4, i));
  assert.deepEqual(row, [1, 4, 6, 4, 1]);
  assert.equal(Utils.Bernstein(200, 40), Infinity);
  assert.ok(Number.isNaN(Utils.Bernstein(200, 10)));
  assert.equal(Utils.Bernstein(2, 5), 2 / 120);
});

test('replaced utilities are called by the interpolations', () => {
  const original = { ...Utils };
  const calls: string[] = [];
  try {
    Utils.Bernstein = (n, i) => {
      calls.push(`B${n},${i}`);
      return original.Bernstein(n, i);
    };
    assert.equal(Bezier([0, 10], 0.5, 0), 5);
    Utils.Linear = (a, b, t, v) => {
      calls.push('L');
      return original.Linear(a, b, t, v);
    };
    Linear([[0], [2]], 0.5, [0]);
    Utils.CatmullRom = (a, b, c, d, t, v) => {
      calls.push('C');
      return original.CatmullRom(a, b, c, d, t, v);
    };
    CatmullRom([[0], [2]], 0.5, [0]);
    Utils.Reset = (value) => {
      calls.push('R');
      return original.Reset(value);
    };
    Bezier([[0], [2]], 0.5, [0]);
  } finally {
    Object.assign(Utils, original);
  }
  assert.deepEqual(calls, [
    ...['B1,0', 'B1,1', 'L', 'L', 'C', 'C'],
    ...['R', 'R', 'B1,0', 'B1,1']
  ]);
});

test('keys named like prototype members stay on the buffer', () => {
  const from = JSON.parse('{"__proto__":{"evil":0},"constructor":0}');
  const to = JSON.parse('{"__proto__":{"evil":2},"constructor":2}');
  for (const run of [Linear, Bezier, CatmullRom]) {
    const buffer = JSON.parse('{"__proto__":{"evil":0},"constructor":0}');
    run([from, to], 0.5, buffer);
    assert.equal(Object.getPrototypeOf(buffer), Object.prototype);
  }
  assert.equal('evil' in {}, false);
});

test('Factorial and Bernstein end for endless degrees', () => {
  assert.equal(Utils.Factorial(Infinity), Infinity);
  assert.ok(Number.isNaN(Utils.Bernstein(Infinity, 3)));
  assert.ok(Number.isNaN(Utils.Bernstein(1e12, 5)));
});
