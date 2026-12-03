# UI Conventions (#1343)

Minimal slice: shared modal tokens + single close contract. No behavior changes intended.

## Overlay inventory

| Overlay | Element | Open / close | Esc |
|---|---|---|---|
| Settings | `#settings-modal.modal-open` | `app-manager.js` open, backdrop `e.target===modal` | Global registries |
| Add App | `#add-app-modal.modal-open` | `add-app-modal.js` open/close+reset | Global + `closeHook→closeAddAppModal` |
| Rename / Thumbnail / Delete | `#rename-app-modal.modal-open`, `#thumbnail-app-modal.modal-open`, `#delete-app-modal.modal-open` | `context-menu.js` inline | Global only |
| AI chat | `#ai-chat-modal.ai-modal-open` | `ai-service.js` open/close | Global; search-box Esc only clears query |
| AI confirm | `#ai-confirm-dialog.ai-confirm-open` | `ai-service.js` show/hide | Local + global |
| Clear-completed | `#clear-completed-dialog.ai-confirm-open` | `todo.js` show/hide+detach (#1252) | Global hooks |
| Import-todos / Data-import | `#import-todos-dialog.ai-confirm-open`, `#data-import-dialog.ai-confirm-open` | `todo.js` / `data-manager.js` | Local + global (data-import added to `shortcuts.js` in this slice) |
| BG delete confirm | `#bg-confirm-dialog.bg-confirm-open` (JS-built `custom-backgrounds.js`) | `showConfirmDialog→Promise`, `closeConfirmDialog` single-flight (#968) | First in `shortcuts.js`, last in `accessibility.js` (both mean topmost: shortcuts iterates forward, accessibility reverse) |
| Todo edit | `#todo-edit-modal.modal-open` | `todo.js` open/close | Local + nested guard `todo-app.js` + global |
| Todo / Weather app | `#todo-app-modal`, `#weather-app-modal.modal-open` | Embed + `close()` restores widget | Local + `closeHook` |
| Games | `<dialog id=games-app-modal>` | `showModal()/close()` | Native `cancel` + global |
| Folder / Move-to-folder | `#folder-popup`, `#move-to-folder-selector` (`display:flex`) | `app-folders.js` + body flags | Global |
| Context menu | `#app-context-menu` (JS-managed) | `context-menu.js` | `accessibility.js` + `shortcuts.js` hook |
| Pickers / Calendar / Onboarding / Toasts / Release notes | `.color/font-picker-popup`, `#custom-calendar`, `.onboarding-overlay`, `.toast-notification`, `.release-notes-dialog` | `show()/hide()` pairs | No Esc except release-notes (own trap, to be unified later) |

Open-state conventions today: `.modal-open` (8 definitions, 9 selector entries incl. Games), `.ai-confirm-open` (4), `.bg-confirm-open` (1), `.ai-modal-open` (1), plus `display:flex/block` + `dialog.open`. Do not add new conventions.

## Tokens (`css/core.css :root`)

Canonical scale (from #1073): `--modal-width-sm:528px / md:672px / lg:864px / xl:1080px`.
Pair every step with a viewport cap: `max-width: min(var(--modal-width-*), calc(100vw - 32px))`.

Shared chrome (this slice):

- `--modal-backdrop: rgba(0,0,0,0.6)`
- `--modal-radius: 16px`
- `--modal-padding: 28px 24px`
- `--modal-animation-duration: 0.2s` (overlay fade)
- `--modal-content-animation-duration: 0.25s` (panel scale)

`bg-confirm` and `ai-confirm` already use these values via tokens (`css/features.css`).
`glass.css` stays the classic token truth; `liquid-glass.css` stays `body.glass-liquid`-scoped.
No new per-dialog hardcoded widths/colors/radii.

## Single modal contract

- `src/features/accessibility.js` `MODAL_DEFINITIONS` owns semantics, focus trap, `inert`, and page scroll lock (`body overflow:hidden` while any modal is open, restored when the last closes).
- `src/features/shortcuts.js` `MODAL_SELECTORS` owns topmost-first Escape ordering.
- `window.ModalHelper` (defined in `accessibility.js`) is the thin read-through:
  `definitions`, `getTop()`, `isOpen(id)`, `closeById(id)`, `closeTop()`.
- `window.Shortcuts.selectors` / `window.Shortcuts.closeModal` expose the Escape path for tests.
- Every close path (button, overlay, Esc) must run the same cleanup: detach listeners, clear pending resolvers (generalize `closeActiveConfirmDialog`), remove open classes. Do not strip a class without calling the registered `close()`/`closeHook` — that strands Promises and nodes (#968, #1252). Confirm dialogs use cancel-click hooks for this: `ai-confirm`/`import-todos`/`data-import` click `.ai-confirm-cancel`, `clear-completed` calls `hideClearCompletedDialog`, `bg-confirm` calls `closeConfirmDialog` (via `ModalHelper.closeById`).

## When to use what

- Confirm (delete/remove/clear): reuse the `ai-confirm`/`bg-confirm` pattern (overlay + content + actions + cancel/delete). Register new confirms in both `MODAL_DEFINITIONS` and `MODAL_SELECTORS`.
- Full modal (settings/add-app/todo-edit): `.modal-open` + backdrop `e.target===modal` + registry entry.
- Do not create `.btn/.input/.card/.close-btn` globals in this slice; follow-ups will promote the `ai-confirm-cancel/delete/primary` and `setting-card` patterns.

## Verification

- `npm run lint` → `npm test`.
- `tests/modal-helper.test.js`: registry parity, `ModalHelper` close paths, scroll lock, token usage.
- Manual: bg delete confirm, dark + light theme contrast (#1272), narrow viewport, keyboard-only, no focus/scroll regressions (#1252).
