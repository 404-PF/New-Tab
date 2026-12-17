// backgrounds/tools/build-release-bundle.js - Release-only script bundle
// Usage: node backgrounds/tools/build-release-bundle.js <buildDir>
// Run against the exported release tree (never the dev checkout). It minifies
// every bootstrap script in order into dist/new-tab.bundle.js and rewrites the
// copied src/core/bootstrap.js to load that single bundle. Lazy-loaded modules
// still resolve to their src/ files, so the source tree stays in the ZIP.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const esbuild = require('esbuild');

const BUNDLE_REL = 'dist/new-tab.bundle.js';
const BOOTSTRAP_REL = 'src/core/bootstrap.js';
const SOURCES_PATTERN = /const scriptSources = \[([\s\S]*?)\];/;

function readScriptSources(bootstrapText) {
  const match = bootstrapText.match(SOURCES_PATTERN);
  if (!match) throw new Error('Could not locate scriptSources in ' + BOOTSTRAP_REL);
  const sources = [...match[1].matchAll(/'([^']+\.js)'/g)].map((m) => m[1]);
  if (sources.length === 0) throw new Error('scriptSources is empty');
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

function main() {
  const buildDir = process.argv[2];
  if (!buildDir) throw new Error('Usage: build-release-bundle.js <buildDir>');
  const bootstrapPath = path.join(buildDir, BOOTSTRAP_REL);
  const bootstrapText = fs.readFileSync(bootstrapPath, 'utf8');
  const sources = readScriptSources(bootstrapText);

  const parts = sources.map((rel) => {
    const abs = path.join(buildDir, rel);
    if (!fs.existsSync(abs)) throw new Error('Missing bootstrap script: ' + rel);
    return minifyScript(fs.readFileSync(abs, 'utf8')) + ';\n';
  });
  const bundle = parts.join('');
  // Parse-only check: the bundle must compile as one classic script.
  new vm.Script(bundle, { filename: BUNDLE_REL });

  const bundlePath = path.join(buildDir, BUNDLE_REL);
  fs.mkdirSync(path.dirname(bundlePath), { recursive: true });
  fs.writeFileSync(bundlePath, bundle);

  const rewritten = bootstrapText.replace(
    SOURCES_PATTERN,
    'const scriptSources = [\n    \'' + BUNDLE_REL + '\'\n  ];'
  );
  fs.writeFileSync(bootstrapPath, rewritten);

  const before = sources.reduce((sum, rel) => sum + fs.statSync(path.join(buildDir, rel)).size, 0);
  console.log(
    '✓ Bundled ' + sources.length + ' scripts (' + before + ' -> ' + bundle.length + ' bytes) into ' + BUNDLE_REL
  );
}

main();
