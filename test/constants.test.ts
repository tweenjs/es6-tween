/**
 * Characterisation tests of `constants.ts`: they pin down what the value
 * helpers do today, oddities included, so that a faster or fixed version can
 * be told apart from an accidentally different one. Cases marked "legacy" are
 * known oddities, not promises.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Tween } from '../packages/es6-tween/src/index.ts';
import * as utils from '../packages/es6-tween/src/constants.ts';
import type {
  DecomposedString,
  StringPart,
  TweenList,
  TweenRecord,
  TweenValue
} from '../packages/es6-tween/src/constants.ts';

const { decompose, decomposeString, deepCopy, recompose, SET_NESTED } = utils;

/**
 * Builds the expected result of a split string.
 *
 * @param parts - Tokens
 * @returns The tokens with the `isString` marker
 */
const tokens = (...parts: StringPart[]): DecomposedString =>
  Object.assign(parts, { isString: true as const });

/**
 * Prepares one property and renders it at several positions.
 *
 * @param start - Start value
 * @param end - End value
 * @param positions - Progress values, used as eased and linear progress
 * @returns The value of the property after each position
 */
const play = (
  start: TweenValue,
  end: TweenValue,
  positions: readonly number[] = [0, 0.5, 1]
): TweenValue[] => {
  const obj: TweenRecord = { p: deepCopy(start) };
  const from: TweenRecord = { p: deepCopy(start) };
  const to: TweenRecord = { p: end };
  decompose('p', obj, from, to);
  return positions.map((t) => {
    recompose('p', obj, from, to, t, t);
    return deepCopy(obj['p']);
  });
};

/**
 * Prepares two strings.
 *
 * @param start - Start string
 * @param end - End string
 * @returns The prepared start and end tokens
 */
const prepare = (start: TweenValue, end: TweenValue): TweenValue[] => {
  const from: TweenRecord = { p: start };
  const to: TweenRecord = { p: end };
  assert.equal(decompose('p', {}, from, to), true);
  return [from['p'], to['p']];
};

await test('Constants keep their values', () => {
  assert.equal(utils.FRAME_MS, 50 / 3);
  assert.equal(utils.TOO_LONG_FRAME_MS, 250);
  assert.equal(utils.CHAINED_TWEENS, '_chainedTweens');
  assert.equal(utils.EVENT_CALLBACK, 'Callback');
  assert.deepEqual(
    [
      utils.EVENT_UPDATE,
      utils.EVENT_COMPLETE,
      utils.EVENT_START,
      utils.EVENT_REPEAT,
      utils.EVENT_REVERSE,
      utils.EVENT_PAUSE,
      utils.EVENT_PLAY,
      utils.EVENT_RESTART,
      utils.EVENT_STOP,
      utils.EVENT_SEEK
    ],
    [
      'update',
      'complete',
      'start',
      'repeat',
      'reverse',
      'pause',
      'play',
      'restart',
      'stop',
      'seek'
    ]
  );
  assert.equal(utils.STRING_PROP, 'STRING_PROP');
  assert.equal(utils.RGB, 'rgb(');
  assert.equal(utils.RGBA, 'rgba(');
  assert.equal(utils.NUM_REGEX.flags, 'g');
});

