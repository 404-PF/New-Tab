# AGENTS.md - Development Guide for New Tab Extension

Chrome/Edge manifest v3 new-tab page. Vanilla JS. Dev runs from source with no bundler or transpile step; an optional release-only script can minify and bundle the bootstrap scripts (see Release / Packaging).

## Setup

- **Node**: `^20.19.0 || ^22.13.0 || >=24` (`.nvmrc` pins `22.13`).
- Install: `npm install` (auto-installs Husky via `npm run prepare`).
- Load unpacked at `chrome://extensions` / `edge://extensions` with the project root as the extension directory. No build step is needed for dev or tests.

## Commands

| Task | Command |
|---|---|
| Run all tests once | `npm test` |
| Watch tests | `npm run test:watch` |
| Coverage (HTML report in `coverage/`) | `npm run test:coverage` |
| Single test file | `npx vitest run tests/todo.test.js` |
| Lint | `npm run lint` |
| Auto-fix lint | `npm run lint:fix` |

CI runs `npm ci --ignore-scripts` → `npm run lint` → `npm test` in that order: `.github/workflows/ci.yml` on every `pull_request` and `push` to `main` (single required-check job `test`), and `.github/workflows/release.yml` on version tags/releases. Do the same locally before opening a PR.

Pre-commit hook (`.husky/pre-commit`) runs `eslint .` automatically.

## Architecture

- **Entry point**: `New-Tab.html` is the `chrome_url_overrides.newtab` page (see `manifest.json`).
- **Script loading**: `New-Tab.html` only contains two `<script>` tags in `<head>` (`src/core/storage.js`) and at the end of `<body>` (`src/core/bootstrap.js`). All other source files are loaded dynamically by `bootstrap.js`. **To add a new source file, append its path to `scriptSources` in `src/core/bootstrap.js` — do not add `<script>` tags to `New-Tab.html`.** Modules not needed on first paint can instead go in `deferredScriptSources` (loaded after `bootstrapComplete`) or be loaded on first use with `window.loadFeatureScript(src)`.
- **Load order matters**. `bootstrap.js` uses `script.async = false` to preserve order, and `app-manager.js` must execute before `add-app-modal.js`, `context-menu.js`, and `app-folders.js` (see the comment in `bootstrap.js`).
- **App-grid coordination**: `src/core/app-grid-state.js` exposes `window.__appGridState`, a phase-based state machine (`'idle'` → `'deferred'` → `'rendered'`) that coordinates grid readiness across modules. Call `__appGridState.setPhase('rendered')` when the grid is fully rendered; the object dispatches an `appGridReady` CustomEvent on that transition. `window.appGridReady` is a backward-compatible getter (`=== true` when rendered).
- **Module style**: Browser code is plain scripts that attach functions to `window.*`. There are no ES module imports in `src/` source files (tests are ES modules and use `import`/`export`). Many source files wrap their top-level code in an IIFE, most with `'use strict'` (`src/core/storage.js` is IIFE-wrapped but non-strict). Inside strict-mode IIFEs, reference cross-file globals as `window.Foo`, not bare `Foo`; ESLint only checks `AppGridState` and `escapeHtml` in the files listed in `eslint.config.js`.
- **Storage**: `src/core/storage.js` is a shim that bridges `localStorage` onto `chrome.storage.local` and exposes `window.__storageBridgeReady`. The bootstrap waits on that promise before loading the rest of the scripts.
- **Service worker**: `backgrounds/service-worker.js` is a separate context; ESLint treats it with browser globals only.
- **No build artifacts in the repo**: nothing generated is committed. The release-only bundle is produced by running the script manually against the exported release tree (see Release / Packaging); the release workflow does not invoke it yet. `package.json` and `manifest.json` versions are kept in sync manually when preparing a release.

## Directory Layout

- `src/core/` - bootstrap, storage, version, utilities, language/runtime, update check, app-grid state/storage, toast notifications
- `src/ui/` - settings, app manager, add-app flow, color/font pickers
- `src/features/` - todo (todo, todo-app, todo-stats), notes (public API: `initNotes`, `addNote`, `deleteNote`, `updateNoteText`, `updateNoteTag`, `reorderNotes`, `getFilteredNotes`, `setNotesSearchQuery`, `getNotesSearchQuery`, `cancelPendingNoteSaves`), onboarding, simple mode, drag-drop, app folders, app-grid filter, context menu, weather (weather, weather-app, weather-utils), interactive background, games/ (games-app, game-registry, snake, pacman, memory, flappy-bird, 2048, shared), pomodoro (+pomodoro-stats), focus-mode, shortcuts, eye-care-reminder, timezone-clocks, background-rotation, auto-theme, accessibility, data-manager, release-notes
- `src/ai/` - AI assistant (ai-service, ai-renderer, ai-store), conversation-validator, markdown parser, network/offline detection, OpenRouter client
- `src/data/` - built-in backgrounds and mottos, custom backgrounds (`custom-backgrounds.js`)
- `backgrounds/` - service worker and Node thumbnail/video tooling (excluded from coverage)
- `cloudflare/` - Wrangler worker proxying OpenRouter requests
- `tests/` - Vitest specs; `tests/setup.js` mocks `chrome.*` and `window.i18n`
- `docs/` - localized READMEs, contributing guide, store listing copy, privacy policy
- `_locales/` - extension i18n messages

