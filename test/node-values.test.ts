/**
 * DOM nodes given as start and end values are values as a whole.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoPlay, Plugins, Tween } from '../packages/es6-tween/src/index.ts';

await test('nodes in start and end values are not walked into', () => {
  autoPlay(false);
  const node = (id: string) => {
    const parent: Record<string, unknown> = { nodeType: 1, id: `${id}-parent` };
    const self: Record<string, unknown> = { nodeType: 1, id, parentNode: parent };
    parent.firstChild = self;
    return self;
  };
  const seen: number[] = [];
  Plugins.follow = {
    init: () => undefined,
    update: (_value: unknown, _start: unknown, _end: unknown, v: number) => {
      seen.push(v);
    }
  };
  for (const wrap of [(n: object) => n, (n: object) => ({ shape: n })]) {
    const a = node('a');
    const b = node('b');
    // Used to throw "Maximum call stack size exceeded" on the first frame
    const tween = new Tween({ follow: wrap(a) })
      .to({ follow: wrap(b) }, 100)
      .start(0);
    tween.update(50);
    tween.update(100);
    assert.deepEqual([a.id, b.id], ['a', 'b']);
  }
  assert.equal(seen.at(-1), 1);
  delete Plugins.follow;
});