await test('decomposeString splits text and numbers', () => {
  const cases: [string, DecomposedString][] = [
    ['', tokens()],
    ['10px 5%', tokens(10, 'px', ' ', 5, '%')],
    ['-12.50px', tokens(-12.5, 'px')],
    ['+3', tokens(3)],
    ['-0', tokens(-0)],
    ['-.5', tokens(-0.5)],
    ['1.', tokens(1)],
    ['1.2.3', tokens(1.2, '.', 3)],
    ['1e+3 2E-2', tokens(1000, ' ', 0.02)],
    ['1e+400', tokens(Infinity)],
    ['rgb(1,2,3)', tokens('rgb(', 1, ',', 2, ',', 3, ')')],
    ['a5 +=5', tokens('a', 5, ' ', '+=5')],
    ['constructor', tokens('constructor')],
    // Legacy: an exponent needs a sign and a leading `.` is text
    ['1e5', tokens(1, 'e', 5)],
    ['.5', tokens('.', 5)],
    // Whitespace of any kind and length is text
    ['1  2\t3\u00a04', tokens(1, '  ', 2, '\t', 3, '\u00a0', 4)],
    // Every other character is text too, and so are signs without a number
    ['ease-in-out', tokens('ease-in-out')],
    ['a_b/c;é😀\ud83d٣', tokens('a_b/c;é😀\ud83d٣')],
    ['100% - 5px', tokens(100, '%', ' ', '-', ' ', 5, 'px')],
    ['a-+=5 +=px x=5', tokens('a-', '+=5', ' ', '+=px', ' ', 'x=', 5)],
    // Legacy: more than one sign, or `=` in the exponent, keeps text
    ['--5 1e+=5', tokens('--5', ' ', '1e+=5')],
    // `Infinity` is a number, with its sign
    ['x Infinity -Infinity', tokens('x', ' ', Infinity, ' ', -Infinity)]
  ];
  for (const [input, expected] of cases) {
    assert.deepEqual(decomposeString(input), expected, JSON.stringify(input));
  }
});

await test('decomposeString reads numbers exactly', () => {
  for (const text of [
    '0.1',
    '4.35',
    '1.005',
    '999999999999999',
    '0.12345678901234',
    '9007199254740993',
    '0.12345678901234567',
    '000000000000000001',
    '123456789012345678901234567890',
    '9'.repeat(400)
  ]) {
    assert.deepEqual(decomposeString(text), tokens(Number(text)), text);
    assert.deepEqual(decomposeString(`-${text}`), tokens(-Number(text)), text);
  }
});

await test('decomposeString converts whole hex colours only', () => {
  const rgb = (r: number, g: number, b: number): DecomposedString =>
    tokens('rgb(', r, ',', ' ', g, ',', ' ', b, ')');
  assert.deepEqual(decomposeString('#fff'), rgb(255, 255, 255));
  assert.deepEqual(decomposeString('#09A'), rgb(0, 153, 170));
  assert.deepEqual(decomposeString('#0a1BfE'), rgb(10, 27, 254));
  assert.deepEqual(decomposeString('#'), tokens('#'));
  assert.deepEqual(decomposeString('#ab'), tokens('#ab'));
  assert.deepEqual(decomposeString('#abcd'), tokens('#abcd'));
  assert.deepEqual(decomposeString('#abcde'), tokens('#abcde'));
  assert.deepEqual(decomposeString('#aabbccdd'), tokens('#aabbccdd'));
  assert.deepEqual(decomposeString('#ggg'), tokens('#ggg'));
  assert.deepEqual(decomposeString('#-12'), tokens('#', -12));
  assert.deepEqual(decomposeString(' #abc'), tokens(' ', '#abc'));
  assert.deepEqual(decomposeString('#abc\n'), tokens('#abc', '\n'));
});

await test('decomposeString returns other values untouched', () => {
  const list: TweenList = tokens(1, 'px');
  const values: TweenValue[] = [
    '+=10',
    '-=2.5',
    '*=2',
    'a=b',
    1,
    null,
    undefined,
    true,
    list,
    [1, '2px'],
    { a: '1px' }
  ];
  for (const value of values) {
    assert.equal(decomposeString(value), value);
  }
});

