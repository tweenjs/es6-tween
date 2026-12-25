/**
 * Tests of `Tween`: events, relative end values and the preparation of values.
 * Run with `node --test`; imports the TypeScript source, so no build is needed.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import {
  Interpolator,
  Tween,
  getAll,
  removeAll,
  update,
  type AnyTween,
  type TweenOptions
} from '../packages/es6-tween/src/index.ts';
import { relative } from '../packages/es6-tween/src/tokens.ts';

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

describe('relative end values', () => {
  /** What the library computed before `relative` parsed the digits itself. */
  const reference = (value: string): number =>
    parseFloat(value[0] + value.substr(2));

  test('equal parseFloat bit for bit', () => {
    const odd = [
      '', '+', '-', '+=', '-=', '+=.5', '-=.5', '+=1.', '-=1.', '+=.', '-=.',
      '-=0', '+=0', '-=0.0', '-=.0', '-=0px', '-=0e5', '+=10px', '+=10em',
      '+=1e', '+=1e3', '+=1E-3', '+=1e+2', '+=1e+', '+=1e400', '+=5e-324',
      '+=Infinity', '-=Infinity', '+=NaN', '+= 5', '+=+5', '-=-2', '+=0x10',
      '+=1..5', '+=1.5.5', '100px', '5=3', '1e5', '*=3', 'x', '+\ud8005',
      '+=999999999999999', '+=1000000000000000', '+=9007199254740993',
      '+=0.30000000000000004', '+=123456789.123456789',
      '+=.000000000000001', '+=.0000000000000001', `+=${'0'.repeat(400)}1`
    ];
    for (const value of odd) {
      assert.ok(
        Object.is(relative(value), reference(value)),
        `${JSON.stringify(value)}: ${relative(value)}`
      );
    }
    for (let i = 0; i < 20000; i++) {
      const value = `${i % 2 ? '+=' : '-='}${(i * 7919) / 10 ** (i % 13)}`;
      assert.ok(Object.is(relative(value), reference(value)), value);
    }
  });

  test('move a number, and again on every repeat', () => {
    const object: { x: number | string; y: number | string } = { x: 1, y: 0 };
    const tween = new Tween(object)
      .to({ x: '+=10', y: '-=2.5' }, 100)
      .repeat(1)
      .start(0);
    tween.update(50);
    assert.deepEqual(object, { x: 6, y: -1.25 });
    tween.update(100);
    assert.deepEqual(object, { x: 11, y: -2.5 });
    tween.update(150);
    assert.deepEqual(object, { x: 16, y: -3.75 });
  });

  test('work inside strings', () => {
    const at = Interpolator('left 10px 4em', 'left +=20px -=1.5em');
    assert.equal(at(0.5), 'left 20px 3.25em');
    const object = { a: 'left 10px 4em' };
    new Tween(object).to({ a: 'left +=20px -=1.5em' }, 100).start(0).update(50);
    assert.equal(object.a, 'left 20px 3.25em');
  });
});

describe('preparation of values', () => {
  test('number pairs are left alone, mixed pairs are prepared', () => {
    const object: Record<string, unknown> = { n: 1, same: 3, s: '1px', m: 2 };
    const end: Record<string, unknown> = { n: 5, same: 3, s: '5px', m: '6px' };
    const tween = new Tween(object).to(end, 100).start(0);
    tween.update(0);
    // `same` has equal ends: nothing to tween
    assert.deepEqual(Object.keys(tween._valuesStart), ['n', 's', 'm']);
    assert.equal((tween._valuesStart as Record<string, unknown>)['n'], 1);
    assert.equal(end['n'], 5);
    assert.ok(Array.isArray(end['s']));
    tween.update(50);
    assert.equal(object['n'], 3);
    assert.equal(object['s'], '3px');
    assert.equal(object['same'], 3);
  });
});

