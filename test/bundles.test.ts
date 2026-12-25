/**
 * Checks the build outputs of the workspace: the script-tag bundles, loaded
 * the way a page loads them, and the published ES modules.
 *
 * Run `bun run build` first.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const packages = path.join(import.meta.dirname, '../packages');
const built = existsSync(path.join(packages, 'es6-tween/bundled/Tween.min.js'));
const skip = !built && 'Bundles are missing: run `bun run build` first';

/**
 * Creates a realm that looks like a page without a DOM.
 *
 * @returns The context of the realm
 */
const createRealm = (): vm.Context =>
  vm.createContext({ setTimeout, clearTimeout, performance });

/**
 * Loads a script-tag bundle in a realm.
 *
 * @param realm - Realm to load the bundle in
 * @param file - Bundle, relative to `packages/`
 */
const load = (realm: vm.Context, file: string): void => {
  const filename = path.join(packages, file);
  vm.runInContext(readFileSync(filename, 'utf8'), realm, { filename });
};

/**
 * Evaluates an expression in a realm.
 *
 * @param realm - Realm to evaluate in
 * @param expression - Expression; its value must be JSON-serialisable
 * @returns The value, copied to this realm
 */
const evaluate = (realm: vm.Context, expression: string): unknown =>
  JSON.parse(
    vm.runInContext(`JSON.stringify(${expression})`, realm) as string
  );

await test('Core bundle defines an extensible TWEEN global', { skip }, () => {
  for (const bundle of ['Tween.js', 'Tween.min.js']) {
    const realm = createRealm();
    load(realm, `es6-tween/bundled/${bundle}`);
    assert.deepEqual(
      evaluate(
        realm,
        `(() => {
          const o = { x: 0 };
          new TWEEN.Tween(o).to({ x: 100 }, 1000).start(0);
          TWEEN.update(500);
          return [o.x, typeof TWEEN.Timeline, Object.isExtensible(TWEEN)];
        })()`
      ),
      [50, 'function', true]
    );
  }
});

await test('Plug-in bundles register on the TWEEN global', { skip }, () => {
  const realm = createRealm();
  load(realm, 'es6-tween/bundled/Tween.min.js');
  const expected: string[] = [];
  for (const [dir, plugins] of Object.entries({
    'es6tween-plugin-attr': ['attr'],
    'es6tween-plugin-css': ['css'],
    'es6tween-plugin-draw': ['draw', 'alongPath', 'motionPath'],
    'es6tween-plugin-event': ['event'],
    'es6tween-plugin-keyframe': ['keyframe'],
    'es6tween-plugin-scroll': ['scrollTop', 'scrollLeft'],
    'es6tween-plugin-scrollfast': ['scrollTop', 'scrollLeft'],
    'es6tween-plugin-three': ['three', 'pixi', 'babylon'],
    'es6tween-plugin-transform': ['transform'],
    'es6tween-plugin-typer': ['typer', 'number']
  })) {
    const bundle = readdirSync(path.join(packages, dir)).find((file) =>
      file.endsWith('.min.js')
    );
    assert.ok(bundle, `${dir} has no bundle`);
    load(realm, `${dir}/${bundle}`);
    expected.push(...plugins);
  }
  assert.deepEqual(
    (evaluate(realm, 'Object.keys(TWEEN.Plugins)') as string[]).sort(),
    [...new Set(expected)].sort()
  );
});

await test('Physics bundle defines working easings', { skip }, () => {
  const realm = createRealm();
  load(realm, 'es6tween-physics/physics.min.js');
  const [ends, custom, defaults] = evaluate(
    realm,
    `[
      ['spring', 'gravity', 'easeInOut', 'easeIn', 'easeOut'].map((name) => {
        const easing = Physics[name]();
        return [name, easing(0), Math.round(easing(1) * 1e6) / 1e6];
      }),
      Physics.spring({ frequency: 100 })(0.3) !== Physics.spring()(0.3),
      Physics.spring.defaults.frequency
    ]`
  ) as [Array<[string, number, number]>, boolean, number];
  for (const [name, start, end] of ends) {
    assert.equal(start, 0, `${name}(0)`);
    assert.equal(end, 1, `${name}(1)`);
  }
  assert.equal(custom, true, 'options override the defaults');
  assert.equal(defaults, 300);
});

await test('Every package is published from a clean build', () => {
  for (const dir of readdirSync(packages)) {
    const manifest = JSON.parse(
      readFileSync(path.join(packages, dir, 'package.json'), 'utf8')
    ) as { scripts: Record<string, string> };
    assert.equal(
      manifest.scripts['prepublishOnly'],
      'bun run build --clean',
      dir
    );
  }
});

await test('Examples load no script from another server', () => {
  const examples = path.join(import.meta.dirname, '../examples');
  for (const file of readdirSync(examples)) {
    assert.doesNotMatch(
      readFileSync(path.join(examples, file), 'utf8'),
      /<script[^>]*\ssrc=["'](?:https?:)?\/\//i,
      file
    );
  }
});

await test('The style sheet of the UI tool is exported', () => {
  const require = createRequire(
    path.join(packages, 'es6tween-tool-createui/package.json')
  );
  assert.ok(existsSync(require.resolve('es6tween-tool-createui/createui.css')));
});

await test('ES modules of the core load in Node.js', { skip }, async () => {
  const dist = path.join(packages, 'es6-tween/dist/index.js');
  const { Tween, update, Easing } = (await import(
    dist
  )) as typeof import('../packages/es6-tween/src/index.ts');
  const object = { x: 0 };
  new Tween(object).to({ x: 10 }, 100).easing(Easing.Linear.None).start(0);
  update(50);
  assert.equal(object.x, 5);
  const declarations = readFileSync(dist.replace(/\.js$/, '.d.ts'), 'utf8');
  assert.doesNotMatch(declarations, /\.ts['"]/);
});