await test('decomposeString handles long runs of one character', () => {
  for (const sign of ['-', '+', '+-']) {
    const run = sign.repeat(300);
    const last = sign.slice(-1);
    assert.deepEqual(decomposeString(run), tokens(run));
    assert.deepEqual(decomposeString(`${run}5`), tokens(`${run}5`));
    assert.deepEqual(decomposeString(`a${run}b`), tokens(`a${run}b`));
    // The last sign of the run opens a relative prefix
    assert.deepEqual(
      decomposeString(`${run}=5`),
      tokens(run.slice(0, -1), `${last}=5`)
    );
  }
  const equals = `ab${'='.repeat(300)}`;
  assert.deepEqual(decomposeString(equals), tokens(equals));
  // Quadratic time would take minutes
  for (const part of ['-', '+=', '-=-', '--=', '=', '-.', '\u00a0', '-a']) {
    const text = part.repeat(200_000);
    const started = performance.now();
    assert.equal((decomposeString(`ab${text}`) as string[]).join(''), `ab${text}`);
    assert.ok(performance.now() - started < 5000, part);
  }
});

await test('decompose merges neighbours that do not change', () => {
  assert.deepEqual(prepare('10px 5px', '20px 5px'), [
    tokens(10, 'px 5px'),
    tokens(20, 'px 5px')
  ]);
  assert.deepEqual(prepare('translate(1px, 2px)', 'translate(3px, 4px)'), [
    tokens('translate(', 1, 'px, ', 2, 'px)'),
    tokens('translate(', 3, 'px, ', 4, 'px)')
  ]);
  // A changed literal keeps its own text on each side
  assert.deepEqual(prepare('a 1px', 'b 2px'), [
    tokens('a ', 1, 'px'),
    tokens('b ', 2, 'px')
  ]);
  // A number never starts a merge on the start side
  assert.deepEqual(prepare('1 5', '2 5'), [tokens(1, ' 5'), tokens(2, ' 5')]);
  // Unequal numbers of tokens
  assert.deepEqual(prepare('a 1', 'a 1px solid'), [
    tokens('a 1'),
    tokens('a 1', 'px', ' ', 'solid')
  ]);
  assert.deepEqual(prepare('a 1px solid', 'a 2'), [
    tokens('a ', 1, 'px', ' ', 'solid'),
    tokens('a ', 2)
  ]);
  assert.deepEqual(prepare('', '5px'), [tokens(), tokens(5, 'px')]);
  const same = 'a 1 '.repeat(500);
  assert.deepEqual(prepare(`${same}2`, `${same}3`), [
    tokens(same, 2),
    tokens(same, 3)
  ]);
});

await test('decompose handles every pair of kinds', () => {
  const run = (start: TweenValue, end: TweenValue): unknown[] => {
    const from: TweenRecord = { p: start };
    const to: TweenRecord = { p: end };
    const obj: TweenRecord = { p: deepCopy(start) };
    return [decompose('p', obj, from, to), from['p'], to['p']];
  };
  assert.deepEqual(run(1, 1), [true, 1, 1]);
  assert.deepEqual(run(1, 2), [false, 1, 2]);
  assert.deepEqual(run(1, '+=2'), [true, 1, '+=2']);
  assert.deepEqual(run(1, '2px'), [true, 1, tokens(2, 'px')]);
  assert.deepEqual(run(undefined, '2px'), [undefined, undefined, '2px']);
  assert.deepEqual(run({}, null), [true, {}, null]);
  assert.deepEqual(run(null, {}), [false, null, {}]);
  assert.deepEqual(run('1px', ['2px', 3]), [
    true,
    tokens(1, 'px'),
    [tokens(2, 'px'), 3]
  ]);
  assert.deepEqual(run(['STRING_PROP', 1, 'px'], '2px'), [
    true,
    [1, 'px'],
    tokens(2, 'px')
  ]);
  assert.deepEqual(run([1, 2], [3, 4]), [[false, false], [1, 2], [3, 4]]);
  assert.deepEqual(run({ a: '1px', b: 1 }, { a: '2px' }), [
    true,
    { a: tokens(1, 'px'), b: 1 },
    { a: tokens(2, 'px') }
  ]);
  // Tokens given by the user are split again from their text
  const sparse: TweenList = tokens('a', 'b');
  sparse.length = 4;
  assert.deepEqual(run(sparse, 'ab'), [true, tokens('ab'), tokens('ab')]);
});

