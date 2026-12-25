/**
 * Characterisation tests of `Timeline` and `PlaybackPosition`: they pin down
 * present behaviour, including behaviour that looks wrong (marked "quirk").
 */
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  Timeline,
  Tween,
  getAll,
  removeAll,
  update
} from '../packages/es6-tween/src/index.ts';
import PlaybackPosition from '../packages/es6-tween/src/PlaybackPosition.ts';

/**
 * Makes a tween of a fresh `{ x: 0 }` object towards `x: 100`.
 *
 * @param duration - Duration in milliseconds
 * @returns The object and its tween
 */
function make(duration: number): { obj: { x: number }; tween: Tween } {
  const obj = { x: 0 };
  return { obj, tween: new Tween(obj).to({ x: 100 }, duration) };
}

describe('PlaybackPosition', () => {
  const labelled = (): PlaybackPosition =>
    new PlaybackPosition().addLabel('a', 100);

  it('resolves labels, relative labels and offsets', () => {
    const p = labelled();
    assert.equal(p.parseLabel('a'), 100);
    assert.equal(p.parseLabel('a+=50'), 150);
    assert.equal(p.parseLabel('a-=50'), 50);
    assert.equal(p.parseLabel('a*=3'), 300);
    assert.equal(p.parseLabel('a/=4'), 25);
    assert.equal(p.parseLabel('a%=50'), 50);
    assert.equal(p.parseLabel('a', 7), 7);
    assert.equal(p.parseLabel('a', '+=1'), 101);
    assert.equal(p.parseLabel('nope'), 0);
    assert.equal(p.parseLabel('nope', 9), 9);
    assert.equal(p.parseLabel('nope+=5'), 0);
  });

  it('treats hostile offsets like parseFloat of sign and Number(amount)', () => {
    const p = labelled();
    assert.equal(p.parseLabel('a+=1e309'), Infinity);
    assert.equal(p.parseLabel('a-=1e309'), -Infinity);
    assert.equal(p.parseLabel('a+=0x10'), 116);
    assert.equal(p.parseLabel('a+= 7 '), 107);
    assert.equal(p.parseLabel('a+='), 100);
    assert.equal(p.parseLabel(`a+=${'9'.repeat(400)}`), Infinity);
    for (const bad of ['a+=-5', 'a-=--5', 'a+=12abc', 'a+=٣', 'a+=1_000']) {
      assert.ok(Number.isNaN(p.parseLabel(bad)), bad);
    }
    // quirk: a repeated operator means "no offset"
    assert.equal(p.parseLabel('a+=1+=2'), 100);
    assert.equal(p.parseLabel('a+=1-=2'), NaN);
    assert.equal(p.parseLabel('+=100'), 0);
    assert.equal(p.parseLabel('-=50'), 0);
    assert.equal(p.parseLabel('='), 0);
  });

  it('keeps labels with Object.prototype names as plain names', () => {
    for (const name of ['__proto__', 'constructor', 'toString']) {
      const p = new PlaybackPosition();
      assert.equal(p.parseLabel(name), 0);
      p.addLabel(name, 40);
      assert.equal(p.parseLabel(`${name}+=2`), 42);
      p.eraseLabel(name);
      assert.equal(p.parseLabel(name), 0);
    }
    assert.equal(Object.getPrototypeOf({}), Object.prototype);
  });

  it('adds, moves and erases labels', () => {
    const p = labelled();
    p.setLabel('a', '+=5').setLabel('missing', 3);
    assert.deepEqual(p.labels, ['a']);
    assert.deepEqual(p.offsets, [105]);
    p.addLabel('b', 'a+=50');
    assert.deepEqual(p.offsets, [105, 155]);
    p.eraseLabel('a').eraseLabel('missing');
    assert.deepEqual(p.labels, ['b']);
    assert.deepEqual(p.offsets, [155]);
    // no label to start from, or no number: still 0
    p.addLabel('c', '+=5').addLabel('d', 'b+=-5').addLabel('e', 'b');
    assert.deepEqual(p.offsets, [155, 0, 0, 155]);
  });

  it('appends when the public offsets list is shorter than the labels', () => {
    const p = labelled();
    p.labels.push('y', 'z');
    p.setLabel('z', 5);
    assert.deepEqual(p.offsets, [100, 5]);
  });
});

