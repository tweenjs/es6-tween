/**
 * Characterisation tests of `Interpolator`: they pin down the present
 * behaviour, including behaviour that is probably a bug.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import Interpolator from '../packages/es6-tween/src/Interpolator.ts';

/** Untyped view, for inputs the public signature does not allow */
const loose = Interpolator as unknown as (
  a: unknown,
  b: unknown
) => (t: number) => unknown;

describe('Interpolator', () => {
  test('strings with units, several numbers and no numbers', () => {
    const size = Interpolator('10px', '20px');
    assert.equal(size(0), '10px');
    assert.equal(size(0.5), '15px');
    assert.equal(size(1), '20px');
    assert.equal(size(1.5), '25px');
    assert.equal(size(Number.NaN), 'NaNpx');
    assert.equal(
      Interpolator('translate(0px, 0px)', 'translate(10px, 4px)')(0.5),
      'translate(5px, 2px)'
    );
    // Characters the tokenizer does not know are dropped (known bug)
    assert.equal(Interpolator('é 1 🚀', 'é 3 🚀')(0.5), ' 2 ');
    assert.equal(Interpolator('', '')(0.5), '');
  });

  test('colour channels are truncated, alpha is not', () => {
    assert.equal(
      Interpolator('#000', 'rgb(255, 255, 255)')(0.5),
      'rgb(127, 127, 127)'
    );
    assert.equal(
      Interpolator('rgba(0, 0, 0, 0)', 'rgba(9, 9, 9, 1)')(0.5),
      'rgba(4, 4, 4, 0.5)'
    );
  });

  test('relative numbers are committed each time t is 1', () => {
    const move = Interpolator('x 10', 'x +=5');
    assert.equal(move(0.5), 'x 12.5');
    assert.equal(move(1), 'x 15');
    assert.equal(move(1), 'x 20');
    assert.equal(move(0), 'x 20');
  });

  test('a shorter end string gives NaN', () => {
    assert.equal(Interpolator('1 2', '3')(0.5), '2 NaN');
  });

  test('a whole relative end value returns undefined (known bug)', () => {
    assert.equal(Interpolator('10px', '+=5')(0.5), undefined);
  });

  test('an undefined end value (known bug)', () => {
    const broken = loose('x', undefined);
    assert.deepEqual([...(broken(0) as string[])], ['x']);
    assert.throws(() => broken(0), TypeError);
  });

  test('arrays reuse one output and leave equal numbers alone', () => {
    const start = [0, 5, '1px'];
    const list = Interpolator(start, [10, 5, '3px']);
    const first = list(0.5) as unknown[];
    assert.deepEqual(first, [5, 5, '2px']);
    assert.equal(list(1), first);
    assert.notEqual(first, start);
    assert.deepEqual(first, [10, 5, '3px']);
    assert.deepEqual(Interpolator([], [])(0.5), []);
  });

  test('objects, nested values and mutation of the inputs', () => {
    const start = { x: 0, s: '10px', n: { a: 0 }, keep: true };
    const end = { x: 10, s: '20px', n: { a: 4 } };
    const out = Interpolator(start, end)(0.5);
    assert.deepEqual(out, { x: 5, s: '15px', n: { a: 2 }, keep: true });
    // Nested objects are shared with the start value, strings are tokenised
    assert.equal(out.n, start.n);
    assert.ok(Array.isArray(start.s));
  });

  test('function end values are called with t on every frame', () => {
    const seen: number[] = [];
    const out = loose(
      { x: {} },
      {
        x: (t: number) => {
          seen.push(t);
          return t * 2;
        }
      }
    );
    assert.deepEqual(out(0.5), { x: 1 });
    out(1);
    assert.deepEqual(seen, [0.5, 1]);
  });

  test('other start values give an empty object', () => {
    for (const a of [5, null, undefined, true]) {
      assert.deepEqual(loose(a, '10px')(0.5), {});
    }
    assert.throws(() => loose({ x: 1 }, null), TypeError);
    assert.throws(() => loose([1], undefined), TypeError);
  });

  test('hostile keys do not reach Object.prototype', () => {
    const before = Object.getOwnPropertyNames(Object.prototype);
    const start = JSON.parse(
      '{"__proto__":{"polluted":"1px"},"constructor":{"prototype":{"p":1}}}'
    ) as object;
    const end = JSON.parse(
      '{"__proto__":{"polluted":"2px"},"constructor":{"prototype":{"p":2}}}'
    ) as object;
    Interpolator(start, end)(0.5);
    assert.deepEqual(Object.getOwnPropertyNames(Object.prototype), before);
    assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
  });

  test('cyclic input overflows the stack at creation', () => {
    const a: Record<string, unknown> = {};
    const b: Record<string, unknown> = {};
    a['self'] = a;
    b['self'] = b;
    assert.throws(() => Interpolator(a, b), RangeError);
  });
});

describe('token lists supplied by the caller', () => {
  /** A list as `utils.decomposeString` returns it. */
  const list = (...items: Array<string | number>): Array<string | number> =>
    Object.assign(items, { isString: true });

  test('a plain list is merged in place', () => {
    const to = list('a', ' ', 5, 'px');
    const at = Interpolator('a 1px', to as unknown as string);
    assert.equal(at(0.5), 'a 3px');
    assert.deepEqual([...to], ['a ', 5, 'px']);
  });

  test('a sealed list ends in the state splice leaves it in', () => {
    // As before any performance work: the first merge throws after `splice`
    // has moved the tail, and no other merge is made
    const to = Object.seal(list('a', ' ', 5, 'px'));
    const reference = Object.seal(list('a', ' ', 5, 'px'));
    let message = '';
    try {
      reference.splice(0, 2, 'a ');
    } catch (error) {
      message = (error as Error).message;
    }
    assert.throws(() => Interpolator('a 1px', to as unknown as string), {
      name: 'TypeError',
      message
    });
    assert.deepEqual([...to], [...reference]);
  });

  test('a frozen list throws and stays as it is', () => {
    const to = Object.freeze(list('a', ' ', 5, 'px'));
    assert.throws(
      () => Interpolator('a 1px', to as unknown as string),
      TypeError
    );
    assert.deepEqual([...to], ['a', ' ', 5, 'px']);
  });
});