await test('recompose interpolates numbers, lists and objects', () => {
  assert.deepEqual(play(10, 20), [10, 15, 20]);
  assert.deepEqual(play(0, 10, [-0.5, 1.5]), [-5, 15]);
  assert.deepEqual(play(0, 10, [Number.NaN]), [Number.NaN]);
  assert.deepEqual(play(1, true, [0.5]), [1]);
  assert.deepEqual(play([0, 10, 5], [10, 20, 5]), [
    [0, 10, 5],
    [5, 15, 5],
    [10, 20, 5]
  ]);
  assert.deepEqual(play({ a: 0, b: { c: 2 } }, { a: 1, b: { c: 4 } }), [
    { a: 0, b: { c: 2 } },
    { a: 0.5, b: { c: 3 } },
    { a: 1, b: { c: 4 } }
  ]);
  assert.deepEqual(play({ a: '0px' }, { a: '10px' }, [0.5]), [{ a: '5px' }]);
});

await test('recompose interpolates strings', () => {
  assert.deepEqual(play('10px', '20px'), ['10px', '15px', '20px']);
  assert.deepEqual(play('translate(0px, -5px)', 'translate(1px, 5px)'), [
    'translate(0px, -5px)',
    'translate(0.5px, 0px)',
    'translate(1px, 5px)'
  ]);
  // Red, green and blue are integers, the alpha channel is not
  assert.deepEqual(
    play('rgba(0, 0, 0, 0)', 'rgba(255, 101, 3, 1)', [0.5]),
    ['rgba(127, 50, 1, 0.5)']
  );
  assert.deepEqual(play('#000', '#ff8800', [0.5]), ['rgb(127, 68, 0)']);
  // Text comes from the start value
  assert.deepEqual(play('solid 1px', 'dotted 3px', [1]), ['solid 3px']);
  // Different layouts: numbers pair up in order, one without partner stays
  assert.deepEqual(play('10px 5px', '20px', [0.5]), ['15px 5px']);
  assert.deepEqual(play('5 5', 'a5 15', [0.5]), ['5 10']);
  assert.deepEqual(play('#fff', 'rgb(0,0,0)', [0.5]), ['rgb(127, 127, 127)']);
  assert.deepEqual(play('10px', 'none', [0.5]), ['10px']);
  assert.deepEqual(play('10px', '+=5', [0.5, 1]), ['12.5px', '15px']);
  // A number stays a number
  assert.deepEqual(play(10, '20px', [0.5]), [15]);
  assert.deepEqual(play(10, '/', [0.5]), [10]);
  // No character is lost
  assert.deepEqual(play('url(a_b/c-d.png) 1', 'url(a_b/c-d.png) 2', [0.5]), [
    'url(a_b/c-d.png) 1.5'
  ]);
  assert.deepEqual(play('calc(100% - 10px)', 'calc(50% - 20px)', [0.5]), [
    'calc(75% - 15px)'
  ]);
  assert.deepEqual(play('10px  20px', '30px  40px', [0.5]), ['20px  30px']);
  assert.deepEqual(play('é 1 🚀', 'é 3 🚀', [0.5]), ['é 2 🚀']);
});

await test('recompose commits relative values at the end', () => {
  const obj: TweenRecord = { n: 0, s: '' };
  const from: TweenRecord = { n: 5, s: '10px' };
  const to: TweenRecord = { n: '-=2.5', s: 'x+=4px' };
  assert.equal(recompose('n', obj, from, to, 0.5, 0.5), 3.75);
  assert.equal(from['n'], 5);
  assert.equal(recompose('n', obj, from, to, 1, 1), 2.5);
  assert.equal(from['n'], 2.5);
  assert.equal(recompose('n', obj, from, to, 1, 1), 0);

  const start = tokens('x', 10, 'px');
  const end = tokens('x', '+=4', 'px');
  assert.equal(recompose(0, 0, start, end, 0.5, 0.5, true), 'x12px');
  assert.deepEqual(start, tokens('x', 10, 'px'));
  assert.equal(recompose(0, 0, start, end, 1, 1, true), 'x14px');
  assert.deepEqual(start, tokens('x', 14, 'px'));
});