describe('Timeline', () => {
  beforeEach(() => removeAll());

  it('places tweens in sequence, at labels and at absolute times', () => {
    const tl = new Timeline({ startTime: 0 });
    const a = make(100).tween;
    const b = make(100).tween;
    const c = make(100).tween;
    const d = make(100).tween;
    tl.add(a).add(b);
    tl.addLabel('mid', 50);
    tl.add(c, 'mid+=10').add(d, 500);
    assert.deepEqual(
      [a, b, c, d].map((t) => t._startTime),
      [0, 100, 60, 500]
    );
    assert.equal(tl._duration, 1000);
  });

  it('computes the timing of every mode', () => {
    const tl = new Timeline({ startTime: 0 });
    const nodes = { length: 3 };
    const params = { stagger: 10, duration: 400 };
    assert.deepEqual(tl.getTiming(undefined, nodes, params), [0, 10, 20]);
    assert.deepEqual(tl.getTiming('reverse', nodes, params, 5), [25, 15, 5]);
    assert.deepEqual(tl.getTiming('async', nodes, params, 5), [5, 5, 5]);
    assert.deepEqual(
      tl.getTiming('sequence', nodes, { duration: 400 }),
      [0, 200, 400]
    );
    assert.deepEqual(
      tl.getTiming('oneByOne', nodes, params, 5),
      [400, 400, 400]
    );
    assert.deepEqual(tl.getTiming('async', { length: -1 }, params), []);
    assert.throws(
      () => tl.getTiming('async', { length: 2 ** 33 }, params),
      RangeError
    );
  });

  it('updates staggered children and emits events in order', () => {
    const tl = new Timeline({ startTime: 0 });
    const a = make(100);
    const b = make(100);
    const events: string[] = [];
    for (const [name, t] of [
      ['a', a.tween],
      ['b', b.tween]
    ] as const) {
      t.on('start', () => events.push(`${name}:start`));
      t.on('complete', () => events.push(`${name}:complete`));
    }
    tl.on('start', () => events.push('tl:start'));
    tl.on('update', () => events.push('tl:update'));
    tl.on('complete', () => events.push('tl:complete'));
    tl.add(a.tween).add(b.tween).start(0);

    assert.equal(tl.update(50), true);
    assert.deepEqual([a.obj.x, b.obj.x], [50, 0]);
    // a waiting child still records the time
    assert.equal(b.tween._prevTime, 50);
    assert.equal(tl.update(150), true);
    assert.deepEqual([a.obj.x, b.obj.x], [100, 50]);
    assert.equal(tl.update(200), false);
    assert.equal(tl.elapsed, 1);
    assert.deepEqual(events, [
      'tl:start',
      'a:start',
      'tl:update',
      'a:complete',
      'b:start',
      'tl:update',
      'b:complete',
      'tl:update',
      'tl:complete'
    ]);
  });

  it('still calls an overridden update on a waiting or paused child', () => {
    const calls: number[] = [];
    class Spy extends Tween {
      override update(time?: number): boolean {
        calls.push(time ?? -1);
        return super.update(time);
      }
    }
    const tl = new Timeline({ startTime: 0 });
    tl.add(new Spy({ x: 0 }).to({ x: 1 }, 100), 500).start(0);
    tl.update(10);
    tl._tweens[0]!.pause();
    tl.update(20);
    assert.deepEqual(calls, [10, 20]);
  });

  it('moves the tweens again after a repeat and does not list them', () => {
    const tl = new Timeline({ startTime: 0 });
    const a = make(100);
    const b = make(100);
    tl.add(a.tween).add(b.tween).repeat(1).start(0);
    tl.update(100);
    tl.update(200);
    assert.deepEqual([a.obj.x, b.obj.x], [0, 0]);
    assert.equal(tl._startTime, 200);
    assert.deepEqual(getAll(), [tl]);
    assert.deepEqual([a.tween._startTime, b.tween._startTime], [0, 100]);
    tl.update(250);
    assert.deepEqual([a.obj.x, b.obj.x], [50, 0]);
    tl.update(400);
    assert.equal(tl.update(400), true);
    assert.equal(tl._isPlaying, false);
  });

  it('runs its clock backwards and its tweens forward after a yoyo', () => {
    const tl = new Timeline({ startTime: 0 });
    const a = make(100);
    tl.add(a.tween).repeat(1).yoyo(true).start(0);
    tl.update(100);
    assert.equal(tl._reversed, true);
    tl.update(125);
    assert.equal(tl.elapsed, 0.75);
    // quirk: the tweens replay forward, as the global loop always showed them
    assert.equal(a.tween._startTime, 0);
    assert.equal(a.obj.x, 25);
  });

  it('seeks by progress and drives a nested timeline', () => {
    const inner = new Timeline({ startTime: 0 });
    const a = make(100);
    inner.add(a.tween);
    const tl = new Timeline({ startTime: 0 });
    tl.add(inner).start(0);
    inner.start(0);
    tl.progress(0.25);
    assert.equal(tl.progress(), 0.25);
    assert.equal(a.obj.x, 25);
  });

  it('dispatches default params to the tweens', () => {
    const tl = new Timeline({ startTime: 0, repeat: 2 });
    const a = make(100).tween;
    tl.add(a);
    assert.equal(a._repeat, 2);
  });

  it('gives a sequence of one tween a finite time', () => {
    const tl = new Timeline({ startTime: 0 });
    assert.deepEqual(tl.getTiming('sequence', { length: 1 }, {}, 5), [5]);
  });

  it('ignores default keys that name no option', () => {
    for (const key of [
      'constructor',
      '__defineGetter__',
      '__proto__',
      'toString',
      'hasOwnProperty'
    ]) {
      const params = JSON.parse(`{"startTime":0,"${key}":1}`);
      const tl = new Timeline(params).add(make(100).tween);
      assert.equal(tl._tweens.length, 1, key);
    }
  });

  it('finishes when one tween has no finite duration', () => {
    const tl = new Timeline({ startTime: 0 });
    const a = make(100);
    tl.add(make(NaN).tween, 0).add(a.tween, 0).start(0);
    assert.equal(tl._duration, 100);
    assert.equal(tl.update(100), false);
    assert.equal(a.obj.x, 100);
  });

  it('animates its tweens without a startTime option', () => {
    const tl = new Timeline();
    const a = make(100);
    tl.add(a.tween).start(1000);
    assert.equal(a.tween._startTime, 0);
    assert.equal(tl._duration, 100);
    tl.update(1050);
    assert.equal(a.obj.x, 50);
    assert.equal(tl.update(1100), false);
    assert.equal(a.obj.x, 100);
    assert.equal(new Timeline().position.parseLabel('afterInit'), 0);
  });

  it('lets a tween that outlasts a repeated timeline finish', () => {
    const tl = new Timeline({ startTime: 0 });
    const a = make(100);
    const b = make(100);
    tl.add(a.tween, 0).add(b.tween, 0).repeat(1).start(0);
    b.tween.delay(0).easing((k) => k);
    tl._tweens[1]!._duration = 160;
    for (let t = 0; t <= 300; t += 20) {
      update(t);
    }
    assert.equal(b.obj.x, 100);
    assert.deepEqual(getAll(), []);
  });

  it('gives the same values from tl.update and from the global loop', () => {
    for (const yoyo of [false, true]) {
      const run = (step: (tl: Timeline, t: number) => void): number[] => {
        removeAll();
        const a = make(100);
        const b = make(100);
        const tl = new Timeline({ startTime: 0 });
        tl.add(a.tween).add(b.tween).repeat(2).yoyo(yoyo).start(0);
        const seen: number[] = [];
        for (let t = 0; t <= 700; t += 25) {
          step(tl, t);
          seen.push(a.obj.x, b.obj.x);
        }
        return seen;
      };
      const manual = run((tl, t) => tl.update(t));
      assert.deepEqual(run((_tl, t) => update(t)), manual);
      assert.deepEqual(manual.slice(18, 24), [25, 0, 50, 0, 75, 0]);
    }
  });
});
