---
name: prepare-release
description: "Bump display version to user-provided version and update bundled What's New notes."
user-invocable: true
argument-hint: '[version] e.g. 1.2.0'
---

# Prepare Release

Bumps `manifest.json` + `package.json` to the version provided by the user, and updates the bundled What's New entry for that version. No GitHub Release is created by this skill.

## Procedure

### 1. Get Version

- If user provided arg, use it. Else ask: `What version? (e.g. 1.2.0)`
- Strip leading `v`, validate shape `^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$` — one to four dot-separated integers (Chrome manifest `version` range), no leading zeros unless the component is exactly `0`, no prerelease suffix. Then verify each component is `0`–`65535` and reject all-zero versions (e.g. `0`, `0.0.0`). For prerelease display text like `-beta.1`, set `version_name` in `manifest.json` separately — `src/core/version.js` displays `version_name` when present.

  ```powershell
  $Version = $Version -replace '^v', ''
  if ($Version -notmatch '^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$') { throw "Invalid version: $Version" }
  $parts = $Version.Split('.')
  foreach ($n in $parts) { if ([int64]$n -gt 65535) { throw "Component $n exceeds 65535" } }
  if (($parts | Where-Object { $_ -ne '0' }).Count -eq 0) { throw "Version $Version is not allowed (all zero)" }
  ```

Ensure you are on a release branch (`release/*`) before making any version changes. If you are currently on `main`, create and switch to a new release branch (e.g. `release/$Version`):

```powershell
$branch = git branch --show-current
if ($branch -eq 'main') {
  if (git status --porcelain) { throw 'Uncommitted changes present — commit or stash them before creating the release branch' }
  git checkout -b "release/$Version"
  if ($LASTEXITCODE -ne 0) { throw "Unable to create release/$Version" }
} elseif ($branch -notmatch '^release/') {
  throw "Release must be prepared on a release/* branch (current branch: $branch)"
}
```

Commands in this skill are PowerShell (Windows). On bash/Git Bash, use the equivalent commands.

### 2. Bump In-App Version

Update all version files — must stay in sync, show diff, confirm:

- `manifest.json` `"version": "$Version"`
- `package.json` `"version": "$Version"`
- `package-lock.json`: set **both** version fields to `$Version` — the top-level `"version"` and `packages[""].version`. Edit them by hand; only run `npm install --package-lock-only` as a fallback if the hand edit doesn't work.

### 3. Update What's New

Pick highlights from the commits since the last release:

```powershell
$tag = git describe --tags --abbrev=0
git log "$tag..HEAD" --oneline
```

Most commits are usually refactors or maintenance. Select only user-visible `feat`/`fix` commits.

Add a `RELEASE_NOTES` entry in `src/features/release-notes.js` for `$Version`:

- The key must exactly match `$Version` (no leading `v`)
- Add 3–8 concise, user-facing highlights from the release
- Keep each highlight short enough for the modal
- Do not add fixes or internal maintenance details unless they are meaningful to users
- Keep the newest release entry at the top of `RELEASE_NOTES`

Each highlight is a translation key (for example `releaseNotes056AppShortcuts`), so every key also needs:

- An English string in the `en` block of `src/core/languages.js`, next to the other `releaseNotes*` keys
- A translation in every `src/core/locales/<code>.js` (currently `de`, `es`, `fr`, `ja`, `ko`, `pt`, `ru`, `zh`)
- Non-English translations must differ from the English text. `tests/languages.test.js` enforces this.

Verify the version key is present:

```powershell
if (-not (Select-String -Path src/features/release-notes.js -SimpleMatch "'${Version}':" -Quiet)) { throw "Missing RELEASE_NOTES entry for $Version" }
```

The release workflow also validates this entry before packaging.

### 4. Validate

Install dependencies (a fresh worktree has no `node_modules`), then run lint and the release-related tests:

```powershell
npm ci --ignore-scripts
npm run lint
npx vitest run tests/release-notes.test.js tests/languages.test.js
```

Fix any failures before committing.

### 5. Commit

Verify only intended files will be committed:

```powershell
# fail if there are already staged changes — avoids including unrelated work
if (git diff --cached --name-only) { git diff --cached --name-only; throw 'Unexpected staged changes — stash or commit them first' }
git status --porcelain
git add -- manifest.json package.json package-lock.json src/features/release-notes.js src/core/languages.js src/core/locales
$allowed = '^(manifest\.json|package\.json|package-lock\.json|src/features/release-notes\.js|src/core/languages\.js|src/core/locales/[a-z-]+\.js)$'
$unexpected = git diff --cached --name-only | Where-Object { $_ -notmatch $allowed }
if ($unexpected) { throw "Unexpected staged files: $($unexpected -join ', ')" }
git diff --cached --name-only  # should list only release files
git commit -m "chore: release v$Version"
```

## Checklist

- [ ] On a valid release branch (`release/*`)
- [ ] Version from user, valid semver
- [ ] manifest.json + package.json + package-lock.json (both version fields) synced
- [ ] src/features/release-notes.js contains the matching version entry
- [ ] Every new release-note key has an English string and translations in all locales
- [ ] `npm run lint` and `npx vitest run tests/release-notes.test.js tests/languages.test.js` pass