await test('recompose reads every form of relative value', () => {
  const amount = (value: string): TweenValue =>
    recompose('p', {}, { p: 0 }, { p: value }, 1);
  assert.equal(amount('+=10'), 10);
  assert.equal(amount('-=10'), -10);
  assert.equal(amount('+=.5'), 0.5);
  assert.equal(amount('-=1e2'), -100);
  assert.equal(amount('+=5px'), 5);
  assert.equal(amount('+='), Number.NaN);
  assert.equal(amount('+=-5'), Number.NaN);
  assert.equal(amount('+==5'), Number.NaN);
  assert.equal(amount('*=2'), Number.NaN);
  // Legacy: without an operator the second character is dropped
  assert.equal(amount('123'), 13);
});

await test('recompose handles missing and computed end values', () => {
  const obj: TweenRecord = { p: 'old' };
  assert.equal(recompose('p', obj, { p: 1 }, {}, 0.5), 1);
  assert.equal(recompose('p', obj, {}, { p: 2 }, 0.5), 2);
  assert.equal(recompose('p', obj, { p: 'a' }, { p: 'b' }, 0.5), 'b');
  assert.equal(recompose('p', obj, { p: 3 }, { p: 3 }, 0.5), 3);
  assert.equal(recompose('p', obj, { p: null }, { p: {} }, 0.5), 'old');
  // None of these write to the object
  assert.equal(obj['p'], 'old');
  const twice = (t: number): number => t * 2;
  assert.equal(recompose('p', obj, { p: true }, { p: twice }, 0.25), 0.5);
  assert.equal(obj['p'], 0.5);
  assert.throws(
    () => recompose('p', {}, { p: [1] }, { p: [2] }, 0.5),
    TypeError
  );
});

await test('isRGBColor finds the channels of a colour', () => {
  const channels = (
    list: readonly TweenValue[],
    opening?: string
  ): number[] => [
    ...list.keys()
  ].filter((i) => utils.isRGBColor(list, i, opening));
  const rgb = ['rgb(', 1, ', ', 2, ', ', 3, ', ', 4];
  const rgba = [9, 'rgba(', 1, ', ', 2, ', ', 3, ', ', 0.5, ')'];
  assert.deepEqual(channels(rgb), [1, 3, 5]);
  assert.deepEqual(channels(rgb, utils.RGBA), []);
  assert.deepEqual(channels(rgba), []);
  assert.deepEqual(channels(rgba, utils.RGBA), [2, 4, 6]);
  assert.deepEqual(channels([1, 2, 3, 4, 5, 6]), []);
  for (const i of [-1, 8, Number.NaN, 0.5]) {
    assert.equal(utils.isRGBColor(rgb, i), false);
  }
});

await test('deepCopy copies objects and shares the rest', () => {
  const inner = { c: 1 };
  const fn = (t: number): number => t;
  const source = { a: inner, b: [inner, 2], f: fn, u: undefined };
  const copy = deepCopy(source) as typeof source;
  assert.deepEqual(copy, source);
  assert.notEqual(copy.a, inner);
  // What an array holds is copied too: a shared object would be start value
  // and output at once
  assert.notEqual(copy.b, source.b);
  assert.notEqual(copy.b[0], inner);
  assert.equal(copy.f, fn);
  const node = { nodeType: 1 };
  assert.equal(deepCopy(node), node);
  // Legacy: `null` becomes an object, the string marker of a list is lost
  assert.deepEqual(deepCopy(null), {});
  assert.deepEqual(deepCopy(tokens(1, 'px')), [1, 'px']);
  // Lists hand class instances on as they are, plain objects are copied
  const date = new Date(0);
  const plain = { x: 1 };
  const list = deepCopy([date as never, plain, [date as never]]) as unknown[];
  assert.equal(list[0], date);
  assert.notEqual(list[1], plain);
  assert.deepEqual(list[1], plain);
  assert.equal((list[2] as unknown[])[0], date);
  assert.equal(deepCopy('a'), 'a');
  assert.equal(deepCopy(undefined), undefined);
});

