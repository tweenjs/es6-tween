#!/usr/bin/env bun
/**
 * Builds the packages of the workspace.
 *
 * For every package:
 * - `dist/`: ES modules and their declarations, emitted by `tsc`
 * - the script-tag bundle named by the `cdn` field of its `package.json`:
 *   a minified IIFE made with `Bun.build` (the core also gets the readable
 *   `bundled/Tween.js`)
 *
 * @example
 * ```sh
 * bun run scripts/build.ts                 # every package
 * bun run scripts/build.ts es6-tween       # only the named packages
 * ```
 */
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { BunPlugin } from 'bun';

/** The fields of a `package.json` the build reads. */
interface PackageManifest {
  /** Name of the package */
  name: string;
  /** Path of the script-tag bundle, relative to the package */
  cdn?: string;
  /** Export map; the `source` condition of `.` names the entry module */
  exports?: { '.'?: { source?: string } };
}

/** A package of the workspace, resolved for the build. */
interface Package {
  /** Name of the directory in `packages/` */
  dir: string;
  /** Absolute path of the package */
  root: string;
  /** Entry module, relative to the package */
  entry: string;
  /** Script-tag bundle, relative to the package */
  cdn: string | undefined;
}

const root = path.join(import.meta.dirname, '..');
const packagesRoot = path.join(root, 'packages');
const buildRoot = path.join(root, '.build');

/** Name of the core package, and of the global its bundle defines. */
const CORE = 'es6-tween';
const CORE_GLOBAL = 'TWEEN';

/** Relative module specifier ending in `.ts`, in a declaration file. */
const TS_SPECIFIER = /(['"]\.{1,2}\/[^'"\n]*)\.ts(['"])/g;

/**
 * Global defined by the script-tag bundle of a package. Plug-ins are not
 * listed: they only register themselves on the `TWEEN` global.
 */
const GLOBALS: Record<string, string> = {
  [CORE]: CORE_GLOBAL,
  'es6tween-physics': 'Physics',
  'es6tween-parser-html': 'TweenParser',
  'es6tween-plugin-morph': 'es6TweenMorphPlugin'
};

/**
 * In script-tag bundles, `import ... from 'es6-tween'` reads the `TWEEN`
 * global defined by the bundle of the core instead of inlining a copy.
 */
const coreAsGlobal: BunPlugin = {
  name: 'es6-tween-as-global',
  setup(build): void {
    build.onResolve({ filter: /^es6-tween$/ }, () => ({
      path: CORE,
      namespace: 'core-global'
    }));
    build.onLoad({ filter: /.*/, namespace: 'core-global' }, () => ({
      contents: `module.exports = globalThis.${CORE_GLOBAL};`,
      loader: 'js'
    }));
  }
};

/**
 * Reads the packages of the workspace.
 *
 * @param only - Directory names to keep; every package when empty
 * @returns The packages, the core first
 */
async function readPackages(only: string[]): Promise<Package[]> {
  const packages: Package[] = [];
  for (const dir of (await readdir(packagesRoot)).sort()) {
    const packageRoot = path.join(packagesRoot, dir);
    const manifestFile = Bun.file(path.join(packageRoot, 'package.json'));
    if (!(await manifestFile.exists())) {
      continue;
    }
    const manifest = (await manifestFile.json()) as PackageManifest;
    const entry = manifest.exports?.['.']?.source;
    if (!entry) {
      throw new Error(`${dir}: package.json has no "source" export`);
    }
    packages.push({ dir, root: packageRoot, entry, cdn: manifest.cdn });
  }
  const unknown = only.filter((dir) => !packages.some((p) => p.dir === dir));
  if (unknown.length) {
    throw new Error(`Unknown package: ${unknown.join(', ')}`);
  }
  return packages
    .filter((p) => !only.length || only.includes(p.dir))
    .sort((a, b) => Number(b.dir === CORE) - Number(a.dir === CORE));
}

/**
 * Emits the modules and declarations of every package to `.build/`.
 */
async function compile(): Promise<void> {
  await rm(buildRoot, { recursive: true, force: true });
  const tsc = Bun.spawn(
    [path.join(root, 'node_modules/.bin/tsc'), '-p', 'tsconfig.build.json'],
    { cwd: root, stdout: 'inherit', stderr: 'inherit' }
  );
  if ((await tsc.exited) !== 0) {
    throw new Error('tsc failed');
  }
}

/**
 * Copies the compiled modules of a package to its `dist/`. The directory of
 * the entry module becomes the root of `dist/`.
 *
 * @param pkg - Package to copy
 */
async function writeDist(pkg: Package): Promise<void> {
  const dist = path.join(pkg.root, 'dist');
  await rm(dist, { recursive: true, force: true });
  await cp(path.join(buildRoot, pkg.dir, path.dirname(pkg.entry)), dist, {
    recursive: true
  });
  // `tsc` rewrites `./x.ts` to `./x.js` in modules but not in declarations
  for (const file of await readdir(dist, { recursive: true })) {
    if (file.endsWith('.d.ts')) {
      const declaration = path.join(dist, file);
      const text = await Bun.file(declaration).text();
      await Bun.write(declaration, text.replace(TS_SPECIFIER, '$1.js$2'));
    }
  }
}

/**
 * Makes one script-tag bundle.
 *
 * @param pkg - Package to bundle
 * @param outfile - Absolute path of the bundle
 * @param minify - Minify the bundle
 */
async function bundle(
  pkg: Package,
  outfile: string,
  minify: boolean
): Promise<void> {
  const source = JSON.stringify(path.join(pkg.root, pkg.entry));
  const globalName = GLOBALS[pkg.dir];
  // The namespace is copied: globals of script-tag builds are plain,
  // extensible objects (tools add members to `TWEEN`)
  const wrapper = globalName
    ? `import * as api from ${source};\nglobalThis.${globalName} = { ...api };\n`
    : `import ${source};\n`;
  const wrapperFile = path.join(buildRoot, 'entries', `${pkg.dir}.ts`);
  await Bun.write(wrapperFile, wrapper);

  const result = await Bun.build({
    entrypoints: [wrapperFile],
    format: 'iife',
    target: 'browser',
    minify,
    plugins: pkg.dir === CORE ? [] : [coreAsGlobal]
  });
  const output = result.outputs[0];
  if (!result.success || !output) {
    throw new AggregateError(result.logs, `${pkg.dir}: bundling failed`);
  }
  await mkdir(path.dirname(outfile), { recursive: true });
  await Bun.write(outfile, await output.text());
}

/**
 * Makes the script-tag bundles of a package.
 *
 * @param pkg - Package to bundle
 * @returns The bundles written, relative to the package
 */
async function writeBundles(pkg: Package): Promise<string[]> {
  if (!pkg.cdn) {
    return [];
  }
  const written = [pkg.cdn];
  await bundle(pkg, path.join(pkg.root, pkg.cdn), true);
  if (pkg.dir === CORE) {
    const readable = pkg.cdn.replace(/\.min\.js$/, '.js');
    await bundle(pkg, path.join(pkg.root, readable), false);
    written.push(readable);
  }
  return written;
}

const packages = await readPackages(process.argv.slice(2));
await compile();
for (const pkg of packages) {
  await writeDist(pkg);
  const bundles = await writeBundles(pkg);
  console.log(`${pkg.dir}: dist/ ${bundles.join(' ')}`);
}
await rm(buildRoot, { recursive: true, force: true });
