/**
 * Characterisation tests of `Interpolator`: they pin down the present
 * behaviour, including behaviour that is probably a bug.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import Interpolator from '../packages/es6-tween/src/Interpolator.ts';
import Tween from '../packages/es6-tween/src/Tween.ts';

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
    assert.equal(Interpolator('é 1 🚀', 'é 3 🚀')(0.5), 'é 2 🚀');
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

  test('a number without a partner keeps its value', () => {
    assert.equal(Interpolator('1 2', '3')(0.5), '2 2');
    assert.equal(Interpolator('5 5', 'a5 15')(0.5), '5 10');
  });

  test('a whole relative end value moves the first number', () => {
    const move = Interpolator('10px', '+=5');
    assert.equal(move(0.5), '12.5px');
    assert.equal(move(1), '15px');
  });

  test('a start string with a number or without an end value', () => {
    assert.equal(loose('10px', 20)(0.5), '15px');
    for (const end of [undefined, null, true, [1], {}, (): number => 1]) {
      const still = loose('10px', end);
      assert.equal(still(0), '10px');
      assert.equal(still(1), '10px');
    }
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

  test('objects and nested values', () => {
    const start = { x: 0, s: '10px', n: { a: 0 }, keep: true };
    const end = { x: 10, s: '20px', n: { a: 4 } };
    const out = Interpolator(start, end)(0.5);
    assert.deepEqual(out, { x: 5, s: '15px', n: { a: 2 }, keep: true });
    // Nested objects of the output are those of the start value
    assert.equal(out.n, start.n);
    assert.equal(start.s, '10px');
  });

  test('every frame starts from the start value', () => {
    const move = Interpolator({ n: { a: 0 }, l: [[0]] }, { n: { a: 4 }, l: [[8]] });
    move(0.5);
    move(1);
    assert.deepEqual(move(0.5), { n: { a: 2 }, l: [[4]] });
  });

  test('values can be used by several interpolators', () => {
    const a = { s: '10px 5px' };
    const b = { s: '20px 5px' };
    const c = { s: '30px 15px' };
    const parts = [Interpolator(a, b), Interpolator(b, c), Interpolator(a, c), Interpolator(a, b)];
    assert.deepEqual(
      parts.map((part) => part(0.5).s),
      ['15px 5px', '25px 10px', '20px 10px', '15px 5px']
    );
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

  test('own __proto__ and built-in names in the data', () => {
    const before = Reflect.ownKeys(Object.prototype).length;
    for (const key of ['__proto__', 'constructor', 'toString']) {
      for (const value of ['["a","b"]', '{"p":1}', '"1px"', '1']) {
        const start = JSON.parse(`{"${key}":${value},"x":0}`) as object;
        const end = JSON.parse('{"x":10}') as object;
        const out = loose(start, end)(0.5) as Record<string, unknown>;
        assert.equal(out['x'], 5);
        assert.equal(Reflect.ownKeys(Object.prototype).length, before, key);
        assert.equal(Object.getPrototypeOf(out), Object.prototype);
      }
    }
    const out = loose(
      JSON.parse('{"__proto__":{"admin":1},"s":"1px"}'),
      JSON.parse('{"__proto__":{"admin":3},"s":"3px"}')
    )(0.5);
    assert.deepEqual(Reflect.ownKeys(out as object), ['s']);
  });

  test('cyclic input', () => {
    const make = (x: number): Record<string, unknown> => {
      const value: Record<string, unknown> = { x };
      value['self'] = value;
      return value;
    };
    const out = loose(make(0), make(10));
    assert.equal((out(0.5) as { x: number }).x, 5);
    const from: unknown[] = [0];
    const to: unknown[] = [10];
    from.push(from);
    to.push(to);
    assert.equal((loose(from, to)(0.5) as unknown[])[0], 5);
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

test('colours written with spaces keep whole channels everywhere', () => {
  for (const [from, to, middle] of [
    ['rgb( 0 , 0 , 0 )', 'rgb( 5 , 7 , 9 )', 'rgb( 2 , 3 , 4 )'],
    ['rgba( 0 , 0 , 0 , 0 )', 'rgba( 5 , 7 , 9 , 1 )', 'rgba( 2 , 3 , 4 , 0.5 )'],
    ['rgb(  0, 0, 0)', 'rgb(5,7,9)', 'rgb(  2, 3, 4)']
  ] as const) {
    assert.equal(Interpolator(from, to)(0.5), middle);
    const object = { color: from as string, nested: { color: from as string } };
    new Tween(object)
      .to({ color: to, nested: { color: to } }, 100)
      .start(0)
      .update(50);
    assert.deepEqual(object, { color: middle, nested: { color: middle } });
  }
  const list = { color: 'rgb( 0 , 0 , 0 )' };
  new Tween(list).to({ color: ['rgb( 5 , 7 , 9 )'] }, 100).start(0).update(50);
  assert.equal(list.color, 'rgb( 2 , 3 , 4 )');
  // Other functions keep their fractions
  assert.equal(Interpolator('rotate( 0 )', 'rotate( 5 )')(0.5), 'rotate( 2.5 )');
});