await test('SET_NESTED expands dotted and indexed keys in place', () => {
  const cases: [object, object][] = [
    [{ x: 1 }, { x: 1 }],
    [{ 'a.b': 1 }, { a: { b: 1 } }],
    [{ 'a.b.c': 1, 'a.d': 2 }, { a: { b: { c: 1 }, d: 2 } }],
    [{ 'a[0]': 1, 'a[1]': 2 }, { a: [1, 2] }],
    [{ 'a.b': 1, a: { b: 0, c: 3 } }, { a: { b: 1, c: 3 } }],
    [{ p: { 'x.y': 1 } }, { p: { x: { y: 1 } } }],
    [{ p: { q: { 'x.y': 1 } } }, { p: { q: { x: { y: 1 } } } }],
    [{ 'a.b[0].c': 1 }, { a: { b: [{ c: 1 }] } }],
    [{ 'a[0][1]': 1 }, { a: [Object.assign([], { 1: 1 })] }],
    // A value that can hold nothing gives way
    [{ a: null, 'a.b': 1 }, { a: { b: 1 } }],
    [{ a: 5, 'a.b': 1 }, { a: { b: 1 } }],
    // A list keeps its elements
    [Object.assign([{ x: 1 }, 2], { '0.x': 5 }), [{ x: 5 }, 2]],
    // Legacy: keys below the third level stay
    [
      { p: { q: { r: { 'x.y': 1 } } } },
      { p: { q: { r: { 'x.y': 1 } } } }
    ]
  ];
  for (const [input, expected] of cases) {
    const label = JSON.stringify(input);
    assert.equal(SET_NESTED(input), input);
    assert.deepEqual(input, expected, label);
  }
  for (const value of [undefined, null, 5, 'a.b', true]) {
    assert.equal(SET_NESTED(value), value);
  }
  assert.throws(() => SET_NESTED(Object.freeze({ 'a.b': 1 })), TypeError);
});

/** Objects shared by the whole program that must never change. */
const SHARED: readonly object[] = [
  Object.prototype,
  Array.prototype,
  Function.prototype,
  Object,
  Array,
  Object.prototype.toString,
  Object.prototype.hasOwnProperty
];

/**
 * Runs code and fails when it leaves a property on a shared object. Such a
 * property is removed again, so that one failure does not cause others.
 *
 * @param label - Text of the failure
 * @param code - Code to run
 */
const keepsShared = (label: string, code: () => void): void => {
  const before = SHARED.map((object) => new Set(Reflect.ownKeys(object)));
  try {
    code();
  } finally {
    const added = SHARED.flatMap((object, i) =>
      Reflect.ownKeys(object).filter((key) => {
        const isNew = !before[i]?.has(key);
        return isNew && Reflect.deleteProperty(object, key);
      })
    );
    assert.deepEqual(added, [], label);
  }
};

await test('isUnsafeKey knows the three names', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    assert.equal(utils.isUnsafeKey(key), true, key);
  }
  for (const key of ['', 'x', '__proto_', 'prototypf', 'constructos', 'a.__proto__']) {
    assert.equal(utils.isUnsafeKey(key), false, key);
  }
});

await test('Security: a list as a key counts as the name it turns into', () => {
  // `obj[['__proto__']]` reads the same property as `obj.__proto__`
  const key = ['__proto__'] as unknown as string;
  assert.equal(utils.isUnsafeKey(key), true);
  assert.equal(utils.isUnsafeKey(['x'] as unknown as string), false);
  const payload = (): Record<string, unknown> =>
    Object.defineProperty({}, '__proto__', {
      value: { polluted: 5 },
      enumerable: true,
      configurable: true,
      writable: true
    }) as Record<string, unknown>;
  try {
    const target = {};
    const from = {};
    utils.decompose(key, target, from, payload() as never);
    utils.recompose(key, target, from, payload() as never, 1, 1);
    utils.recompose(key, target, payload() as never, payload() as never, 1, 1);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  } finally {
    delete (Object.prototype as unknown as Record<string, unknown>).polluted;
  }
});