## Testing

- **Framework**: Vitest 3 in `jsdom` (`vitest.config.js`). Globals are enabled; no need to import `describe`/`it`/`expect` in test files.
- **How tests load source**: `tests/setup.js` calls `injectScript('src/core/storage.js')` which `eval`s the real file into the jsdom globals so the chrome storage shim works. Individual tests load other modules the same way (see `tests/helpers/inject-script.js`). Do not refactor the chrome mock or storage bridge without re-running the full suite — many tests depend on the bridge.
- **DOM stubs**: `tests/setup.js` pre-creates a long list of element stubs (`clock-time`, `date`, `todo-list`, `notes-list`, `bg-*`, settings inputs, dialogs). If a new test fails with "cannot read property of null", add a stub there.
- **Reset between tests**: `beforeAll` and `beforeEach` clear `localStorage`; `beforeEach` also removes transient toast/notification/validation DOM nodes.
- **Manual testing still required** for extension APIs, `chrome.*` behaviors the mock does not cover, video playback, and the AI chat.
- **Coverage** (`src/**/*.js`, excludes `backgrounds/tools/**`) is generated locally only; not committed.

## Linting

- ESLint v10 flat config (`eslint.config.js`).
- Per-file `globals` blocks: source files, test files, IIFE-wrapped source files, `backgrounds/tools/*` (Node), and `backgrounds/service-worker.js` each have their own globals. When you expose a new `window.*` symbol used by tests, add it to both the `srcGlobals` and `testGlobals` objects in `eslint.config.js`.
- Source style: single quotes, semicolons, `===` only, no `var`, `no-unused-vars` ignores `_`-prefixed and arguments, `no-console` warns but allows `info`/`log`/`warn`/`error`.
- `backgrounds/tools/**` is the only place `no-console` is off and Node globals are enabled.

## Conventions

- Use `camelCase` for functions/variables, `UPPER_SNAKE_CASE` for constants.
- DOM initialization follows `if (document.readyState === 'loading') addEventListener('DOMContentLoaded', init); else init();` — `src/core/dom-ready.js` exposes `window.onDomReady` for this.
- Intervals that should pause when the tab is hidden use `new window.VisibilityInterval(fn, ms)` (defined in `src/core/utils.js`), falling back to `setInterval`.
- Persist with `localStorage` (which is bridged to `chrome.storage.local`). Wrap reads in `try/catch`, return `[]` / `{}` defaults on parse failure; log via `console.warn`.
- i18n text uses `data-i18n="key"` attributes; placeholder values like `{{searchPlaceholder}}` in `New-Tab.html` are sentinel text for human readability — they are not a template engine. The i18n runtime (`applyLanguage` in `src/core/languages.js`) overwrites the real `placeholder`/`textContent` at runtime using the matching `data-i18n` key. New UI strings need entries in `_locales/*/messages.json` and the `window.i18n` mock in `tests/setup.js` if tests depend on them.
- Branch off `main`; PRs target `main`. Follow existing commit message style.

## Release / Packaging

- `package.json` and `manifest.json` versions must stay in sync. `CURRENT_VERSION` is read from the manifest at runtime (`src/core/version.js`) — do not hardcode it elsewhere.
- **Release-only script bundle**: `node backgrounds/tools/build-release-bundle.js <buildDir>` run manually against the exported release tree (never the dev checkout); the release workflow does not invoke it yet. It minifies each `scriptSources` entry from `src/core/bootstrap.js` (identifiers are not renamed, since scripts share globals), concatenates them in order into `dist/new-tab.bundle.js`, and rewrites the copied `src/core/bootstrap.js` to load only that bundle. Lazy-loaded `src/` modules remain in the ZIP. Tests and dev loads keep using the source files.
- The release workflow builds `new-tab.zip` from a stripped source tree (removes `.github`, `.husky`, `.agents`, `tests`, `ISSUES`, `screenshots`, `.gitignore`, `.nvmrc`, `vitest.config.js`, `eslint.config.js`, `package.json`, and `package-lock.json`) via `zip -r`.
- Triggers: `workflow_dispatch` (the normal path), `release: published`, and `push` of a tag `v*` / `v*.*` / `v*.*.*` / `v*.*.*.*` (1–4 dot-separated components).
- Releasing: run the `Release` workflow with `Version tag to release` set to the version (e.g. `v0.6.6`). If the tag does not exist it is created at the dispatched commit; an existing tag is never moved. The run validates the tag against `manifest.json` / `package.json` / `package-lock.json` and the What's New entry, builds `new-tab.zip`, creates the release with GitHub-generated notes, attaches the ZIP and then publishes it. A published release therefore never appears without its package. Dispatching again for an existing tag re-attaches the ZIP. A tag pushed by hand only builds the package as a workflow artifact; a release published by hand gets the ZIP attached while it has no assets.
- Use the `.agents/skills/prepare-release` skill (bump + What's New notes) before dispatching: the versions must already match the tag, and the workflow never bumps them.

## Skills

Local skills under `.agents/skills/` (loaded via the `skill` tool):
- `prepare-release` - bump display version and update bundled What's New notes

## Reference Docs

- [README](README.md) - user-facing features and install
- [Contributing](CONTRIBUTING.md) (en: `docs/CONTRIBUTING.en.md`)
- Localized READMEs in `docs/README.<lang>.md`
