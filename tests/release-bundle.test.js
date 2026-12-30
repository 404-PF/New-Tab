import { execFileSync } from 'child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import vm from 'vm';

const TOOL = path.resolve(process.cwd(), 'backgrounds/tools/build-release-bundle.js');

describe('release script bundle', () => {
  let dir;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'release-bundle-'));
    mkdirSync(path.join(dir, 'src/core'), { recursive: true });
    mkdirSync(path.join(dir, 'src/features'), { recursive: true });
    writeFileSync(
      path.join(dir, 'src/core/bootstrap.js'),
      '(function () {\n  const scriptSources = [\n    \'src/core/first.js\',\n    \'src/features/second.js\'\n  ];\n})();\n'
    );
    writeFileSync(path.join(dir, 'src/core/first.js'), 'window.order = [\'first\'];\nconst shared = 1;\n');
    writeFileSync(
      path.join(dir, 'src/features/second.js'),
      '(function () { \'use strict\'; window.order.push(\'second\'); })();\n'
    );
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('runs bundled scripts in scriptSources order and points bootstrap at the bundle', () => {
    execFileSync(process.execPath, [TOOL, dir], { stdio: 'pipe' });

    const bundle = readFileSync(path.join(dir, 'dist/new-tab.bundle.js'), 'utf8');
    const context = {};
    context.window = context;
    vm.runInNewContext(bundle, context);
    expect(context.order).toEqual(['first', 'second']);

    const bootstrap = readFileSync(path.join(dir, 'src/core/bootstrap.js'), 'utf8');
    expect(bootstrap).toContain('\'dist/new-tab.bundle.js\'');
    expect(bootstrap).not.toContain('src/features/second.js');
  });

  it('keeps strict mode for a file-level directive that is not the first bundled part', () => {
    writeFileSync(
      path.join(dir, 'src/features/second.js'),
      '\'use strict\';\n(function () { window.strictCheck = function () { undeclaredVar = 5; }; })();\n'
    );
    execFileSync(process.execPath, [TOOL, dir], { stdio: 'pipe' });

    const bundle = readFileSync(path.join(dir, 'dist/new-tab.bundle.js'), 'utf8');
    const context = {};
    context.window = context;
    vm.runInNewContext(bundle, context);
    expect(() => context.strictCheck()).toThrow(/undeclaredVar is not defined/);
    expect(context.undeclaredVar).toBeUndefined();
  });

  it('keeps top-level this as globalThis for a strict IIFE part', () => {
    writeFileSync(
      path.join(dir, 'src/features/second.js'),
      '\'use strict\';\n(() => { let t = typeof this; window.thisType = t; })();\n'
    );
    execFileSync(process.execPath, [TOOL, dir], { stdio: 'pipe' });

    const bundle = readFileSync(path.join(dir, 'dist/new-tab.bundle.js'), 'utf8');
    const context = {};
    context.window = context;
    vm.runInNewContext(bundle, context);
    expect(context.thisType).toBe('object');
  });

  it('rejects a strict part that is not exactly one IIFE', () => {
    writeFileSync(
      path.join(dir, 'src/features/second.js'),
      '\'use strict\';\n(function(){ window.a = 1; })();\nvar shared = 1;\n(function(){ window.b = 2; })();\n'
    );
    expect(() => execFileSync(process.execPath, [TOOL, dir], { stdio: 'pipe' })).toThrow(/wrap the file in a single IIFE/);
  });

  it('accepts the working directory itself as the build directory', () => {
    execFileSync(process.execPath, [TOOL, '.'], { cwd: dir, stdio: 'pipe' });
    expect(readFileSync(path.join(dir, 'dist/new-tab.bundle.js'), 'utf8')).toContain('first');
  });

  it('rejects a script path that is a symlink pointing outside the build directory', () => {
    const outside = mkdtempSync(path.join(tmpdir(), 'release-bundle-outside-'));
    try {
      const original = 'window.order.push(\'outside\');\n';
      writeFileSync(path.join(outside, 'second.js'), original);
      rmSync(path.join(dir, 'src/features/second.js'));
      symlinkSync(path.join(outside, 'second.js'), path.join(dir, 'src/features/second.js'));
      expect(() => execFileSync(process.execPath, [TOOL, dir], { stdio: 'pipe' })).toThrow(/Path escapes build directory/);
      expect(readFileSync(path.join(outside, 'second.js'), 'utf8')).toBe(original);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