await test('Security: dotted keys cannot reach shared objects', () => {
  for (const key of [
    '__proto__.p',
    '__pro]to__.p',
    '_]_proto__.p',
    '__proto__[p]',
    '__proto__[0]',
    'constructor.p',
    'constructor.prototype.p',
    'a.__proto__.p',
    'a.b.__proto__.p',
    'a[0].__proto__.p',
    'a[0].constructor.prototype.p',
    'a.constructor.prototype.p',
    'toString.p',
    'hasOwnProperty.call'
  ]) {
    for (const make of [
      (): object => ({ [key]: 1 }),
      (): object => ({ a: { [key]: 1 } }),
      (): object => ({ a: { b: { [key]: 1 } } })
    ]) {
      const label = JSON.stringify(make());
      keepsShared(label, () => SET_NESTED(make()));
      keepsShared(`end ${label}`, () => {
        const tween = new Tween({ x: 0, a: { b: {} } }).to(make(), 10).start(0);
        tween.update(5);
        tween.update(10);
      });
      keepsShared(`start ${label}`, () => {
        new Tween(make()).to({ x: 1 }, 10).start(0).update(5);
      });
    }
  }
  assert.deepEqual(SET_NESTED({ '__proto__.p': 1, 'a.b': 1 }), { a: { b: 1 } });
});

await test('Security: own keys from JSON cannot reach shared objects', () => {
  const values = ['5', '"5px"', '["a","b"]', '{"p":1}', '{"p":"1px"}', '[["1"]]'];
  for (const key of ['__proto__', 'constructor', 'prototype', 'toString']) {
    for (const a of values) {
      for (const b of [...values, undefined]) {
        const flat = (v?: string): TweenRecord =>
          JSON.parse(v ? `{"${key}":${v}}` : '{}') as TweenRecord;
        const deep = (v?: string): TweenRecord => ({ n: flat(v) });
        const label = `${key}: ${a} to ${b}`;
        keepsShared(label, () => {
          recompose(key, {}, flat(a), flat(b), 0.5, 0.5);
          recompose('n', { n: {} }, deep(a), deep(b), 0.5, 0.5);
          for (const obj of [{ n: {} }, deep(a)]) {
            const from = deep(a);
            const to = deep(b);
            decompose('n', obj, from, to);
          }
          const tween = new Tween(deep(a)).to(deep(b), 10).start(0);
          tween.update(5);
          tween.update(10);
        });
      }
    }
  }
  const copy = deepCopy(JSON.parse('{"__proto__":{"admin":1},"x":1}')) as object;
  assert.equal(Object.getPrototypeOf(copy), Object.prototype);
  assert.deepEqual(copy, { x: 1 });
});

await test('constructor and prototype are plain names on an own value', () => {
  const object = { a: { constructor: 0, prototype: { x: 0 } } };
  new Tween(object)
    .to({ a: { constructor: 10, prototype: { x: 4 } } }, 10)
    .start(0)
    .update(5);
  assert.deepEqual(object, { a: { constructor: 5, prototype: { x: 2 } } });
  // Not when the name is only inherited, or leads to a class
  class Item {
    static limit = 1;
    x = 0;
  }
  const item = { a: new Item(), type: Item };
  new Tween(item)
    .to({ a: { x: 2, constructor: { limit: 9 } }, type: { prototype: { x: 9 } } }, 10)
    .start(0)
    .update(10);
  assert.equal(item.a.x, 2);
  assert.equal(Item.limit, 1);
  assert.equal(Object.hasOwn(Item.prototype, 'x'), false);
});