describe('the first update', () => {
  const draws: Array<[unknown, number]> = [];
  beforeEach(() => {
    draws.length = 0;
    Tween.Renderer = {
      init() {},
      update(object, elapsed) {
        draws.push([{ ...object }, elapsed]);
      }
    };
  });
  afterEach(() => {
    Tween.Renderer = undefined;
  });

  test('draws, also when it is the only one', () => {
    const tween = new Tween({ nodeType: 1 }, { x: 0 }).to({ x: 10 }, 10);
    tween.start(0).update(5);
    tween.update(10);
    assert.deepEqual(draws, [[{ x: 5 }, 0.5], [{ x: 10 }, 1]]);
    draws.length = 0;
    new Tween({ nodeType: 1 }, { x: 0 }).to({ x: 10 }, 0).start(0).update(0);
    assert.deepEqual(draws, [[{ x: 10 }, 1]]);
  });

  test('does not draw before the delay is over', () => {
    const tween = new Tween({ nodeType: 1 }, { x: 0 }).to({ x: 10 }, 10);
    tween.delay(100).start(0).update(50);
    assert.deepEqual(draws, []);
  });

  test('uses the start values read from the node', () => {
    const tween = new Tween({ nodeType: 1 });
    tween.InitialValues = () => ({ x: 2 });
    const started: unknown[] = [];
    tween.on('start', (object) => started.push({ ...object }));
    tween.to({ x: 4 }, 10).start(0).update(5);
    assert.deepEqual(started, [{ x: 2 }]);
    assert.deepEqual(draws, [[{ x: 3 }, 0.5]]);
  });
});

describe('once', () => {
  test('a listener that emits its own event runs once', () => {
    const tween = new Tween({ x: 0 });
    const calls: string[] = [];
    tween.once('ping', () => {
      calls.push('once');
      tween.emit('ping');
    });
    tween.on('ping', () => calls.push('on'));
    tween.emit('ping').emit('ping');
    assert.deepEqual(calls, ['once', 'on', 'on']);
  });

  test('a listener that throws is removed as well', () => {
    const tween = new Tween({ x: 0 });
    let calls = 0;
    tween.once('ping', () => {
      calls++;
      throw new Error('listener');
    });
    assert.throws(() => tween.emit('ping'), /listener/);
    tween.emit('ping');
    assert.equal(calls, 1);
  });

  test('a listener added inside fires in the same round', () => {
    const tween = new Tween({ x: 0 });
    let calls = 0;
    tween.once('ping', () => void tween.on('ping', () => calls++));
    tween.emit('ping');
    assert.equal(calls, 1);
  });
});

describe('times that are negative or no number', () => {
  const cases: Array<[string, TweenOptions]> = [
    ['negative duration', { duration: -100 }],
    ['negative duration, repeated', { duration: -5, repeat: 3, yoyo: true }],
    ['NaN duration', { duration: NaN }],
    ['text as duration', JSON.parse('{"duration":"abc"}') as TweenOptions],
    ['NaN delay', { duration: 10, delay: NaN }],
    ['text as delay', JSON.parse('{"duration":10,"delay":"x"}') as TweenOptions]
  ];
  for (const [name, options] of cases) {
    test(`${name}: the tween ends on its target`, () => {
      const object = { x: 0 };
      const calls: string[] = [];
      const next = new Tween({ y: 0 }).to({ y: 1 }, 10);
      new Tween(object)
        .to({ x: 1 }, options)
        .on('complete', () => calls.push('complete'))
        .chainedTweens(next as unknown as AnyTween)
        .start(0);
      update(1);
      assert.equal(object.x, 1);
      assert.deepEqual(calls, ['complete']);
      assert.deepEqual(getAll(), [next]);
      // A chained tween starts one (valid) duration later, as always
      assert.equal(next._startTime, options.duration === 10 ? 11 : 1);
    });
  }

  test('a negative duration still waits for the delay', () => {
    const object = { x: 0 };
    new Tween(object).to({ x: 1 }, -10).delay(50).start(0);
    update(49);
    assert.equal(object.x, 0);
    update(50);
    assert.equal(object.x, 1);
    assert.equal(getAll().length, 0);
  });

  test('a frame without a time is skipped', () => {
    const object = { x: 0 };
    const tween = new Tween(object).to({ x: 10 }, 10).start(0);
    tween.update(5);
    assert.equal(tween.update(NaN), true);
    assert.equal(object.x, 5);
    tween.update(8);
    assert.equal(object.x, 8);
  });
});

