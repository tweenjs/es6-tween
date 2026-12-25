#!/usr/bin/env bun
/**
 * Builds the packages of the workspace.
 *
 * For every package:
 * - `dist/`: ES modules and their declarations, emitted by `tsc` (incremental:
 *   its output and build info stay in `node_modules/.cache/es6-tween-build`)
 * - the script-tag bundle named by the `cdn` field of its `package.json`:
 *   a minified IIFE made with `Bun.build` (the core also gets the readable
 *   `bundled/Tween.js`)
 *
 * `--clean` first deletes the compile cache and the generated bundle
 * directories: what is published then comes from the sources alone, never
 * from a stale or edited cached file. `prepublishOnly` uses it.
 *
 * @example
 * ```sh
 * bun run scripts/build.ts --clean         # every package, from scratch
 * bun run scripts/build.ts                 # every package
 * bun run scripts/build.ts es6-tween       # only the named packages
 * ```
 */
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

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
/**
 * Output of `tsc`, kept between builds with its incremental build info
 * (`outDir` and `tsBuildInfoFile` of `tsconfig.build.json`): `tsc` then
 * re-checks and re-emits only what changed. Deleting the directory deletes
 * both, so the build info never describes outputs that are gone.
 */
const compiledRoot = path.join(root, 'node_modules/.cache/es6-tween-build');

/** Compiled module or declaration: its source is the same path in `.ts`. */
const COMPILED_FILE = /(\.d\.ts|\.js)$/;
/** Every compiled module and declaration under a directory. */
const COMPILED_GLOB = new Bun.Glob('**/*.{js,d.ts}');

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
 * In script-tag bundles of plug-ins, `import ... from 'es6-tween'` reads the
 * `TWEEN` global defined by the bundle of the core instead of inlining a
 * copy. The core is marked external, so the bundler reads its members as
 * plain properties of the object returned by `require('es6-tween')` (no
 * CommonJS interop copy with one bound getter per member, which V8 cannot
 * inline). The bundle is then wrapped in a function whose `require`
 * parameter returns the global, read once when the bundle runs. A missing
 * global reads as an empty object, as the interop copy of `undefined` did.
 *
 * @param code - Output of the bundler
 * @returns The bundle reading the core from the global
 */
function readCoreFromGlobal(code: string): string {
  if (!code.includes(JSON.stringify(CORE))) {
    return code;
  }
  return `(function(require){${code.trimEnd()}})(function(){return globalThis.${CORE_GLOBAL}??{}});\n`;
}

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
 * Runs `tsc` on `tsconfig.build.json`.
 *
 * @returns Nothing; throws when `tsc` reports errors
 */
async function runTsc(): Promise<void> {
  const tsc = Bun.spawn(
    [path.join(root, 'node_modules/.bin/tsc'), '-p', 'tsconfig.build.json'],
    { cwd: root, stdout: 'inherit', stderr: 'inherit' }
  );
  if ((await tsc.exited) !== 0) {
    throw new Error('tsc failed');
  }
}

/**
 * Tells whether the compiled entry module and declarations of every package
 * are present. They can be missing while the build info says they are up to
 * date when files were deleted from the output by hand.
 *
 * @param packages - Packages to check
 * @returns `true` when every entry was emitted
 */