await test('tweens can share one end object', () => {
  const end = { l: ['20px 5px'], n: { s: '20px 5px' } };
  const a = { l: ['10px 5px'], n: { s: '10px 5px' } };
  const b = { l: ['0px 1px'], n: { s: '0em 1em 7em' } };
  const tweens = [a, b].map((object) => new Tween(object).to(end, 100).start(0));
  for (const time of [25, 50]) {
    tweens.forEach((tween) => tween.update(time));
  }
  assert.deepEqual(a, { l: ['15px 5px'], n: { s: '15px 5px' } });
  assert.deepEqual(b, { l: ['10px 3px'], n: { s: '10em 3em 7em' } });
});

await test('nested lists start every frame from the start value', () => {
  const object = { l: [[0], { x: 0 }] };
  const tween = new Tween(object).to({ l: [[10], { x: 10 }] }, 100).start(0);
  tween.update(50);
  tween.update(50);
  assert.deepEqual(object, { l: [[5], { x: 5 }] });
});

await test('deeply nested lists are prepared once per level', () => {
  const nest = (v: number): TweenValue =>
    JSON.parse('['.repeat(60) + v + ']'.repeat(60)) as TweenValue;
  let calls = 0;
  const leaf = {
    /** Counts how often the end value is walked. */
    get x(): number {
      calls++;
      if (calls > 1000) {
        throw new Error('walked too often');
      }
      return 1;
    }
  };
  let end: TweenValue = [leaf];
  let start: TweenValue = [{ x: 0 }];
  for (let i = 0; i < 40; i++) {
    end = [end];
    start = [start];
  }
  decompose('p', { p: start }, { p: start }, { p: end });
  assert.ok(calls > 0 && calls < 10);
  const [half] = play(nest(0), nest(10), [0.5]) as [TweenList];
  assert.equal(JSON.stringify(half).replace(/\D/g, ''), '5');
});

await test('values that contain themselves', () => {
  interface Item {
    x: number;
    parent?: Item;
    child?: Item;
  }
  const loop = (x: number): Item => {
    const item: Item = { x };
    const child: Item = { x: x + 1, parent: item };
    item.child = child;
    item.parent = item;
    return item;
  };
  const copy = deepCopy(loop(0) as never) as unknown as Item;
  assert.equal(copy.parent, copy);
  assert.equal(copy.child?.parent, copy);
  const object = { item: loop(0) };
  const tween = new Tween(object).to({ item: loop(10) }, 10).start(0);
  tween.update(2);
  tween.update(5);
  assert.equal(object.item.x, 5);
  assert.equal(object.item.child?.x, 6);
  const partly = { item: loop(0) };
  new Tween(partly).to({ item: { x: 10, parent: { x: 10 } } }, 10).start(0).update(5);
  assert.equal(partly.item.x, 5);
});

await test('a path cannot make a list endlessly long', () => {
  const keys = [
    'x[4294967294]',
    'x[4294967294].y',
    'x[0][100000]',
    'list.length',
    'list.4294967294'
  ];
  for (const key of keys) {
    const to = SET_NESTED({ list: [1], [key]: 4294967295 }) as TweenRecord;
    const longest = JSON.stringify(to).length;
    assert.ok(longest < 100, key);
    assert.deepEqual(to.list, [1], key);
  }
  // Without a list in the target this used to run out of memory
  const object = { x: 0, y: 0 };
  new Tween(object).to({ 'x[4294967294]': 1, y: 10 }, 10).start(0).update(5);
  assert.equal(object.y, 5);
});

await test('a path still reaches far items of a list', () => {
  const near = SET_NESTED({ 'x[5000]': 1 }) as unknown as { x: number[] };
  assert.equal(near.x.length, 5001);
  const long = { list: Array.from({ length: 100_002 }, () => 0) };
  const far = SET_NESTED({ ...long, 'list[100001]': 7 });
  assert.equal(far.list[100_001], 7);
});