describe('keys that lead to a prototype or class', () => {
  /**
   * Parses end values, as an application does with foreign data.
   *
   * @param json - The values
   * @returns The parsed object; `__proto__` is an own key of it
   */
  const parse = (json: string): object => JSON.parse(json) as object;
  const PROTO_LIST = '{"x":10,"__proto__":[{"isAdmin":true},{"isAdmin":true}]}';

  test('are not animated', () => {
    class Item {
      static limits: { max: number } = { max: 1 };
      x = 0;
    }
    const shared = { pos: 1 };
    const run = (object: object, json: string): void => {
      const tween = new Tween(object).to(parse(json), 10).start(0);
      tween.update(5);
      tween.update(10);
    };
    run(Object.create(shared) as object, '{"__proto__":{"pos":9}}');
    assert.deepEqual(shared, { pos: 1 });
    const list = '[{"limits":{"max":0}},{"limits":{"max":9}}]';
    run(new Item(), `{"constructor":${list}}`);
    run(Item, `{"prototype":{"x":5},"constructor":${list}}`);
    assert.deepEqual(Item.limits, { max: 1 });
    const user = { x: 0 };
    run(user, PROTO_LIST);
    assert.equal(Reflect.get(user, 'isAdmin'), undefined);
    assert.equal(Object.getPrototypeOf(user), Object.prototype);
    assert.equal(user.x, 10);
  });

  test('are dropped from new targets of a running tween', () => {
    const user = { x: 0 };
    const tween = new Tween(user).to({ x: 1 }, 10).start(0);
    tween.update(1);
    tween.to(parse(PROTO_LIST), 10).update(5);
    assert.equal(user.x, 5);
    assert.equal(Object.getPrototypeOf(user), Object.prototype);
  });

  test('are dropped from start values joining those of a node', () => {
    const node = { nodeType: 1 };
    const { object } = new Tween(node, { x: 0 });
    new Tween(node, parse('{"y":1,"__proto__":{"isAdmin":true}}'));
    assert.deepEqual(object, { x: 0, y: 1 });
    assert.equal(Object.getPrototypeOf(object), Object.prototype);
  });

  test('leave the values of the caller alone', () => {
    const to = parse(PROTO_LIST);
    new Tween({ x: 0 }).to(to, 10).start(0).update(5);
    assert.equal(JSON.stringify(to), PROTO_LIST);
  });
});

describe('options parsed from JSON', () => {
  test('never call what every object inherits', () => {
    const names = Object.getOwnPropertyNames(Object.prototype);
    for (const name of names.filter((n) => n !== '__proto__')) {
      const tween = new Tween({ x: 0 });
      // An own method cannot be told apart here, so watch the inherited one
      let called = false;
      Object.defineProperty(tween, name, { value: () => (called = true) });
      tween.to({ x: 1 }, { [name]: ['x', 'y'], duration: 7 });
      assert.equal(called, false, name);
      assert.equal(tween._duration, 7);
    }
  });

  test('cannot stop the tweens behind them', () => {
    for (const json of [
      '{"constructor":1}',
      '{"__defineGetter__":["x","y"]}',
      '{"on":["update","x"]}',
      '{"once":["update",1]}',
      '{"easing":{"x":1}}',
      '{"easing":null}'
    ]) {
      const first = { x: 0 };
      const other = { x: 0 };
      const options = JSON.parse(json) as TweenOptions;
      new Tween(first).to({ x: 1000 }, options).start(0);
      new Tween(other).to({ x: 10 }, 10).start(0);
      update(5);
      assert.deepEqual([first.x, other.x], [5, 5], json);
      removeAll();
    }
  });

  test('easing maps are read without inherited methods', () => {
    const object = { toString: 0, x: 0 } as unknown as Record<string, number>;
    const easing = { x: (k: number) => k * k };
    new Tween(object).to({ toString: 10, x: 10 }, 10).easing(easing).start(0);
    update(5);
    assert.deepEqual({ ...object }, { toString: 5, x: 2.5 });
  });
});

describe('end values given to several tweens', () => {
  test('lists are not changed and every tween gets its own start', () => {
    const to = { x: [5, 10], s: Object.freeze(['5px', '10px']) };
    const objects = [0, 4].map((x) => ({ x, s: `${x}px` }));
    for (const object of objects) {
      new Tween(object).to(to, 10).start(0);
    }
    update(5);
    assert.deepEqual(objects, [{ x: 5, s: '5px' }, { x: 5, s: '5px' }]);
    update(2.5);
    assert.deepEqual(objects, [{ x: 2.5, s: '2.5px' }, { x: 4.5, s: '4.5px' }]);
    assert.deepEqual(to, { x: [5, 10], s: ['5px', '10px'] });
  });
});

