# @sveltejs/sv-utils

## 1.3.1

### Patch Changes

- perf(sv-utils): reduce bundle size by updating svelte ([#1636](https://github.com/sveltejs/cli/pull/1636))

## 1.3.0

### Minor Changes

- feat: allow comments in `json` transforms ([#1381](https://github.com/sveltejs/cli/pull/1381))

### Patch Changes

- fix(sv-utils): keep template literals intact in `js.common.parseExpression` and `js.common.areNodesEqual` ([#1580](https://github.com/sveltejs/cli/pull/1580))

- fix: Preserve the source's trailing newline in generated code ([#1565](https://github.com/sveltejs/cli/pull/1565))

- fix(sv-utils): match whole lines for key-only entries in `text.add` ([#1563](https://github.com/sveltejs/cli/pull/1563))

## 1.2.1

### Patch Changes

- chore(migrate): require svelte 5.59.2 for trailing-comment parsing ([#1544](https://github.com/sveltejs/cli/pull/1544))

## 1.2.0

### Minor Changes

- feat(sv-utils): add `pm.allowBuilds` and `pm.version`, deprecate the `pnpm` namespace ([#1488](https://github.com/sveltejs/cli/pull/1488))
  
  ```diff
  -if (packageManager === 'pnpm') {
  -	sv.file(file.findUp('pnpm-workspace.yaml'), pnpm.allowBuilds({ cwd, packages: ['sharp'] }));
  -}
  +pm.allowBuilds({ sv, file, cwd, packageManager, packages: ['sharp'] });
  ```

### Patch Changes

- fix(sv-utils): keep AST positions from `parse.svelte` in line with the source after a `<style lang="...">` block ([#1529](https://github.com/sveltejs/cli/pull/1529))

## 1.1.4

### Patch Changes

- fix: bump svelte to 5.58.1 so printed components keep their original whitespace ([#1493](https://github.com/sveltejs/cli/pull/1493))

## 1.1.3

### Patch Changes

- fix(sv-utils): `pnpm.allowBuilds` writes the `allowBuilds` map from pnpm 10.26 (was 11) ([#1487](https://github.com/sveltejs/cli/pull/1487))

## 1.1.2

### Patch Changes

- perf(sv-utils): make `transforms` treeshakable, so add-ons bundling sv-utils only ship what they use (up to 50x smaller) ([#1473](https://github.com/sveltejs/cli/pull/1473))

- chore(deps): update dependencies ([#1469](https://github.com/sveltejs/cli/pull/1469))

## 1.1.1

### Patch Changes

- feat(sv-utils): add `kitVersion` option to `kit.addHooksHandle` and a `resolveHooksTypesFrom` helper ([#1418](https://github.com/sveltejs/cli/pull/1418))

## 1.1.0

### Minor Changes

- feat: add `text.add` and `text.set`, deprecate `text.upsert` ([#1424](https://github.com/sveltejs/cli/pull/1424))
  
  `text.upsert` is now deprecated in favor of `text.add` to better reflect its behaviour:
   - `text.add` – Appends the value if missing (replaces `text.upsert`)
   - `text.set` – Sets or overwrites the value regardless of its presence

### Patch Changes

- fix(sv-utils): resolve the config object when `vite.config` default-exports a function without `defineConfig` ([#1431](https://github.com/sveltejs/cli/pull/1431))

- fix: bundle a single `esrap` so JSDoc-typed parameters in `.svelte` files are no longer wrapped in parentheses ([#1428](https://github.com/sveltejs/cli/pull/1428))

- fix: skip `pnpm-workspace.yaml` settings on pnpm < 10.5 ([#1430](https://github.com/sveltejs/cli/pull/1430))

## 1.0.2

### Patch Changes

- feat(sv-utils): add helpers for finding and removing static object properties ([#1395](https://github.com/sveltejs/cli/pull/1395))

## 1.0.1

### Patch Changes

- fix: parsing `.js/.ts` files with comments of `</script>` no longer fails unexpectedly ([#1393](https://github.com/sveltejs/cli/pull/1393))

- feat: add `defineDemoPage`, listing add-on demos in a floating `DemoLinks` post-it rendered from the root layout ([#1360](https://github.com/sveltejs/cli/pull/1360))

## 1.0.0

### Major Changes

- breaking: remove the migration-specific `libSubpathImports` helper ([#1241](https://github.com/sveltejs/cli/pull/1241))

- breaking: remove deprecated utilities and properties ([#1184](https://github.com/sveltejs/cli/pull/1184))

### Minor Changes

- feat: allow `js.function.call` to accept AST expression nodes as arguments ([#1232](https://github.com/sveltejs/cli/pull/1232))

- fix(sv-utils): detect pnpm version from the target project, and update `pnpm.allowBuilds` signature. ([#1320](https://github.com/sveltejs/cli/pull/1320))
  
  ```diff
  -pnpm.allowBuilds('sharp')
  +pnpm.allowBuilds({ cwd, packages: ['sharp'] })
  ```
- feat: add `@sveltejs/sv-utils/browser`, the environment-agnostic subset (parsers, transforms, language tooling) with no Node builtins, so it can be bundled for the browser ([#1331](https://github.com/sveltejs/cli/pull/1331))

### Patch Changes

- chore(migrate): bump `svelte` and `esrap` ([#1259](https://github.com/sveltejs/cli/pull/1259))

- fix: make named import helpers handle duplicate, aliased, and repeated imports correctly ([#1232](https://github.com/sveltejs/cli/pull/1232))

- chore(deps): replace `semver` with `verkit` ([#1186](https://github.com/sveltejs/cli/pull/1186))

- fix: ignore unknown style languages when parsing Svelte code ([#1265](https://github.com/sveltejs/cli/pull/1265))

- feat: expose `isRangeWithin` to check if a version range is fully covered by another ([#1195](https://github.com/sveltejs/cli/pull/1195))

- feat: add more helpers for analyzing and manipulating ASTs ([#1236](https://github.com/sveltejs/cli/pull/1236))

- feat: expose the full `ast` from `svelteConfig.read` ([#1138](https://github.com/sveltejs/cli/pull/1138))

- docs(svelte-config): fix incorrect documentation about default config file ([#1138](https://github.com/sveltejs/cli/pull/1138))

- feat(sv-utils): add `commandExists` ([#1323](https://github.com/sveltejs/cli/pull/1323))

- fix: bump esrap to 2.3.6 to preserve generic type arguments and annotations during sveltekit-3 migrations ([#1294](https://github.com/sveltejs/cli/pull/1294))

- fix: add zimmerframe types ([#1323](https://github.com/sveltejs/cli/pull/1323))

## 1.0.0-next.5

### Minor Changes

- fix(sv-utils): detect pnpm version from the target project, and update `pnpm.allowBuilds` signature. ([#1320](https://github.com/sveltejs/cli/pull/1320))
  
  ```diff
  -pnpm.allowBuilds('sharp')
  +pnpm.allowBuilds({ cwd, packages: ['sharp'] })
  ```
- feat: add `@sveltejs/sv-utils/browser`, the environment-agnostic subset (parsers, transforms, language tooling) with no Node builtins, so it can be bundled for the browser ([#1331](https://github.com/sveltejs/cli/pull/1331))

### Patch Changes

- feat(sv-utils): add `commandExists` ([#1323](https://github.com/sveltejs/cli/pull/1323))

- fix: add zimmerframe types ([#1323](https://github.com/sveltejs/cli/pull/1323))

## 1.0.0-next.4

### Patch Changes

- fix: bump esrap to 2.3.6 to preserve generic type arguments and annotations during sveltekit-3 migrations ([#1294](https://github.com/sveltejs/cli/pull/1294))

## 1.0.0-next.3

### Patch Changes

- feat: expose `isRangeWithin` to check if a version range is fully covered by another ([#1195](https://github.com/sveltejs/cli/pull/1195))

## 1.0.0-next.2
### Patch Changes


- fix: ignore unknown style languages when parsing Svelte code ([#1265](https://github.com/sveltejs/cli/pull/1265))

## 1.0.0-next.1
### Patch Changes


- chore(migrate): bump `svelte` and `esrap` ([#1259](https://github.com/sveltejs/cli/pull/1259))

## 1.0.0-next.0
### Major Changes


- breaking: remove the migration-specific `libSubpathImports` helper ([#1241](https://github.com/sveltejs/cli/pull/1241))


- breaking: remove deprecated utilities and properties ([#1184](https://github.com/sveltejs/cli/pull/1184))


### Minor Changes


- feat: allow `js.function.call` to accept AST expression nodes as arguments ([#1232](https://github.com/sveltejs/cli/pull/1232))


### Patch Changes


- fix: make named import helpers handle duplicate, aliased, and repeated imports correctly ([#1232](https://github.com/sveltejs/cli/pull/1232))


- chore(deps): replace `semver` with `verkit` ([#1186](https://github.com/sveltejs/cli/pull/1186))


- feat: add more helpers for analyzing and manipulating ASTs ([#1236](https://github.com/sveltejs/cli/pull/1236))


- feat: expose the full `ast` from `svelteConfig.read` ([#1138](https://github.com/sveltejs/cli/pull/1138))


- docs(svelte-config): fix incorrect documentation about default config file ([#1138](https://github.com/sveltejs/cli/pull/1138))

## 0.3.3
### Patch Changes


- feat: add SvelteKit 3 helpers - `isKit3`, `resolveLibPrefix`, `libSubpathImports` ([#1199](https://github.com/sveltejs/cli/pull/1199))

## 0.3.2
### Patch Changes


- fix: recognize the `nub` package manager ([#1187](https://github.com/sveltejs/cli/pull/1187))

## 0.3.1
### Patch Changes


- feat(env): add `defineEnv().importEnv` to import from the environment module (`$app/env` declared, `$app/environment` legacy) without branching on mode ([#1150](https://github.com/sveltejs/cli/pull/1150))


- fix: prevent `parseExpression` from duplicating nearby comments ([#1146](https://github.com/sveltejs/cli/pull/1146))

## 0.3.0
### Minor Changes


- Add `defineEnv` helper for version-aware environment variable access (`$app/env` or legacy `$env`) ([#1122](https://github.com/sveltejs/cli/pull/1122))


- Add `svelteConfig` helper (`find`, `read`, `edit`) to locate and edit the svelte config whether it lives in `svelte.config.{js,ts}` or the `sveltekit()` call in `vite.config.{js,ts}` ([#1119](https://github.com/sveltejs/cli/pull/1119))

## 0.2.2
### Patch Changes


- fix: `js.common.appendFromString` no longer corrupts the output when called multiple times with comments ([#1081](https://github.com/sveltejs/cli/pull/1081))


- fix: prevent `js.exports.createNamed` from crashing when the AST contains an exported function or class declaration ([#1084](https://github.com/sveltejs/cli/pull/1084))


- fix: `js.imports.addNamed` now respects `isType` when merging into an existing import declaration ([#1080](https://github.com/sveltejs/cli/pull/1080))


- fix: `js.object.create` no longer corrupts the AST when an object value contains a `type` property ([#1082](https://github.com/sveltejs/cli/pull/1082))

## 0.2.1
### Patch Changes


- add `minVersion` & `coerceVersion` from `semver`. Deprecate `splitVersion` ([#1069](https://github.com/sveltejs/cli/pull/1069))


- handle `pnpm@11`: add `pnpm.allowBuilds` helper that auto-detects the installed pnpm version and writes to `allowBuilds` (pnpm 11+) or the legacy `onlyBuiltDependencies` list (pnpm 10). Deprecate `pnpm.onlyBuiltDependencies` ([#1074](https://github.com/sveltejs/cli/pull/1074))


- improve `svelte` version detection ([#1075](https://github.com/sveltejs/cli/pull/1075))

## 0.2.0
### Minor Changes


- feat: decouple sv / sv-utils, explicit public API, deprecation pass ([#1046](https://github.com/sveltejs/cli/pull/1046))
  
  **`@sveltejs/sv-utils`**
  
  - Rename file helpers: `readFile` -> `loadFile`, `writeFile` -> `saveFile`, `getPackageJson` -> `loadPackageJson`
  - Add `pnpm.onlyBuiltDependencies()` transform for `pnpm-workspace.yaml`
  - Export `YamlDocument` type from parsers
  - Remove `commonFilePaths`, `installPackages` (moved internal to `sv`)
  
  **`sv`**
  
  - `create()` signature changed to `create({ cwd, ...options })`. The old `create(cwd, options)` is deprecated and will be removed in the next major release.
  - `sv.pnpmBuildDependency()` is deprecated and will be removed in the next major release. Use `sv.file()` with `pnpm.onlyBuiltDependencies()` from `@sveltejs/sv-utils` instead.
  - `workspace.file.prettierignore`, `.prettierrc`, `.eslintConfig`, `.vscodeSettings`, `.vscodeExtensions` are deprecated and will be removed in the next major release. Use the raw strings directly (e.g. `'.prettierignore'`).
  - Add `workspace.file.findUp()` to locate files by walking up the directory tree.
  - Add `api-surface.md` snapshots (auto-generated on build) to track the public API of `sv` and `@sveltejs/sv-utils`.
  - Remove `setup`, `createProject`, `startPreview`, `addPnpmBuildDependencies` from `sv/testing` exports.
  - Make type exports explicit (no more `export type *`). Removed types that were never part of the intended public API: `PackageDefinition`, `Scripts`, `TestDefinition`.

- feat: replace `sv.pnpmBuildDependency` with `sv.file` + `pnpm.onlyBuiltDependencies` helper and `file.findUp` ([#1037](https://github.com/sveltejs/cli/pull/1037))


### Patch Changes


- fix: `svelte.addFragment` now accept types ([#1049](https://github.com/sveltejs/cli/pull/1049))

## 0.1.0
### Minor Changes


- feat: community add-ons are now **experimental** ([#1020](https://github.com/sveltejs/cli/pull/1020))

## 0.0.5
### Patch Changes


- feat(sv-utils): all semantic colors now accept `string | string[]` ([#1024](https://github.com/sveltejs/cli/pull/1024))

## 0.0.4
### Patch Changes


- refactor: move files utilities to `@sveltejs/sv-utils` ([#1002](https://github.com/sveltejs/cli/pull/1002))


- feat: add `transform` api to simplify add-on creation ([#1001](https://github.com/sveltejs/cli/pull/1001))

## 0.0.3
### Patch Changes


- feat: add color `hidden` ([#966](https://github.com/sveltejs/cli/pull/966))

## 0.0.2
### Patch Changes


- fix: more robust handling of non-idiomatic Vite configs ([#942](https://github.com/sveltejs/cli/pull/942))


- feat: creation of `@sveltejs/sv-utils` to build addons _(experimental)_ ([#917](https://github.com/sveltejs/cli/pull/917))