async function entriesCompiled(packages: Package[]): Promise<boolean> {
  for (const pkg of packages) {
    const entry = path.join(compiledRoot, pkg.dir, pkg.entry);
    for (const file of [
      entry.replace(/\.ts$/, '.js'),
      entry.replace(/\.ts$/, '.d.ts')
    ]) {
      if (!(await Bun.file(file).exists())) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Emits the modules and declarations of every package to the compile
 * cache. When an entry is missing from it, the cache is emptied and
 * everything is compiled again.
 *
 * @param packages - Packages whose outputs must be present
 */
async function compile(packages: Package[]): Promise<void> {
  await runTsc();
  if (!(await entriesCompiled(packages))) {
    await rm(compiledRoot, { recursive: true, force: true });
    await runTsc();
  }
}

/**
 * Copies the compiled modules of a package to its `dist/`. The directory of
 * the entry module becomes the root of `dist/`. Outputs whose source no
 * longer exists (left in the compile cache by an earlier build) are skipped.
 * Every file is read and written once, all of them concurrently, with the
 * `.ts` specifiers of declarations rewritten on the way.
 *
 * @param pkg - Package to copy
 */
async function writeDist(pkg: Package): Promise<void> {
  const dist = path.join(pkg.root, 'dist');
  const compiled = path.join(compiledRoot, pkg.dir, path.dirname(pkg.entry));
  const sources = path.join(pkg.root, path.dirname(pkg.entry));
  await rm(dist, { recursive: true, force: true });
  const copies: Promise<void>[] = [];
  for await (const file of COMPILED_GLOB.scan({ cwd: compiled })) {
    copies.push(copyCompiled(file, compiled, sources, dist));
  }
  await Promise.all(copies);
}

/**
 * Copies one compiled file to `dist/` when its source still exists.
 * `tsc` rewrites `./x.ts` to `./x.js` in modules but not in declarations:
 * declarations are rewritten here.
 *
 * @param file - Path of the file, relative to `compiled`
 * @param compiled - Directory of the compiled files
 * @param sources - Directory of the sources
 * @param dist - Directory to write to
 */
async function copyCompiled(
  file: string,
  compiled: string,
  sources: string,
  dist: string
): Promise<void> {
  const source = path.join(sources, file).replace(COMPILED_FILE, '.ts');
  if (!(await Bun.file(source).exists())) {
    return;
  }
  const text = await Bun.file(path.join(compiled, file)).text();
  await Bun.write(
    path.join(dist, file),
    file.endsWith('.d.ts') ? text.replace(TS_SPECIFIER, '$1.js$2') : text
  );
}

/** Statement re-exporting every export of another module. */
const EXPORT_STAR = /^\s*export\s*\*\s*from/m;

/**
 * Lists the value exports of an entry module, sorted in code-unit order:
 * the order of the members of its module namespace object.
 *
 * @param entryFile - Absolute path of the entry module
 * @returns The export names, or `undefined` when the module re-exports
 *   another module with `export *` (its names cannot be read from the file)
 */
async function exportNames(entryFile: string): Promise<string[] | undefined> {
  const code = await Bun.file(entryFile).text();
  if (EXPORT_STAR.test(code)) {
    return undefined;
  }
  return new Bun.Transpiler({ loader: 'ts' }).scan(code).exports.sort();
}

/**
 * Writes the entry of a bundle that defines a global. The global is a plain,
 * extensible object (tools add members to `TWEEN`) holding every export.
 * When the names are known they are imported one by one: the bundler then
 * binds them directly and never builds the module namespace object (one
 * getter per export) only to copy it.
 *
 * @param source - Module specifier of the entry, as a string literal
 * @param globalName - Name of the global
 * @param names - Export names in namespace order; `undefined` to copy the
 *   module namespace object instead
 * @returns The source of the entry
 */
function globalWrapper(
  source: string,
  globalName: string,
  names: string[] | undefined
): string {
  if (!names) {
    return `import * as api from ${source};\nglobalThis.${globalName} = { ...api };\n`;
  }
  const imports = names.map((name, i) => `${JSON.stringify(name)} as $${i}`);
  const members = names.map((name, i) => `${JSON.stringify(name)}: $${i}`);
  return (
    `import { ${imports.join(', ')} } from ${source};\n` +
    `globalThis.${globalName} = { ${members.join(', ')} };\n`
  );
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
  const entryFile = path.join(pkg.root, pkg.entry);
  const source = JSON.stringify(entryFile);
  const globalName = GLOBALS[pkg.dir];
  const wrapper = globalName
    ? globalWrapper(source, globalName, await exportNames(entryFile))
    : `import ${source};\n`;
  const wrapperFile = path.join(buildRoot, 'entries', `${pkg.dir}.ts`);
  await Bun.write(wrapperFile, wrapper);

  const result = await Bun.build({
    entrypoints: [wrapperFile],
    format: 'iife',
    target: 'browser',
    minify,
    external: pkg.dir === CORE ? [] : [CORE]
  });
  const output = result.outputs[0];
  if (!result.success || !output) {
    throw new AggregateError(result.logs, `${pkg.dir}: bundling failed`);
  }
  await mkdir(path.dirname(outfile), { recursive: true });
  const code = await output.text();
  await Bun.write(outfile, pkg.dir === CORE ? code : readCoreFromGlobal(code));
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

/**
 * Deletes what an earlier build left and `writeDist` would not replace: the
 * compile cache, and the bundle directory of a package (published whole).
 *
 * @param packages - Packages about to be built
 */
async function clean(packages: Package[]): Promise<void> {
  const stale = [compiledRoot];
  for (const pkg of packages) {
    const dir = pkg.cdn ? path.dirname(pkg.cdn) : '.';
    if (dir !== '.') {
      stale.push(path.join(pkg.root, dir));
    }
  }
  await Promise.all(
    stale.map((dir) => rm(dir, { recursive: true, force: true }))
  );
}

const args = process.argv.slice(2);
const packages = await readPackages(args.filter((arg) => arg !== '--clean'));
await rm(buildRoot, { recursive: true, force: true });
if (args.includes('--clean')) {
  await clean(packages);
}
await compile(packages);
// Packages are independent: their files are written concurrently, so the
// waits on the file system and on the bundler's threads overlap
const written = await Promise.all(
  packages.map(async (pkg) => {
    await writeDist(pkg);
    return writeBundles(pkg);
  })
);
packages.forEach((pkg, i) => {
  console.log(`${pkg.dir}: dist/ ${(written[i] ?? []).join(' ')}`);
});
await rm(buildRoot, { recursive: true, force: true });