describe('values of several runs', () => {
  test('tweens can share end values with text', () => {
    const to = { width: '100px', at: { left: '10%' } };
    const boxes = [0, 1, 2].map((i) => ({
      width: `${i}px`,
      at: { left: `${i}%` }
    }));
    const tweens = boxes.map((box) => new Tween(box).to(to, 100).start(0));
    for (const tween of tweens) {
      tween.update(50);
    }
    assert.deepEqual(
      boxes.map((box) => `${box.width} ${box.at.left}`),
      ['50px 5%', '50.5px 5.5%', '51px 6%']
    );
    // A number stays a number, for the first tween and for the next ones
    const numbers = [{ width: 0 }, { width: 10 }];
    const mixed = { width: '100px' };
    for (const box of numbers) {
      new Tween(box).to(mixed, 100).start(0).update(50);
    }
    assert.deepEqual(numbers, [{ width: 50 }, { width: 55 }]);
  });

  test('a restarted tween begins with the values it had', () => {
    const point = { x: 0, label: '0px' };
    const object = { point, list: [0, [0]], text: '1px' };
    const tween = new Tween(object)
      .to({ point: { x: 10, label: '10px' }, list: [10, [10]], text: '3px' }, 100)
      .start(0);
    for (let round = 0; round < 3; round++) {
      tween.update(50);
      assert.deepEqual(object, {
        point: { x: 5, label: '5px' },
        list: [5, [5]],
        text: '2px'
      });
      tween.update(100);
      tween.reassignValues(0);
      // Also while a delay passes: text is text, not a list of its parts
      assert.deepEqual(object, {
        point: { x: 0, label: '0px' },
        list: [0, [0]],
        text: '1px'
      });
      assert.equal(object.point, point);
    }
  });

  test('restarting values that contain themselves ends', () => {
    interface Item {
      x: number;
      self?: Item;
    }
    const loop = (x: number): Item => {
      const item: Item = { x };
      item.self = item;
      return item;
    };
    const object = { item: loop(0), list: [loop(1)] };
    const tween = new Tween(object)
      .to({ item: loop(10), list: [loop(11)] }, 100)
      .start(0);
    tween.update(50);
    tween.reassignValues(0);
    assert.equal(object.item.x, 0);
    assert.equal(object.item.self, object.item);
    assert.equal(object.list[0]?.x, 1);
  });

  test('class instances in a list stay and do not drift', () => {
    class Point {
      x: number;
      constructor(x: number) {
        this.x = x;
      }
      double(): number {
        return this.x * 2;
      }
    }
    const first = new Point(0);
    const object = { points: [first, new Point(1)] };
    const tween = new Tween(object)
      .to({ points: [{ x: 10 }, { x: 11 }] }, 100)
      .start(0);
    for (const time of [50, 50, 50]) {
      tween.update(time);
      assert.deepEqual(object.points.map((p) => p.double()), [10, 12]);
    }
    tween.reassignValues(0);
    assert.equal(object.points[0], first);
    assert.equal(first.x, 0);
  });
});

test('two tweens of one node cannot write into an inherited function', () => {
  const inherited = Object.prototype.toString as unknown as Record<string, unknown>;
  const from = JSON.parse('{"toString[a]": 5, "x": 1}') as object;
  const to = JSON.parse('{"toString[a]": 5, "x": 1}') as object;
  const node = { nodeType: 1 } as unknown as Element;
  try {
    // The first one used to leave a copy of the function on the shared object,
    // and the path of the second one then led into it
    new Tween(node, { x: 0 }).to(to, 10).start(0).update(5);
    new Tween(node, from).to({ x: 5 }, 10).start(0).update(5);
    assert.deepEqual(Object.keys(inherited), []);
    // Also when the copy comes from somewhere else
    const copy = { toString: Object.prototype.toString, ...from };
    new Tween(copy).to({ x: 5 }, 10).start(0).update(5);
    assert.deepEqual(Object.keys(inherited), []);
  } finally {
    delete inherited.NaN;
  }
});
