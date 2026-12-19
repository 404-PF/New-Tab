// backgrounds/tools/vendor-embeddings.js - Populate vendor/ ESM runtime (issue #1186)
// Usage: npm ci --ignore-scripts (installs pinned devDependencies)
//        node backgrounds/tools/vendor-embeddings.js
// Copies the ESM builds + ORT WASM into vendor/ so the extension stays
// self-hosted (MV3 script-src 'self' bans CDN). Model weights are never
// checked in; they download at runtime after opt-in.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const VENDOR = path.join(ROOT, 'vendor');

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log('copied ' + path.relative(ROOT, src) + ' -> ' + path.relative(ROOT, dest));
}

function findFirst(candidates) {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function countOccurrences(text, pattern) {
  const matches = text.match(new RegExp(pattern, 'g'));
  return matches ? matches.length : 0;
}

function rewriteBareSpecifiers(transformersPath) {
  // Same pattern family as the release import-graph verifier
  // (from\s*["']); the verifier additionally accepts extensionless and
  // dynamic forms, which the rewrite does not need to produce.
  // The onnxruntime-common import is optional: Transformers 4.3.2 web
  // builds still carry it, but a future web build may inline common and
  // only import the webgpu entry. Requiring it would fail the release
  // vendor step on that layout (PR #1187 review), so 0 matches skips
  // with a log and >1 still fails closed. The webgpu import is required.
  const rewrites = [
    { pattern: 'from\\s*([\'"])onnxruntime-common\\1', replacement: 'from$1../onnxruntime-common/index.js$1', required: false },
    { pattern: 'from\\s*([\'"])onnxruntime-web\\/webgpu\\1', replacement: 'from$1../onnxruntime-web/ort.webgpu.min.mjs$1', required: true }
  ];
  let text = fs.readFileSync(transformersPath, 'utf8');
  let applied = 0;
  rewrites.forEach(function (entry) {
    const count = countOccurrences(text, entry.pattern);
    if (count === 0 && !entry.required) {
      console.log('skipping optional rewrite /' + entry.pattern + '/ (not present in ' + path.relative(ROOT, transformersPath) + ')');
      return;
    }
    if (count !== 1) {
      console.error(
        'Expected exactly 1 occurrence of /' + entry.pattern + '/ in ' +
        path.relative(ROOT, transformersPath) + ', found ' + count +
        '. Refusing to patch: inspect the bundle layout first.'
      );
      process.exit(1);
    }
    text = text.replace(new RegExp(entry.pattern, 'g'), entry.replacement);
    applied += 1;
  });
  fs.writeFileSync(transformersPath, text);
  console.log('rewrote ' + applied + ' bare specifiers in ' + path.relative(ROOT, transformersPath));
}

function resolveNestedOrTop(nestedPath, topPath) {
  return fs.existsSync(nestedPath) ? nestedPath : topPath;
}

function requireFile(filePath, message) {
  if (!fs.existsSync(filePath)) {
    console.error(message);
    process.exit(1);
  }
}

function copyAll(names, fromDir, toDir) {
  names.forEach(function (f) {
    copyFile(path.join(fromDir, f), path.join(toDir, f));
  });
}

function vendorTransformers(transformersBase) {
  // Filenames move between major versions (Transformers 3.x shipped
  // transformers.js; 4.x prefers transformers.web[.min].js. ORT 1.31 ships
  // ort.min.mjs / ort.wasm.min.mjs instead of ort.web.mjs). Files are copied
  // to the canonical names vendor/embedding-loader.mjs imports so the loader
  // never changes across vendor upgrades; the log below records the source.
  const transformersEntry = findFirst([
    path.join(transformersBase, 'transformers.web.min.js'),
    path.join(transformersBase, 'transformers.web.js'),
    path.join(transformersBase, 'transformers.min.js'),
    path.join(transformersBase, 'transformers.js'),
    path.join(transformersBase, 'index.js')
  ]);
  if (!transformersEntry) {
    console.error('Could not locate transformers ESM build under ' + transformersBase);
    process.exit(1);
  }
  copyFile(transformersEntry, path.join(VENDOR, 'transformers', 'transformers.js'));

  // The stock web bundle imports two bare specifiers ('onnxruntime-common'
  // and 'onnxruntime-web/webgpu') that never resolve in an MV3 page (no
  // bundler, and inline import maps are off the table under script-src
  // 'self'). Rewrite them to vendored relative paths. transformers.js is a
  // generated artifact, so patching the copy (never node_modules) is safe;
  // the exact-count assertion inside rewriteBareSpecifiers fails the script
  // if a vendor upgrade moves or adds specifiers.
  rewriteBareSpecifiers(path.join(VENDOR, 'transformers', 'transformers.js'));
}

function vendorOrtCommon(ortBase, commonEsmBase) {
  console.log('using ORT runtime from ' + path.relative(ROOT, ortBase));
  console.log('using ORT common from ' + path.relative(ROOT, commonEsmBase));
  requireFile(
    path.join(commonEsmBase, 'index.js'),
    'Missing onnxruntime-common/dist/esm/index.js in both nested and top-level trees. Run npm install first.'
  );
  const commonFiles = fs.readdirSync(commonEsmBase).filter(function (f) { return f.endsWith('.js'); });
  copyAll(commonFiles, commonEsmBase, path.join(VENDOR, 'onnxruntime-common'));
}

function vendorOrt(ortBase) {
  const ortEntry = findFirst([
    path.join(ortBase, 'ort.wasm.min.mjs'),
    path.join(ortBase, 'ort.min.mjs'),
    path.join(ortBase, 'ort.web.min.mjs'),
    path.join(ortBase, 'ort.web.mjs'),
    path.join(ortBase, 'ort.wasm.mjs'),
    path.join(ortBase, 'ort.mjs')
  ]);
  if (!ortEntry) {
    console.error('Could not locate onnxruntime-web ESM build under ' + ortBase);
    process.exit(1);
  }
  copyFile(ortEntry, path.join(VENDOR, 'onnxruntime-web', 'ort.web.mjs'));

  // Imported (statically, but backend-registered lazily) by the rewritten
  // 'onnxruntime-web/webgpu' specifier above; never executed on the wasm path.
  requireFile(path.join(ortBase, 'ort.webgpu.min.mjs'), 'Missing onnxruntime-web webgpu ESM build under ' + ortBase);
  copyFile(path.join(ortBase, 'ort.webgpu.min.mjs'), path.join(VENDOR, 'onnxruntime-web', 'ort.webgpu.min.mjs'));
}

function vendorWasmAllowList(ortBase) {
  // WASM + glue allow-list (PR #1187 review): the ESM entries above
  // statically reference only these two backends (ort.wasm.min.mjs ->
  // ort-wasm-simd-threaded.mjs, ort.webgpu.min.mjs ->
  // ort-wasm-simd-threaded.asyncify.mjs). Copying every .wasm variant
  // (threaded/JSEP/JSPi) ships ~87MB untrimmed, and the manual trim step
  // is lost on the next rerun. Copy only the allow-list so the release
  // ships trimmed by default; a rerun also removes stale extras. If ORT
  // renames these files, the missing-file check below fails closed with
  // the source listing so the list can be updated (see vendor/README.md).
  const allowedWasm = [
    'ort-wasm-simd-threaded.wasm',
    'ort-wasm-simd-threaded.asyncify.wasm'
  ];
  const allowedGlue = [
    'ort-wasm-simd-threaded.mjs',
    'ort-wasm-simd-threaded.asyncify.mjs'
  ];
  const vendorOrtDir = path.join(VENDOR, 'onnxruntime-web');
  const missingWasm = allowedWasm.filter(function (f) { return !fs.existsSync(path.join(ortBase, f)); });
  if (missingWasm.length > 0) {
    console.error('Missing expected ORT WASM in ' + ortBase + ': ' + missingWasm.join(', '));
    console.error('Available .wasm: ' + fs.readdirSync(ortBase).filter(function (f) { return f.endsWith('.wasm'); }).join(', '));
    process.exit(1);
  }
  copyAll(allowedWasm, ortBase, vendorOrtDir);
  const missingGlue = allowedGlue.filter(function (f) { return !fs.existsSync(path.join(ortBase, f)); });
  if (missingGlue.length > 0) {
    console.error('Missing expected ORT glue in ' + ortBase + ': ' + missingGlue.join(', '));
    process.exit(1);
  }
  copyAll(allowedGlue, ortBase, vendorOrtDir);
  // Trim stale extras from previous full-copy runs so a rerun cannot
  // restore the untrimmed set the release would otherwise ship.
  try {
    fs.readdirSync(vendorOrtDir).forEach(function (f) {
      const isWasmExtra = f.endsWith('.wasm') && allowedWasm.indexOf(f) === -1;
      const isGlueExtra = f.startsWith('ort-wasm-') && f.endsWith('.mjs') && allowedGlue.indexOf(f) === -1;
      if (isWasmExtra || isGlueExtra) {
        fs.unlinkSync(path.join(vendorOrtDir, f));
        console.log('removed stale ' + f + ' (not in WASM allow-list)');
      }
    });
  } catch (e) {
    console.warn('Could not trim stale WASM extras:', e);
  }
  console.log('copied trimmed WASM allow-list (' + allowedWasm.join(', ') + '); update the list if ORT renames backends');
}

function main() {
  const transformersBase = path.join(ROOT, 'node_modules', '@huggingface', 'transformers', 'dist');
  // Transformers 4.3.2 resolves its own nested ORT build
  // (onnxruntime-web 1.31.0-dev.20260914 + onnxruntime-common 1.31.0-dev.20260911)
  // which differs from the top-level pinned ORT. Copying from the top-level
  // tree would combine a mismatched transformers + ORT pair, so prefer the
  // nested tree transformers actually resolves and fall back to top-level
  // only when npm hoists/dedupes the nested copy away. Both ORT packages
  // must come from the same tree so the loaded runtime is a single
  // consistent version set.
  const ortBase = resolveNestedOrTop(
    path.join(ROOT, 'node_modules', '@huggingface', 'transformers', 'node_modules', 'onnxruntime-web', 'dist'),
    path.join(ROOT, 'node_modules', 'onnxruntime-web', 'dist')
  );
  // onnxruntime-common ships real ESM under dist/esm (its package.json has
  // no "module" field, so resolve the tree explicitly).
  const commonEsmBase = path.dirname(resolveNestedOrTop(
    path.join(ROOT, 'node_modules', '@huggingface', 'transformers', 'node_modules', 'onnxruntime-common', 'dist', 'esm', 'index.js'),
    path.join(ROOT, 'node_modules', 'onnxruntime-common', 'dist', 'esm', 'index.js')
  ));

  requireFile(transformersBase, 'Missing node_modules/@huggingface/transformers. Run npm install first.');
  requireFile(ortBase, 'Missing node_modules/onnxruntime-web. Run npm install first.');

  vendorTransformers(transformersBase);
  vendorOrtCommon(ortBase, commonEsmBase);
  vendorOrt(ortBase);
  vendorWasmAllowList(ortBase);

  requireFile(path.join(VENDOR, 'embedding-loader.mjs'), 'Missing vendor/embedding-loader.mjs');

  console.log('vendor/ populated. Model weights still download at runtime after opt-in.');
}

if (require.main === module) {
  main();
}

module.exports = { main };
