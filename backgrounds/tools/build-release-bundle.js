// backgrounds/tools/build-release-bundle.js - Release-only script bundle
// Usage: node backgrounds/tools/build-release-bundle.js <buildDir>
// Run against the exported release tree (never the dev checkout). It minifies
// every bootstrap script in order into dist/new-tab.bundle.js and rewrites the
// copied src/core/bootstrap.js to load that single bundle. Lazy-loaded modules
// still resolve to their src/ files, so the source tree stays in the ZIP.
// Trade-off: the parts share one classic script, so an uncaught top-level error
// in one file stops the rest of the bundle. Unlike the per-file <script> tags,
// the bootstrap error overlay does not catch this.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const acorn = require('acorn');
const esbuild = require('esbuild');

const BUNDLE_REL = 'dist/new-tab.bundle.js';
const BOOTSTRAP_REL = 'src/core/bootstrap.js';
const SOURCES_PATTERN = /const scriptSources = \[([\s\S]*?)\];/;

const SAFE_SCRIPT_REL = /^[\w-]+(\/[\w-]+)*\.js$/;

function readScriptSources(bootstrapText) {
  const match = bootstrapText.match(SOURCES_PATTERN);
  if (!match) throw new Error('Could not locate scriptSources in ' + BOOTSTRAP_REL);
  const sources = [...match[1].matchAll(/'([^']+\.js)'/g)].map((m) => m[1]);
  if (sources.length === 0) throw new Error('scriptSources is empty');
  for (const rel of sources) {
    if (!SAFE_SCRIPT_REL.test(rel)) throw new Error('Unsafe script path in scriptSources: ' + rel);
  }
  return sources;
}

function minifyScript(source) {
  // Identifier mangling is off: scripts share globals across files.
  const { code } = esbuild.transformSync(source, {
    minifySyntax: true,
    minifyWhitespace: true,
    minifyIdentifiers: false,
    legalComments: 'none',
    loader: 'js',
  });
  return code;
}

// A leading 'use strict' only applies at the start of a classic script, so once parts
// are joined it would be a no-op for every part after the first. Re-scope such a part
// inside its own strict function; only safe when the part is a single IIFE (no top-level
// declarations that must stay global).
function isSingleIife(code) {
  let program;
  try {
    program = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return false;
  }
  if (program.body.length !== 1) return false;
  const [statement] = program.body;
  if (statement.type !== 'ExpressionStatement') return false;
  const { expression } = statement;
  return expression.type === 'CallExpression'
    && (expression.callee.type === 'FunctionExpression' || expression.callee.type === 'ArrowFunctionExpression');
}

// The wrapper is called with globalThis so top-level `this` matches a classic script.
function preserveStrictDirective(code, rel) {
  const prefix = '"use strict";';
  if (!code.startsWith(prefix)) return code;
  const body = code.slice(prefix.length);
  if (!isSingleIife(body)) {
    throw new Error('Cannot keep \'use strict\' for ' + rel + ': wrap the file in a single IIFE');
  }
  return '(function(){' + prefix + body + '\n}).call(globalThis);';
}

// True when target equals root or lies beneath it (both must be absolute).
function isInsideOrSame(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

// Nearest path component that exists on disk (lstat, so dangling symlinks count).
function existingAncestor(p) {
  let cur = p;
  for (;;) {
    try {
      fs.lstatSync(cur);
      return cur;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return cur;
      cur = parent;
    }
  }
}

// Resolves a relative path under root and rejects anything that escapes it,
// including through symlinks in existing parts of the path.
function resolveInside(root, rel) {
  const base = path.resolve(root);
  const abs = path.resolve(base, rel);
  if (path.isAbsolute(rel) || !isInsideOrSame(base, abs)) {
    throw new Error('Path escapes build directory: ' + rel);
  }
  let real;
  try {
    real = fs.realpathSync(existingAncestor(abs));
  } catch {
    throw new Error('Path escapes build directory: ' + rel);
  }
  if (!isInsideOrSame(fs.realpathSync(base), real)) {
    throw new Error('Path escapes build directory: ' + rel);
  }
  return abs;
}

// Accepts only an existing directory under the working directory or the OS temp dir,
// other than the dev checkout root. Real paths are compared so symlinks cannot escape.
function resolveBuildDir(arg) {
  if (!arg) throw new Error('Usage: build-release-bundle.js <buildDir>');
  let buildDir;
  try {
    buildDir = fs.realpathSync(path.resolve(arg));
    if (!fs.statSync(buildDir).isDirectory()) throw new Error('not a directory');
  } catch {
    throw new Error('Not a directory: ' + arg);
  }
  const devRoot = fs.realpathSync(path.resolve(__dirname, '..', '..'));
  if (buildDir === devRoot) throw new Error('Refusing to run against the dev checkout: ' + arg);
  const allowedRoots = [process.cwd(), os.tmpdir()].flatMap((root) => {
    try {
      return [fs.realpathSync(root)];
    } catch {
      return [];
    }
  });
  if (!allowedRoots.some((root) => isInsideOrSame(root, buildDir))) {
    throw new Error('Build directory must be under the working directory or temp dir: ' + arg);
  }
  return buildDir;
}

function main() {
  const buildDir = resolveBuildDir(process.argv[2]);
  const bootstrapPath = resolveInside(buildDir, BOOTSTRAP_REL);
  const bootstrapText = fs.readFileSync(bootstrapPath, 'utf8');
  const sources = readScriptSources(bootstrapText).map((rel) => ({
    rel,
    abs: resolveInside(buildDir, rel),
  }));

  const parts = sources.map(({ rel, abs }) => {
    if (!fs.existsSync(abs)) throw new Error('Missing bootstrap script: ' + rel);
    return preserveStrictDirective(minifyScript(fs.readFileSync(abs, 'utf8')), rel) + ';\n';
  });
  const bundle = parts.join('');
  // Parts are checked individually, so also parse the joined bundle: top-level
  // const/let/class collisions across files only surface here.
  esbuild.transformSync(bundle, { loader: 'js' });

  const bundlePath = resolveInside(buildDir, BUNDLE_REL);
  fs.mkdirSync(path.dirname(bundlePath), { recursive: true });
  fs.writeFileSync(bundlePath, bundle);

  const rewritten = bootstrapText.replace(
    SOURCES_PATTERN,
    'const scriptSources = [\n    \'' + BUNDLE_REL + '\'\n  ];'
  );
  fs.writeFileSync(bootstrapPath, rewritten);

  const before = sources.reduce((sum, { abs }) => sum + fs.statSync(abs).size, 0);
  console.log(
    '✓ Bundled ' + sources.length + ' scripts (' + before + ' -> ' + bundle.length + ' bytes) into ' + BUNDLE_REL
  );
}

main();
