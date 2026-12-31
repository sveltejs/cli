# sv

## 1.13.0

### Minor Changes

- feat(migrate): package-4 migration ([#1602](https://github.com/sveltejs/cli/pull/1602))

### Patch Changes

- chore(deps): update scaffolded dependencies, including `@sveltejs/adapter-auto` to `^10.0.0` ([#1611](https://github.com/sveltejs/cli/pull/1611))
- Updated dependencies [[`f54d60b`](https://github.com/sveltejs/cli/commit/f54d60be48398cfcdf722acb22d5a6da87636afd)]:
  - @sveltejs/sv-utils@1.3.1

## 1.12.1

### Patch Changes

- fix(migrate): include Svelte sources from workspace and local path dependencies in the TypeScript 7 migration's content mapper ([#1612](https://github.com/sveltejs/cli/pull/1612))

## 1.12.0

### Minor Changes

- feat(migrate): add `sv migrate class` to replace `class:` directives with a single `class` attribute ([#1575](https://github.com/sveltejs/cli/pull/1575))

### Patch Changes

- fix: rename `arg0` parameter to `event` ([#1595](https://github.com/sveltejs/cli/pull/1595))

- fix: resolve pnpm, Yarn and Bun dependency catalogs in migrations and add-ons and ask before updating shared entries ([#1594](https://github.com/sveltejs/cli/pull/1594))

## 1.11.0

### Minor Changes

- feat: add `typescript-7` migration to add explicit annotations to SvelteKit `.ts/.js` files ([#1532](https://github.com/sveltejs/cli/pull/1532))

### Patch Changes

- fix(migrate): preserve leading UTF-8 byte order marks without shifting component edits ([#1584](https://github.com/sveltejs/cli/pull/1584))

## 1.10.1

### Patch Changes

- fix(migrate): preserve custom lib aliases ([#1571](https://github.com/sveltejs/cli/pull/1571))

- fix(migrate): make `svelte-config` a prerequisite task of the `sveltekit-3` migration ([#1569](https://github.com/sveltejs/cli/pull/1569))

- fix(migrate): stop the `sveltekit-3` migration when `svelte.config` uses a spread, instead of losing its options ([#1568](https://github.com/sveltejs/cli/pull/1568))

- fix(create): use `devEngines` when `pnpm` is selected ([#1559](https://github.com/sveltejs/cli/pull/1559))

- fix(sv): exit with a diagnostic when a prompt hits a non-interactive stdin ([#1558](https://github.com/sveltejs/cli/pull/1558))
- Updated dependencies [[`6ee8d84`](https://github.com/sveltejs/cli/commit/6ee8d841cf9157a8cb90047658326d4fd49d9ae9), [`667b37d`](https://github.com/sveltejs/cli/commit/667b37d42611bccde93f6109df593cec672906cb), [`ed07fa9`](https://github.com/sveltejs/cli/commit/ed07fa9a8f0a763473b983d709114663f65914bc), [`8d43f30`](https://github.com/sveltejs/cli/commit/8d43f3096e147c26e7a040dace0a5f6862a8f148)]:
  - @sveltejs/sv-utils@1.3.0

## 1.10.0

### Minor Changes

- feat(sveltekit-adapter): use `@sveltejs/adapter-cloudflare` v10 and remove the `cfTarget` option ([#1533](https://github.com/sveltejs/cli/pull/1533))

### Patch Changes

- fix(add): keep the full value of add-on options that contain a `:`, like `url:https://example.com` ([#1545](https://github.com/sveltejs/cli/pull/1545))

- fix(better-auth): add the D1 `DB` binding to `cloudflare.config.ts` ([#1533](https://github.com/sveltejs/cli/pull/1533))

- chore(migrate): require svelte 5.59.2 for trailing-comment parsing ([#1544](https://github.com/sveltejs/cli/pull/1544))

- fix(sv): next steps now account for dependencies added by other add-ons in the same run ([#1547](https://github.com/sveltejs/cli/pull/1547))
- Updated dependencies [[`2beea71`](https://github.com/sveltejs/cli/commit/2beea71342ed9d0cec2b75b3de5be012a214a4ad)]:
  - @sveltejs/sv-utils@1.2.1

## 1.9.1

### Patch Changes

- fix(create): keep the name and version of versioned scoped imports like `@scope/name@1.2.3` in `--from-playground` ([#1539](https://github.com/sveltejs/cli/pull/1539))

- fix(create): tighten `--from-playground` dependency detection, packages that start with `svelte` like `svelte-check` or `svelte-preprocess` are no longer dropped ([#1541](https://github.com/sveltejs/cli/pull/1541))

## 1.9.0

### Minor Changes

- feat(migrate): add `const` migration to turn `{@const x = y}` into `{const x = $derived(y)}` ([#1528](https://github.com/sveltejs/cli/pull/1528))

### Patch Changes

- feat(addons): add an optional display `name` to add-ons, defaulting to the `id` in title case, and show it in the `sv add` prompt ([#1502](https://github.com/sveltejs/cli/pull/1502))

## 1.8.0

### Minor Changes

- feat: pick community add-ons from a searchable list in the add-on prompt ([#1503](https://github.com/sveltejs/cli/pull/1503))

### Patch Changes

- fix(devtools): ensure project meets minimum requirements ([#1508](https://github.com/sveltejs/cli/pull/1508))

- fix: remove `sideEffects` field from library template package.json ([#1516](https://github.com/sveltejs/cli/pull/1516))

- fix(mdsvex): link to docs instead of vscode extension ([#1519](https://github.com/sveltejs/cli/pull/1519))

- fix(migrate): preserve inline `type` imports when consolidating SvelteKit parameter matchers ([#1531](https://github.com/sveltejs/cli/pull/1531))

- fix(migrate): emit `#lib` inside `<style>` tags following an upstream fix in `vite@8.4.0` ([#1513](https://github.com/sveltejs/cli/pull/1513))

- fix(paraglide): set strategy to `url` ([#1527](https://github.com/sveltejs/cli/pull/1527))

- fix(drizzle): allow public key retrieval for the local `mysql2` docker database to support `mysql2@3.26` ([#1522](https://github.com/sveltejs/cli/pull/1522))

- fix(sv): no longer add `esbuild` to `allowBuilds` in `pnpm` when the project uses Vite 8 or newer ([#1523](https://github.com/sveltejs/cli/pull/1523))

- fix(sv): formatting behaviour is now tied to the project's `format` or `fmt script and will no longer look for a `prettier` binary as a fallback ([#1456](https://github.com/sveltejs/cli/pull/1456))

- fix(migrate): `lib-alias` task rewrites every instance of `$lib` instead of just the first instance in a line ([#1530](https://github.com/sveltejs/cli/pull/1530))

- fix(migrate): narrow search pattern for the `error()` migration ([#1518](https://github.com/sveltejs/cli/pull/1518))
- Updated dependencies [[`c1e9f9e`](https://github.com/sveltejs/cli/commit/c1e9f9e3a0751f55e85132490f76fe2453eb6a4e), [`713e6b6`](https://github.com/sveltejs/cli/commit/713e6b6af8d5be817d6d2fb4d4c8cfeb677c6066)]:
  - @sveltejs/sv-utils@1.2.0

## 1.7.1

### Patch Changes

- feat(create): add `.cloudflare` to the template `.gitignore` ([#1504](https://github.com/sveltejs/cli/pull/1504))

- fix(migrate): `sveltekit-3` now rewrites `$lib` imports in `.storybook/` ([#1507](https://github.com/sveltejs/cli/pull/1507))
- Updated dependencies [[`6fac741`](https://github.com/sveltejs/cli/commit/6fac7411c26343a324a8348fbe806ade939c54eb)]:
  - @sveltejs/sv-utils@1.1.4

## 1.7.0

### Minor Changes

- feat(devtools): add DevTools as official add-on ([#1471](https://github.com/sveltejs/cli/pull/1471))

### Patch Changes

- fix(eslint): use `recommendedTypeChecked` in TypeScript projects ([#1497](https://github.com/sveltejs/cli/pull/1497))

- chore(mdsvex): use stable releases ([#1496](https://github.com/sveltejs/cli/pull/1496))

## 1.6.0

### Minor Changes

- feat(create, add): `--package-manager <pm>`, combine with `--no-install` to skip installing ([#1480](https://github.com/sveltejs/cli/pull/1480))

- feat(addons): expose resolved setup options and `dependsOn` preferred options ([#1419](https://github.com/sveltejs/cli/pull/1419))

- feat(mdsvex): use mdsvex next ([#1472](https://github.com/sveltejs/cli/pull/1472))

### Patch Changes

- feat(migrate): `-C` alias for `--cwd` ([#1481](https://github.com/sveltejs/cli/pull/1481))

- fix(migrate): keep `undefined` in generated dynamic env schemas (`input => input`), so `A ?? B` fallbacks keep working ([#1483](https://github.com/sveltejs/cli/pull/1483))

- fix(migrate): run `svelte-kit sync` from the project's installed bin (`pnpm exec`, not `pnpm dlx`) ([#1486](https://github.com/sveltejs/cli/pull/1486))

- feat(migrate): searchable migration list ([#1490](https://github.com/sveltejs/cli/pull/1490))

- fix(ai-tools): use the selected package manager for local MCP configuration ([#1489](https://github.com/sveltejs/cli/pull/1489))
- Updated dependencies [[`80997e7`](https://github.com/sveltejs/cli/commit/80997e730f263bdde7569872d421c80c5d16b9d3)]:
  - @sveltejs/sv-utils@1.1.3

## 1.5.0

### Minor Changes

- feat(cli): add searchable multiselect options ([#1477](https://github.com/sveltejs/cli/pull/1477))

### Patch Changes

- fix(migrate): clear stale `.svelte-kit` files when migrating to SvelteKit 3 ([#1468](https://github.com/sveltejs/cli/pull/1468))

- fix(migrate): flag obsolete `.svelte-kit` includes when migrating to SvelteKit 3 ([#1467](https://github.com/sveltejs/cli/pull/1467))

- fix(better-auth): drop the `.ts` extension from `$lib` imports in SvelteKit 2 projects ([#1478](https://github.com/sveltejs/cli/pull/1478))

- fix(better-auth): read the D1 binding from `cloudflare:workers` on SvelteKit 3 and add the `DB` binding to the wrangler config ([#1476](https://github.com/sveltejs/cli/pull/1476))

- chore(deps): update dependencies ([#1469](https://github.com/sveltejs/cli/pull/1469))

- fix(add): warn when an add-on's `@sveltejs/sv-utils` peer major differs from the one `sv` ships, and print the `npx sv@<version> add` command to rerun ([#1475](https://github.com/sveltejs/cli/pull/1475))
- Updated dependencies [[`f47c7bd`](https://github.com/sveltejs/cli/commit/f47c7bde9f0446fd408b511a74471faf9e9b7f3c), [`3e57eee`](https://github.com/sveltejs/cli/commit/3e57eeec4ab1b04b0b558eb693b9a1c59bbac9ec)]:
  - @sveltejs/sv-utils@1.1.2

## 1.4.0

### Minor Changes

- feat(ai-tools): ask a separate question for `AGENTS.md` when needed ([#1454](https://github.com/sveltejs/cli/pull/1454))

### Patch Changes

- fix(sv check): only run `svelte-check` when it's installed in the project (global installs are ignored) ([#1460](https://github.com/sveltejs/cli/pull/1460))

- fix(addons): import the `Handle` and `Reroute` types from `@sveltejs/kit` in SvelteKit 2 projects ([#1418](https://github.com/sveltejs/cli/pull/1418))

- fix(migrate): mark `rewriteRelativeImportExtensions` with an `@migration-task` comment when the `lib-alias` task runs ([#1464](https://github.com/sveltejs/cli/pull/1464))

- fix(create): print the directory when a conflict is detected and narrow conflict detection logic ([#1465](https://github.com/sveltejs/cli/pull/1465))
- Updated dependencies [[`b680da8`](https://github.com/sveltejs/cli/commit/b680da84e8cb0fdb2da63bbaf8f7da3b9bace366)]:
  - @sveltejs/sv-utils@1.1.1

## 1.3.0

### Minor Changes

- feat: add Pi client, set up through the `@sveltejs/pi` package by default ([#1446](https://github.com/sveltejs/cli/pull/1446))

- feat(ai-tools): add an `optInSkills` option (e.g. `svelte-mcp-feedback`), asked for every client that supports skills (including when using the Svelte plugin) ([#1448](https://github.com/sveltejs/cli/pull/1448))

### Patch Changes

- chore(ai-tools): sync skills ([#1447](https://github.com/sveltejs/cli/pull/1447))

- fix(migrate): use `ts` extension when the project is an app ([#1443](https://github.com/sveltejs/cli/pull/1443))

## 1.2.0

### Minor Changes

- feat(sveltekit-adapter): add `bun` option ([#1414](https://github.com/sveltejs/cli/pull/1414))

### Patch Changes

- fix(sveltekit-adapter): remove legacy Cloudflare platform types ([#1435](https://github.com/sveltejs/cli/pull/1435))

- fix(sv): set `engineStrict` in `pnpm-workspace.yaml` for pnpm projects, `engine-strict` in `.npmrc` otherwise ([#1344](https://github.com/sveltejs/cli/pull/1344))

- fix(addons): include eslint and prettier JS configs in Kit 3 type checking ([#1438](https://github.com/sveltejs/cli/pull/1438))

- fix(migrate): add a migration-task for non-static `redirect` calls ([#1415](https://github.com/sveltejs/cli/pull/1415))

- fix(storybook): allow `esbuild` build script when running `create-storybook` with `pnpm dlx` ([#1426](https://github.com/sveltejs/cli/pull/1426))

- fix: bundle a single `esrap` so JSDoc-typed parameters in `.svelte` files are no longer wrapped in parentheses ([#1428](https://github.com/sveltejs/cli/pull/1428))
- Updated dependencies [[`cee3023`](https://github.com/sveltejs/cli/commit/cee30231aee953f5cec8f5bec627251a50277bf9), [`23513c9`](https://github.com/sveltejs/cli/commit/23513c979607b2df184ee3023ca317a1df0c30b3), [`3e82521`](https://github.com/sveltejs/cli/commit/3e825211455be784c17c5b1ed1e57149b6f0b4e2), [`d15e84f`](https://github.com/sveltejs/cli/commit/d15e84f26d2130683bbb378743a3af810bc89329)]:
  - @sveltejs/sv-utils@1.1.0

## 1.1.1

### Patch Changes

- fix(migrate): rewrite `$lib` in project instead of only `src` ([#1395](https://github.com/sveltejs/cli/pull/1395))
  fix(migrate): remove the obsolete `files.lib` config option
  fix(migrate): deconflict top level declarations between `svelte.config.js` and `vite.config.js` when merging them
  fix(migrate): bump `@sveltejs/package` to `3.0`
  fix(migrate): fix navigation hooks migration
- Updated dependencies [[`e8aec04`](https://github.com/sveltejs/cli/commit/e8aec0413f8846f005bbb364a57a058e1936aa8e)]:
  - @sveltejs/sv-utils@1.0.2

## 1.1.0

### Minor Changes

- feat: type the options of official add-ons (`OfficialAddonOptions`), and let add-on authors declare theirs with `defineAddonOptions<Values>()` ([#1335](https://github.com/sveltejs/cli/pull/1335))

### Patch Changes

- chore(create): bump `create-vite` to 9.2.1 ([#1340](https://github.com/sveltejs/cli/pull/1340))

- fix: Add-on ordering through the API now works with official and community add-ons. Key `officialAddons` by add-on id, using `'sveltekit-adapter'`, `'better-auth'`, and `'ai-tools'` instead of `sveltekitAdapter`, `betterAuth`, and `aiTools`. `dependsOn` and `runsAfter` also accept community add-on ids when those add-ons are included in the same command. The CLI interface is unchanged. ([#1330](https://github.com/sveltejs/cli/pull/1330))

- fix(sveltekit-adapter): keep `$app/types` in tsconfig `types` with Cloudflare on SvelteKit 3 ([#1346](https://github.com/sveltejs/cli/pull/1346))

- fix(sv): install `@types/node` and add `node` to `tsconfig.json` when needed ([#1391](https://github.com/sveltejs/cli/pull/1391))
  fix(sv): preserve `$app/types` when overriding tsconfig's `compilerOptions.types` in Kit 3
- fix(migrate): always report the adapter-node `ORIGIN` task when `@sveltejs/adapter-node` is installed ([#1373](https://github.com/sveltejs/cli/pull/1373))

- feat(playwright): add a `demo` option so the `/demo/playwright` page is only created on request ([#1360](https://github.com/sveltejs/cli/pull/1360))

- fix(sv): update `demo` template to use `prefersReducedMotion` ([#1407](https://github.com/sveltejs/cli/pull/1407))

- fix(cli): Bump `svelte` to match `kit`'s minimum peer dependency ([#1390](https://github.com/sveltejs/cli/pull/1390))

- fix: keep root config files and `test(s)` folders in Kit 3 `tsconfig` `include` ([#1379](https://github.com/sveltejs/cli/pull/1379))

- fix(migrate): keep the `string` parameter type of TypeScript param matchers when migrating to `defineParams` ([#1384](https://github.com/sveltejs/cli/pull/1384))

- fix(paraglide): display next steps according to user input and deduplicate provided locales ([#1386](https://github.com/sveltejs/cli/pull/1386))
- Updated dependencies [[`88c40ee`](https://github.com/sveltejs/cli/commit/88c40ee2414e34da5dd759775037c427fd6d15ee), [`8bafea4`](https://github.com/sveltejs/cli/commit/8bafea41b33b53d0895a63c5139d71d006fcd682)]:
  - @sveltejs/sv-utils@1.0.1

## 1.0.1

### Patch Changes

- chore: remove node runtime dependency ([#1356](https://github.com/sveltejs/cli/pull/1356))

## 1.0.0

### Major Changes

- breaking(migrate): move migrations into `sv`, add task-based `sveltekit-3` and `$app/state` migrations, and delegate unmaintained legacy migrations to `svelte-migrate@1` ([#1138](https://github.com/sveltejs/cli/pull/1138))

- breaking(addons): limit the `experimental` add-on to enabling experimental features ([#1241](https://github.com/sveltejs/cli/pull/1241))

- breaking: remove deprecated utilities and properties ([#1184](https://github.com/sveltejs/cli/pull/1184))

### Minor Changes

- feat(migrate): list migration tasks ([#1249](https://github.com/sveltejs/cli/pull/1249))

- feat(create): use `#lib` instead of `$lib` ([#1185](https://github.com/sveltejs/cli/pull/1185))

- feat(migrate): migrate SvelteKit 3 dependencies and replace `$lib` with `#lib` ([#1241](https://github.com/sveltejs/cli/pull/1241))

- cli: community add-on API is now official (no longer experimental), and the `addon` template is selectable in `sv create`. Go and build with it! ([#1308](https://github.com/sveltejs/cli/pull/1308))

- feat(cli): Community add-ons no longer require scoped package names ([#1216](https://github.com/sveltejs/cli/pull/1216))

### Patch Changes

- chore: use stable SvelteKit 3 package versions ([#1342](https://github.com/sveltejs/cli/pull/1342))

- chore(drizzle): bump `@types/better-sqlite3` to v9 ([#1272](https://github.com/sveltejs/cli/pull/1272))

- chore(migrate): bump `svelte` and `esrap` ([#1259](https://github.com/sveltejs/cli/pull/1259))

- chore: bump repo to `pnpm` 11 ([#1339](https://github.com/sveltejs/cli/pull/1339))

- fix(sv): clear a previously installed add-on before installing it again, and resolve `sv`'s `node_modules` from its own `package.json` ([#1313](https://github.com/sveltejs/cli/pull/1313))

- fix(migrate): ignore root paths when removing leading forward slash ([#1269](https://github.com/sveltejs/cli/pull/1269))

- docs(create): explain `sv add` in generated READMEs ([#1338](https://github.com/sveltejs/cli/pull/1338))

- fix(migrate): update `@sveltejs/package` for SvelteKit 3 ([#1336](https://github.com/sveltejs/cli/pull/1336))

- fix(paraglide): adjust paraglide add-on ([#1244](https://github.com/sveltejs/cli/pull/1244))

- fix(cli): align the minimum Node.js version with SvelteKit 3 ([#1273](https://github.com/sveltejs/cli/pull/1273))

- fix: ignore unknown style languages when parsing Svelte code ([#1265](https://github.com/sveltejs/cli/pull/1265))

- fix: don't fail on a local add-on whose previous symlink target is gone ([#1326](https://github.com/sveltejs/cli/pull/1326))

- fix: remove the README adapter hint when a non-`auto` adapter is selected ([#1329](https://github.com/sveltejs/cli/pull/1329))

- fix(create): add explicit file endings ([#1255](https://github.com/sveltejs/cli/pull/1255))

- chore(addons): rename the `experimental` add-on's SvelteKit option to `kit-3-next` ([#1138](https://github.com/sveltejs/cli/pull/1138))

- feat(cli): skip the package manager prompt when no dependency needs installing ([#1195](https://github.com/sveltejs/cli/pull/1195))

- fix(create): include project source and Vite config files in generated TypeScript and JavaScript configs ([#1284](https://github.com/sveltejs/cli/pull/1284))

- chore(cli): sv.removeFile ([#1238](https://github.com/sveltejs/cli/pull/1238))

- chore(deps): replace `tar-fs` with `modern-tar` ([#1230](https://github.com/sveltejs/cli/pull/1230))

- fix(cli): omit undetected package managers from install prompt ([#1230](https://github.com/sveltejs/cli/pull/1230))

- fix: transform `$lib` to relative path in style tags ([#1266](https://github.com/sveltejs/cli/pull/1266))

- chore(sv): replace `tiny-glob` with `fs.readdirSync` ([#1311](https://github.com/sveltejs/cli/pull/1311))

- fix(addons): update adapter versions ([#1258](https://github.com/sveltejs/cli/pull/1258))

- fix(create): use SvelteKit 3 adapter versions in templates so new projects without an explicit adapter don't install the old `@sveltejs/adapter-auto` ([#1285](https://github.com/sveltejs/cli/pull/1285))

- feat(sv-utils): add `commandExists` ([#1323](https://github.com/sveltejs/cli/pull/1323))

- fix(create): use selected pm in library `build` command ([#1317](https://github.com/sveltejs/cli/pull/1317))

- fix(migrate): various tweaks ([#1255](https://github.com/sveltejs/cli/pull/1255))

- feat(cli): Add `@sveltejs/enhanced-img` as a new official addon ([#1300](https://github.com/sveltejs/cli/pull/1300))

- chore(cli): bump `vite` to 8.3 ([#1291](https://github.com/sveltejs/cli/pull/1291))

- feat(drizzle): add `node:sqlite` ([#1230](https://github.com/sveltejs/cli/pull/1230))

- fix(cli): skip formatting if the project has no detectable formatter ([#1298](https://github.com/sveltejs/cli/pull/1298))

- chore(addon-tests): document default values for `prepareServer` ([#1230](https://github.com/sveltejs/cli/pull/1230))

- fix(addon): relax dependency fields restriction on community add-ons ([#1233](https://github.com/sveltejs/cli/pull/1233))

- fix(migrate): specify full version range for sveltekit and adapters ([#1292](https://github.com/sveltejs/cli/pull/1292))

- fix(migrate): handle overlapping comments while merging ([#1264](https://github.com/sveltejs/cli/pull/1264))

- fix(create): remove `"sourceMap": true` from tsconfig options ([#1281](https://github.com/sveltejs/cli/pull/1281))

- fix: add zimmerframe types ([#1323](https://github.com/sveltejs/cli/pull/1323))

- chore(addons): rename the `experimental` add-on's `versions` option value to `kit-3` ([#1185](https://github.com/sveltejs/cli/pull/1185))
- Updated dependencies [[`897b3c0`](https://github.com/sveltejs/cli/commit/897b3c0c50f87904222e6d167c55c7c71b70a9a9), [`c632951`](https://github.com/sveltejs/cli/commit/c632951e452630591ddc3cc9ad9545e8172322e1), [`a4ad77e`](https://github.com/sveltejs/cli/commit/a4ad77ea6ba4cbe9ed356d0982f54154646f33a1), [`86e4195`](https://github.com/sveltejs/cli/commit/86e419546ab931e14f2038fc2bdc9c6b4048defd), [`cc986e5`](https://github.com/sveltejs/cli/commit/cc986e5cc7079815ca2b1ab4b788d44192a83653), [`a4ad77e`](https://github.com/sveltejs/cli/commit/a4ad77ea6ba4cbe9ed356d0982f54154646f33a1), [`da31828`](https://github.com/sveltejs/cli/commit/da3182868850305f9e054b81dce39eb7babeb801), [`0038420`](https://github.com/sveltejs/cli/commit/003842033b10aaa33b515fbfea141be44d0acdd0), [`c7e7473`](https://github.com/sveltejs/cli/commit/c7e7473df952c295a93bcc8c2af36e0bca2fead1), [`7528887`](https://github.com/sveltejs/cli/commit/7528887b0a8e3375fc374199ec021b18d9577360), [`0c50d69`](https://github.com/sveltejs/cli/commit/0c50d693e32973b73c1f9acfe3f7043eb4ce5c3f), [`c7e7473`](https://github.com/sveltejs/cli/commit/c7e7473df952c295a93bcc8c2af36e0bca2fead1), [`9b86f62`](https://github.com/sveltejs/cli/commit/9b86f62d08ac1854b8937295905b2e0cb706c01b), [`ffa9807`](https://github.com/sveltejs/cli/commit/ffa98070cfd5c4b27398419a0243e464d9998311), [`25acc4c`](https://github.com/sveltejs/cli/commit/25acc4c79522e98d4f7d1e56934a1209d332a294), [`9b86f62`](https://github.com/sveltejs/cli/commit/9b86f62d08ac1854b8937295905b2e0cb706c01b)]:
  - @sveltejs/sv-utils@1.0.0

## 1.0.0-next.8

### Minor Changes

- cli: community add-on API is now official (no longer experimental), and the `addon` template is selectable in `sv create`. Go and build with it! ([#1308](https://github.com/sveltejs/cli/pull/1308))

### Patch Changes

- chore: bump repo to `pnpm` 11 ([#1339](https://github.com/sveltejs/cli/pull/1339))

- fix(sv): clear a previously installed add-on before installing it again, and resolve `sv`'s `node_modules` from its own `package.json` ([#1313](https://github.com/sveltejs/cli/pull/1313))

- docs(create): explain `sv add` in generated READMEs ([#1338](https://github.com/sveltejs/cli/pull/1338))

- fix(migrate): update `@sveltejs/package` for SvelteKit 3 ([#1336](https://github.com/sveltejs/cli/pull/1336))

- fix: don't fail on a local add-on whose previous symlink target is gone ([#1326](https://github.com/sveltejs/cli/pull/1326))

- fix: remove the README adapter hint when a non-`auto` adapter is selected ([#1329](https://github.com/sveltejs/cli/pull/1329))

- feat(sv-utils): add `commandExists` ([#1323](https://github.com/sveltejs/cli/pull/1323))

- feat(cli): Add `@sveltejs/enhanced-img` as a new official addon ([#1300](https://github.com/sveltejs/cli/pull/1300))

- chore(cli): bump `vite` to 8.3 ([#1291](https://github.com/sveltejs/cli/pull/1291))

- fix: add zimmerframe types ([#1323](https://github.com/sveltejs/cli/pull/1323))
- Updated dependencies [[`7528887`](https://github.com/sveltejs/cli/commit/7528887b0a8e3375fc374199ec021b18d9577360), [`0c50d69`](https://github.com/sveltejs/cli/commit/0c50d693e32973b73c1f9acfe3f7043eb4ce5c3f), [`9b86f62`](https://github.com/sveltejs/cli/commit/9b86f62d08ac1854b8937295905b2e0cb706c01b), [`9b86f62`](https://github.com/sveltejs/cli/commit/9b86f62d08ac1854b8937295905b2e0cb706c01b)]:
  - @sveltejs/sv-utils@1.0.0-next.5

## 1.0.0-next.7

### Patch Changes

- chore(sv): replace `tiny-glob` with `fs.readdirSync` ([#1311](https://github.com/sveltejs/cli/pull/1311))

- fix(create): use selected pm in library `build` command ([#1317](https://github.com/sveltejs/cli/pull/1317))

- fix(addon): relax dependency fields restriction on community add-ons ([#1233](https://github.com/sveltejs/cli/pull/1233))

## 1.0.0-next.6

### Patch Changes

- fix(cli): skip formatting if the project has no detectable formatter ([#1298](https://github.com/sveltejs/cli/pull/1298))

- fix(migrate): specify full version range for sveltekit and adapters ([#1292](https://github.com/sveltejs/cli/pull/1292))

## 1.0.0-next.5

### Patch Changes

- Updated dependencies [[`25acc4c`](https://github.com/sveltejs/cli/commit/25acc4c79522e98d4f7d1e56934a1209d332a294)]:
  - @sveltejs/sv-utils@1.0.0-next.4

## 1.0.0-next.4

### Minor Changes

- feat(cli): Community add-ons no longer require scoped package names ([#1216](https://github.com/sveltejs/cli/pull/1216))

### Patch Changes

- feat(cli): skip the package manager prompt when no dependency needs installing ([#1195](https://github.com/sveltejs/cli/pull/1195))
- Updated dependencies [[`da31828`](https://github.com/sveltejs/cli/commit/da3182868850305f9e054b81dce39eb7babeb801)]:
  - @sveltejs/sv-utils@1.0.0-next.3

## 1.0.0-next.3
### Patch Changes


- chore(drizzle): bump `@types/better-sqlite3` to v9 ([#1272](https://github.com/sveltejs/cli/pull/1272))


- fix(cli): align the minimum Node.js version with SvelteKit 3 ([#1273](https://github.com/sveltejs/cli/pull/1273))


- fix(create): include project source and Vite config files in generated TypeScript and JavaScript configs ([#1284](https://github.com/sveltejs/cli/pull/1284))


- fix(create): use SvelteKit 3 adapter versions in templates so new projects without an explicit adapter don't install the old `@sveltejs/adapter-auto` ([#1285](https://github.com/sveltejs/cli/pull/1285))


- fix(create): remove `"sourceMap": true` from tsconfig options ([#1281](https://github.com/sveltejs/cli/pull/1281))

## 1.0.0-next.2
### Patch Changes


- fix(migrate): ignore root paths when removing leading forward slash ([#1269](https://github.com/sveltejs/cli/pull/1269))


- fix: ignore unknown style languages when parsing Svelte code ([#1265](https://github.com/sveltejs/cli/pull/1265))


- fix: transform `$lib` to relative path in style tags ([#1266](https://github.com/sveltejs/cli/pull/1266))


- fix(migrate): handle overlapping comments while merging ([#1264](https://github.com/sveltejs/cli/pull/1264))

- Updated dependencies [[`cc986e5`](https://github.com/sveltejs/cli/commit/cc986e5cc7079815ca2b1ab4b788d44192a83653)]:
  - @sveltejs/sv-utils@1.0.0-next.2

## 1.0.0-next.1
### Patch Changes


- chore(migrate): bump `svelte` and `esrap` ([#1259](https://github.com/sveltejs/cli/pull/1259))


- fix(create): add explicit file endings ([#1255](https://github.com/sveltejs/cli/pull/1255))


- chore(cli): sv.removeFile ([#1238](https://github.com/sveltejs/cli/pull/1238))


- fix(addons): update adapter versions ([#1258](https://github.com/sveltejs/cli/pull/1258))


- fix(migrate): various tweaks ([#1255](https://github.com/sveltejs/cli/pull/1255))

- Updated dependencies [[`c632951`](https://github.com/sveltejs/cli/commit/c632951e452630591ddc3cc9ad9545e8172322e1)]:
  - @sveltejs/sv-utils@1.0.0-next.1

## 1.0.0-next.0
### Major Changes


- breaking(migrate): move migrations into `sv`, add task-based `sveltekit-3` and `$app/state` migrations, and delegate unmaintained legacy migrations to `svelte-migrate@1` ([#1138](https://github.com/sveltejs/cli/pull/1138))


- breaking(addons): limit the `experimental` add-on to enabling experimental features ([#1241](https://github.com/sveltejs/cli/pull/1241))


- breaking: remove deprecated utilities and properties ([#1184](https://github.com/sveltejs/cli/pull/1184))


### Minor Changes


- feat(migrate): list migration tasks ([#1249](https://github.com/sveltejs/cli/pull/1249))


- feat(create): use `#lib` instead of `$lib` ([#1185](https://github.com/sveltejs/cli/pull/1185))


- feat(migrate): migrate SvelteKit 3 dependencies and replace `$lib` with `#lib` ([#1241](https://github.com/sveltejs/cli/pull/1241))


### Patch Changes


- fix(paraglide): adjust paraglide add-on ([#1244](https://github.com/sveltejs/cli/pull/1244))


- chore(addons): rename the `experimental` add-on's SvelteKit option to `kit-3-next` ([#1138](https://github.com/sveltejs/cli/pull/1138))


- chore(deps): replace `tar-fs` with `modern-tar` ([#1230](https://github.com/sveltejs/cli/pull/1230))


- fix(cli): omit undetected package managers from install prompt ([#1230](https://github.com/sveltejs/cli/pull/1230))


- feat(drizzle): add `node:sqlite` ([#1230](https://github.com/sveltejs/cli/pull/1230))


- chore(addon-tests): document default values for `prepareServer` ([#1230](https://github.com/sveltejs/cli/pull/1230))


- chore(addons): rename the `experimental` add-on's `versions` option value to `kit-3` ([#1185](https://github.com/sveltejs/cli/pull/1185))

- Updated dependencies [[`897b3c0`](https://github.com/sveltejs/cli/commit/897b3c0c50f87904222e6d167c55c7c71b70a9a9), [`a4ad77e`](https://github.com/sveltejs/cli/commit/a4ad77ea6ba4cbe9ed356d0982f54154646f33a1), [`86e4195`](https://github.com/sveltejs/cli/commit/86e419546ab931e14f2038fc2bdc9c6b4048defd), [`a4ad77e`](https://github.com/sveltejs/cli/commit/a4ad77ea6ba4cbe9ed356d0982f54154646f33a1), [`0038420`](https://github.com/sveltejs/cli/commit/003842033b10aaa33b515fbfea141be44d0acdd0), [`c7e7473`](https://github.com/sveltejs/cli/commit/c7e7473df952c295a93bcc8c2af36e0bca2fead1), [`c7e7473`](https://github.com/sveltejs/cli/commit/c7e7473df952c295a93bcc8c2af36e0bca2fead1), [`ffa9807`](https://github.com/sveltejs/cli/commit/ffa98070cfd5c4b27398419a0243e464d9998311)]:
  - @sveltejs/sv-utils@1.0.0-next.0

## 0.17.0
### Minor Changes


- feat(ai-tools): replace `mcp` add-on with `ai-tools` add-on - set up the Svelte plugin (Claude Code, opencode) or pick individual tools (MCP server, skills, sub-agents) per client ([#1050](https://github.com/sveltejs/cli/pull/1050))


### Patch Changes


- fix: run prettier directly instead of through the package manager, and stop allowing builds for packages that no longer have install scripts (`@tailwindcss/oxide`, `sharp`) ([#1198](https://github.com/sveltejs/cli/pull/1198))


- fix(experimental): `@sveltejs/kit@next` projects now install, build and type-check - `#lib` imports instead of `$lib`, a `tsconfig` extending `$app/tsconfig`, and no options kit 3 removed ([#1199](https://github.com/sveltejs/cli/pull/1199))


- fix(drizzle): `remove better-sqlite3` from `allowBuilds` ([#1205](https://github.com/sveltejs/cli/pull/1205))
  chore(drizzle): bump `better-sqlite3` to `^13.0.2`

- fix(better-auth): use the `auth` CLI binary in the `auth:schema` script ([#1201](https://github.com/sveltejs/cli/pull/1201))

- Updated dependencies [[`86a4cce`](https://github.com/sveltejs/cli/commit/86a4cced4b8be35cff5b46d67a09839fa6eca775)]:
  - @sveltejs/sv-utils@0.3.3

## 0.16.6
### Patch Changes


- fix: format all created project files when using the prettier add-on ([#1192](https://github.com/sveltejs/cli/pull/1192))


- feat: smart(er) package manager selection ([#1190](https://github.com/sveltejs/cli/pull/1190))


- feat(cli): `addOption` is now available in the setup phase to dynamically add options to your add-on ([#1042](https://github.com/sveltejs/cli/pull/1042))

- Updated dependencies [[`580c2f7`](https://github.com/sveltejs/cli/commit/580c2f7ae34d733393c4e5c185feffe0f1fe9f8e)]:
  - @sveltejs/sv-utils@0.3.2

## 0.16.5
### Patch Changes


- chore(better-auth): bump better-auth to 1.6 and migrate CLI to the `auth` package ([#1058](https://github.com/sveltejs/cli/pull/1058))


- fix: ignore `types` flag when using the `addon` template ([#1177](https://github.com/sveltejs/cli/pull/1177))

## 0.16.4
### Patch Changes


- fix: emit Paraglide TypeScript declarations for reliable language-server updates ([#1172](https://github.com/sveltejs/cli/pull/1172))


- revert: remove paraglide reactive class ([#1168](https://github.com/sveltejs/cli/issues/1168)) ([#1176](https://github.com/sveltejs/cli/pull/1176))

## 0.16.3
### Patch Changes


- fix: add reactivity to paraglide ([#1168](https://github.com/sveltejs/cli/pull/1168))

## 0.16.2
### Patch Changes


- fix(better-auth): import `building` from `$app/env` when explicit environment variables are enabled ([#1150](https://github.com/sveltejs/cli/pull/1150))


- fix: use the detected package manager in add-on next steps (playwright, drizzle d1) ([#1133](https://github.com/sveltejs/cli/pull/1133))


- feat(prettier): generate a `prettier.config.js` file (with a JSDoc `@type`) instead of `.prettierrc`, giving editor autocompletion ([#1145](https://github.com/sveltejs/cli/pull/1145))


- fix: improve syntax for drizzle config ([#1146](https://github.com/sveltejs/cli/pull/1146))

- Updated dependencies [[`feff120`](https://github.com/sveltejs/cli/commit/feff12096e48ed92879a09660a67230baa3c3cd4), [`f85a0ea`](https://github.com/sveltejs/cli/commit/f85a0ea2a8f2b31b46eae86aea4d64cd0be3d254)]:
  - @sveltejs/sv-utils@0.3.1

## 0.16.1
### Patch Changes


- fix(cli): restore `sv create` and `sv add` when neither `--install` nor `--no-install` is passed ([#1128](https://github.com/sveltejs/cli/pull/1128))

## 0.16.0
### Minor Changes


- chore: bump templates to `@sveltejs/kit` `^2.62.0` and move svelte config to vite plugin (info: https://github.com/sveltejs/kit/pull/15944) ([#1119](https://github.com/sveltejs/cli/pull/1119))


### Patch Changes


- chore(sv): demo template uses the new `{const ...}` declaration tags ([sveltejs/svelte#18282](https://github.com/sveltejs/svelte/pull/18282)) ([#1110](https://github.com/sveltejs/cli/pull/1110))


- chore: support kit's explicit environment variables in `drizzle` and `better-auth` ([#1122](https://github.com/sveltejs/cli/pull/1122))


- add(experimental): new add-on to toggle experimental flags and opt into `@next` versions ([#1121](https://github.com/sveltejs/cli/pull/1121))

- Updated dependencies [[`fbdb1a0`](https://github.com/sveltejs/cli/commit/fbdb1a06b67809d43ce57ef8d53bcca6a287643f), [`20f6cf7`](https://github.com/sveltejs/cli/commit/20f6cf7eff575ed953deeaaabb5a32dca60a716d)]:
  - @sveltejs/sv-utils@0.3.0

## 0.15.4
### Patch Changes


- fix(better-auth): import `User`/`Session` types from `better-auth` instead of `better-auth/minimal` ([#1107](https://github.com/sveltejs/cli/pull/1107))


- chore(eslint): drop `@eslint/compat`. Now using `includeIgnoreFile` of `eslint` directly ([#1094](https://github.com/sveltejs/cli/pull/1094))


- fix: community add-on template imports `expect` from `vitest` ([#1090](https://github.com/sveltejs/cli/pull/1090))


- fix(sv): community add-on template now pins `sv` and `@sveltejs/sv-utils` to a version range instead of `latest` ([#1108](https://github.com/sveltejs/cli/pull/1108))

## 0.15.3
### Patch Changes


- fix(sveltekit-adapter): register `workerd` and `sharp` as pnpm allow-builds when the cloudflare adapter is selected ([#1085](https://github.com/sveltejs/cli/pull/1085))


- fix(sv): resolve package manager before applying add-ons so pnpm-only logic in add-ons (drizzle, tailwindcss, sveltekit-adapter) actually runs. Also soften pnpm `ERR_PNPM_IGNORED_BUILDS` to a warning instead of failing the install. ([#1085](https://github.com/sveltejs/cli/pull/1085))

- Updated dependencies [[`e3595a8`](https://github.com/sveltejs/cli/commit/e3595a89af6746f82bd342b838bd7838c1b27627), [`a991697`](https://github.com/sveltejs/cli/commit/a99169702fbfd31d9c10109f056f8c6451d4db83), [`2c4a157`](https://github.com/sveltejs/cli/commit/2c4a15707709b1e135b7ebcb0ad495893c9c3378), [`2917f88`](https://github.com/sveltejs/cli/commit/2917f885531a256f7b248cf6f74e17e9eb5c5ad5)]:
  - @sveltejs/sv-utils@0.2.2

## 0.15.2
### Patch Changes


- fix(drizzle): don't cancel if `D1` is selected without `@sveltejs/adapter-cloudflare`, but add info to next steps ([#1071](https://github.com/sveltejs/cli/pull/1071))


- fix(sv): skip add-ons when a `dependsOn` dependency cancels ([#1071](https://github.com/sveltejs/cli/pull/1071))


- fix(sv): scope `@deprecated` tag to the legacy `create(cwd, options)` overload only ([#1064](https://github.com/sveltejs/cli/pull/1064))


- fix(playwright): move `playwright install` from `prepare` to `test:e2e` script ([#1072](https://github.com/sveltejs/cli/pull/1072))


- feat(sv): improve `vitest` v3 detection ([#1073](https://github.com/sveltejs/cli/pull/1073))


- fix(sv): align eslint version to `10` accross all addons ([#1069](https://github.com/sveltejs/cli/pull/1069))

- Updated dependencies [[`d753ce6`](https://github.com/sveltejs/cli/commit/d753ce6427a9221afe682a037272825775228901), [`e94734e`](https://github.com/sveltejs/cli/commit/e94734ef6c26d6c6ad2d65089e9f084fed59bf48), [`65d8f01`](https://github.com/sveltejs/cli/commit/65d8f011934a7983f705df4734a67068c825579b)]:
  - @sveltejs/sv-utils@0.2.1

## 0.15.1
### Patch Changes


- fix(adapter-cloudflare): use `--check` flag for wrangler types in check/build scripts ([#1057](https://github.com/sveltejs/cli/pull/1057))


- fix(cli): deprecated file warnings no longer trigger on object spread ([#1060](https://github.com/sveltejs/cli/pull/1060))

## 0.15.0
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

- remove: `devtools-json` add-on as SvelteKit will [silently 404 Chrome DevTools workspaces request](https://github.com/sveltejs/kit/pull/15656). You can still add `vite-plugin-devtools-json` manually if needed. ([#1047](https://github.com/sveltejs/cli/pull/1047))


- feat: replace `sv.pnpmBuildDependency` with `sv.file` + `pnpm.onlyBuiltDependencies` helper and `file.findUp` ([#1037](https://github.com/sveltejs/cli/pull/1037))


### Patch Changes


- feat(sv): bump all templates to use vite 8 ([#1005](https://github.com/sveltejs/cli/pull/1005))


- fix(paraglide): type and lint errors ([#1049](https://github.com/sveltejs/cli/pull/1049))


- feat(sv): bump all templates to use typescript 6 ([#1055](https://github.com/sveltejs/cli/pull/1055))


- chore(cli): bump defaults versions ([#1056](https://github.com/sveltejs/cli/pull/1056))

- Updated dependencies [[`baba23f`](https://github.com/sveltejs/cli/commit/baba23f8ec95948e7f0317ce50c7f594f595546e), [`37a701e`](https://github.com/sveltejs/cli/commit/37a701e18e06ba50468e9265831455ed10a0f66a), [`aead922`](https://github.com/sveltejs/cli/commit/aead92212639504c79644ff0b39ceb54ec36ada3)]:
  - @sveltejs/sv-utils@0.2.0

## 0.14.1
### Patch Changes


- chore: simplify `runes` option ([#1039](https://github.com/sveltejs/cli/pull/1039))


- fix(playwright): auto-install Playwright browsers via `prepare` script ([#1041](https://github.com/sveltejs/cli/pull/1041))

## 0.14.0
### Minor Changes


- feat: community add-ons are now **experimental** ([#1020](https://github.com/sveltejs/cli/pull/1020))


### Patch Changes

- Updated dependencies [[`c0e5831`](https://github.com/sveltejs/cli/commit/c0e583126279afe7aff8cebb03c5b3928d73b521)]:
  - @sveltejs/sv-utils@0.1.0

## 0.13.2
### Patch Changes


- fix(sv): `nextStep` will conform to depedencies ([#1025](https://github.com/sveltejs/cli/pull/1025))


- feat(sv-utils): all semantic colors now accept `string | string[]` ([#1024](https://github.com/sveltejs/cli/pull/1024))


- fix(drizzle): add missing closing parenthesis in D1 getDb function ([#1022](https://github.com/sveltejs/cli/pull/1022))


- fix(eslint): properly handle configs that doesn't use `defineConfig` ([#994](https://github.com/sveltejs/cli/pull/994))

- Updated dependencies [[`dd9c2f8`](https://github.com/sveltejs/cli/commit/dd9c2f834000f4ccd206b55c1440617bbf9156e5)]:
  - @sveltejs/sv-utils@0.0.5

## 0.13.1
### Patch Changes


- feat(paraglide): add a type annotation for the reroute hooks ([#1009](https://github.com/sveltejs/cli/pull/1009))


- api: rename `files` to `file`, `kit` to `isKit` & `directory` ([#999](https://github.com/sveltejs/cli/pull/999))


- refactor: move files utilities to `@sveltejs/sv-utils` ([#1002](https://github.com/sveltejs/cli/pull/1002))


- chore: add text-scale meta in html ([#1011](https://github.com/sveltejs/cli/pull/1011))

- Updated dependencies [[`83601df`](https://github.com/sveltejs/cli/commit/83601dfdfb95d8523f7f9e9e4e00439099d29c4f), [`504bce9`](https://github.com/sveltejs/cli/commit/504bce95e496ec4a3de781cbd3a73e41ad1fefe4)]:
  - @sveltejs/sv-utils@0.0.4

## 0.13.0
### Minor Changes


- feat(drizzle): add cloudflare `D1` database ([#976](https://github.com/sveltejs/cli/pull/976))


### Patch Changes


- fix(sv): stricter logic for rune mode ([#991](https://github.com/sveltejs/cli/pull/991))


- feat(mdsvex): enable .svx .md extensions by default in config ([#998](https://github.com/sveltejs/cli/pull/998))


- chore(sv): bump ESLint to v10 and update related dependencies ([#989](https://github.com/sveltejs/cli/pull/989))

## 0.12.8
### Patch Changes


- feat(cli): refactor help to give better hints for humans & ai ([#966](https://github.com/sveltejs/cli/pull/966))

- Updated dependencies [[`669b322`](https://github.com/sveltejs/cli/commit/669b3228b6275c4d22b66721c9e2c30825325d69)]:
  - @sveltejs/sv-utils@0.0.3

## 0.12.7
### Patch Changes


- fix(sv): don't dictate rune mode for `node_modules` ([#984](https://github.com/sveltejs/cli/pull/984))


- fix(sv): fix Sverdle demo shake animation not replaying on consecutive bad guesses ([#979](https://github.com/sveltejs/cli/pull/979))


- chore(cli): bump `vitest` to `^4.1` ([#985](https://github.com/sveltejs/cli/pull/985))

## 0.12.6
### Patch Changes


- feat(vitest): better real world vitest examples ([#960](https://github.com/sveltejs/cli/pull/960))


- feat(playwright): use dedicated demo page for e2e tests ([#978](https://github.com/sveltejs/cli/pull/978))


- feat(mcp): move opencode config to `.opencode/` folder and generate `svelte.json` plugin config ([#977](https://github.com/sveltejs/cli/pull/977))


- feat(playwright): use `**/*.e2e.{ts,js}` files by default ([#919](https://github.com/sveltejs/cli/pull/919))


- fix(sv): remove spread operator from ESLint config generation ([#971](https://github.com/sveltejs/cli/pull/971))


- fix: default to rune mode ([#952](https://github.com/sveltejs/cli/pull/952))

## 0.12.5
### Patch Changes


- fix(better-auth): resolve `auth:schema` failure on fresh installs ([#968](https://github.com/sveltejs/cli/pull/968))

## 0.12.4
### Patch Changes


- revert(paraglide): remove `disableAsyncLocalStorage` for serverless environments ([#958](https://github.com/sveltejs/cli/pull/958))

## 0.12.3
### Patch Changes


- fix(paraglide): add text-direction support ([#948](https://github.com/sveltejs/cli/pull/948))


- feat: add vscode extension recommendations ([#953](https://github.com/sveltejs/cli/pull/953))


- feat(paraglide): disable `AsyncLocalStorage` in serverless environments ([#957](https://github.com/sveltejs/cli/pull/957))


- fix: install `@better-auth/cli` as a dev dependency ([#950](https://github.com/sveltejs/cli/pull/950))

- Updated dependencies [[`142c719`](https://github.com/sveltejs/cli/commit/142c719dd072196d99753f5fa060a26300cff276), [`cf12320`](https://github.com/sveltejs/cli/commit/cf1232017d8f5f89fa1c6fe9f05707b6b932c85b)]:
  - @sveltejs/sv-utils@0.0.2

## 0.12.2
### Patch Changes


- chore(cli): bump svelte to `5.51` to fix formating issues ([#915](https://github.com/sveltejs/cli/pull/915))


- fix(cloudflare): remove commented out `Platform` placeholder when adding Cloudflare types ([#925](https://github.com/sveltejs/cli/pull/925))


- fix(better-auth): Update imports to use `better-auth/minimal` ([#920](https://github.com/sveltejs/cli/pull/920))


- fix(cli): improve `addHooksHandle` robustness ([#929](https://github.com/sveltejs/cli/pull/929))

## 0.12.1
### Patch Changes


- fix(drizzle): default .env with turso is now using `file:local.db` ([#908](https://github.com/sveltejs/cli/pull/908))


- fix(cli): work also with `svelte.config.ts` ([#912](https://github.com/sveltejs/cli/pull/912))

## 0.12.0
### Minor Changes


- remove: `lucia` from official addons in favor of `better-auth` ([#898](https://github.com/sveltejs/cli/pull/898))


### Patch Changes


- feat(add): `better-auth` is now an official addon ([#898](https://github.com/sveltejs/cli/pull/898))


- fix(cli): unified package manager detection ([#900](https://github.com/sveltejs/cli/pull/900))


- fix(cli): raw copy of binary files ([#905](https://github.com/sveltejs/cli/pull/905))


- chore(cli): bump defaults versions ([#907](https://github.com/sveltejs/cli/pull/907))

## 0.11.4
### Patch Changes


- chore(eslint): bump `@eslint/compat` to `^2.0.1` ([#895](https://github.com/sveltejs/cli/pull/895))


- fix(prettier): in `lint` step, prettier will always be first ([#889](https://github.com/sveltejs/cli/pull/889))


- chore(cli): remove `picocolors` for `styleText` of `node:util` ([#882](https://github.com/sveltejs/cli/pull/882))


- chore(cli): bump defaults versions ([#896](https://github.com/sveltejs/cli/pull/896))


- chore: bump `esrap` for better formatted output ([#879](https://github.com/sveltejs/cli/pull/879))


- chore: bump `globals` as major version increment does not impact us ([#894](https://github.com/sveltejs/cli/pull/894))


- fix(cli): better management of logs during install ([#888](https://github.com/sveltejs/cli/pull/888))

## 0.11.3
### Patch Changes


- fix(cloudflare): don't generate types on install, use the dedicated script ([#877](https://github.com/sveltejs/cli/pull/877))


- feat(eslint): with `dbaeumer.vscode-eslint@3.0.20` ESLint extension, we don't need to set `eslint.validate` anymore ([#871](https://github.com/sveltejs/cli/pull/871))


- chore(cli): remove `vitePreprocess` in all default templates ([#876](https://github.com/sveltejs/cli/pull/876))


- feat(cli): Add promptless command to `README.md` on `sv create` ([#864](https://github.com/sveltejs/cli/pull/864))

## 0.11.2
### Patch Changes


- fix(cloudflare): use a relative path for worker-configuration type in the tsconfig.json file ([#866](https://github.com/sveltejs/cli/pull/866))


- fix(cloudflare): local preview is now using port `4173` so that it works with the Playwright test command ([#866](https://github.com/sveltejs/cli/pull/866))

## 0.11.1
### Patch Changes


- fix(adapter-cloudflare): sanitize wrangler project name to comply with Cloudflare naming requirements ([#861](https://github.com/sveltejs/cli/pull/861))

## 0.11.0
### Minor Changes


- feat(cloudflare): able to fully setup cloudflare adapter for workers/pages ([#851](https://github.com/sveltejs/cli/pull/851))

## 0.10.8
### Patch Changes


- fix(paraglide): git ignore cache of inlang project ([#844](https://github.com/sveltejs/cli/pull/844))


- fix(paraglide): multi language when prerendering is now working by default ([#844](https://github.com/sveltejs/cli/pull/844))


- fix(prettier): `prettier-plugin-tailwindcss` plugin is now last in the list ([#845](https://github.com/sveltejs/cli/pull/845))

## 0.10.7
### Patch Changes


- fix(add): storybook is back to using `@latest` version ([#833](https://github.com/sveltejs/cli/pull/833))

## 0.10.6
### Patch Changes


- fix(cli): files will be formatted after create ([#827](https://github.com/sveltejs/cli/pull/827))

## 0.10.5
### Patch Changes


- fix(cli): reload workspace before executing each addon ([#823](https://github.com/sveltejs/cli/pull/823))


- chore(create): remove `esModuleInterop` from library template ([#822](https://github.com/sveltejs/cli/pull/822))


- fix(create): correctly detect executing package manager ([#823](https://github.com/sveltejs/cli/pull/823))

## 0.10.4
### Patch Changes


- fix(cli): `dependencyVersion` is now properly populated during `sv create` ([#819](https://github.com/sveltejs/cli/pull/819))

## 0.10.3
### Patch Changes


- fix(cli): fix `svelte.config.js` detection during create ([#817](https://github.com/sveltejs/cli/pull/817))


- fix(cli): `kit` projects were detected incorrectly ([#810](https://github.com/sveltejs/cli/pull/810))

## 0.10.2
### Patch Changes


- fix(cli): printed args now also display path used during directory prompt ([#805](https://github.com/sveltejs/cli/pull/805))


- fix(mcp): use consistent wording for setup question ([#806](https://github.com/sveltejs/cli/pull/806))

## 0.10.1
### Patch Changes


- fix(cli): avoid printing duplicated `--no-install` flag ([#803](https://github.com/sveltejs/cli/pull/803))

## 0.10.0
### Minor Changes


- feat(cli): `npx sv create` now supports a new argument `--add` to add add-ons to the project in the same command. ([#695](https://github.com/sveltejs/cli/pull/695))


### Patch Changes


- feat(cli): show args used so that you can run the cli without any prompt next time ([#695](https://github.com/sveltejs/cli/pull/695))

## 0.9.15
### Patch Changes


- fix(tailwind): update vscode setting `files.associations` to `tailwindcss` ([#796](https://github.com/sveltejs/cli/pull/796))


- feat(cli): add `--no-dir-check` option to `sv create`. With this flag, even if the folder is not empty, no prompt will be shown ([#785](https://github.com/sveltejs/cli/pull/785))


- feat(mcp): include an `AGENTS.md` or similar when using the `mcp` addon ([#777](https://github.com/sveltejs/cli/pull/777))


- feat(vitest): when `add vitest` is used within a project that uses vitest@3, the addon will display some next steps to finalize the migration to vitest@4 ([#797](https://github.com/sveltejs/cli/pull/797))


- fix(demo): rewrite relative import extensions to JavaScript equivalents _(`tsconfig.json` update)_ ([#801](https://github.com/sveltejs/cli/pull/801))

## 0.9.14
### Patch Changes


- feat(tailwind): add vscode setting for tailwind ([#780](https://github.com/sveltejs/cli/pull/780))


- feat(cli): wrap links with `resolve()` function to follow [best practices](https://svelte.dev/docs/kit/$app-paths#resolve) ([#754](https://github.com/sveltejs/cli/pull/754))


- feat(create): co-locate css file from usage (`layout.css` & `+layout.svelte`) ([#780](https://github.com/sveltejs/cli/pull/780))


- fix(mcp): Add schema definition for Gemini MCP configuration. ([#774](https://github.com/sveltejs/cli/pull/774))

## 0.9.13
### Patch Changes


- chore(create): add div with `display: contents` to library template ([#773](https://github.com/sveltejs/cli/pull/773))


- fix(mcp): generate valid `mcp` local configuration for `opencode` ([#769](https://github.com/sveltejs/cli/pull/769))


- feat(demo): include file extensions for local imports ([#757](https://github.com/sveltejs/cli/pull/757))

## 0.9.12
### Patch Changes


- feat(vitest): update to vitest `4.0` ([#760](https://github.com/sveltejs/cli/pull/760))
  
  - removing `@vitest/browser` in favor of `@vitest/browser-playwright`
  - run browser tests in headless mode

- fix(cli): Check existing conditions for specified options ([#771](https://github.com/sveltejs/cli/pull/771))

## 0.9.11
### Patch Changes


- fix(prettier): add tailwindcss plugin to prettier config if tailwindcss is installed ([#756](https://github.com/sveltejs/cli/pull/756))


- fix(cli): generating closing </script> tags now works correctly ([#763](https://github.com/sveltejs/cli/pull/763))

## 0.9.10
### Patch Changes


- chore(cli): bump defaults versions ([#744](https://github.com/sveltejs/cli/pull/744))


- feat(drizzle): update docker pgdata volume for postgres 18 ([#749](https://github.com/sveltejs/cli/pull/749))


- feat(cli): workspace now gives `files` object with `viteConfig` and `svelteConfig` paths to be used in add-ons ([#755](https://github.com/sveltejs/cli/pull/755))


- fix(cli): `+layout.svelte` doesn't use optional chaining now ([#753](https://github.com/sveltejs/cli/pull/753))

## 0.9.9
### Patch Changes


- fix(drizzle): `--cwd` option in `add` command is now taken into account ([#738](https://github.com/sveltejs/cli/pull/738))


- feat(drizzle): Docker Compose file is now stored in `compose.yaml` instead of `docker-compose.yml` ([#738](https://github.com/sveltejs/cli/pull/738))


- fix(add): include monorepo root in dependency detection ([#740](https://github.com/sveltejs/cli/pull/740))


- feat(cli): add new add-on `mcp` to configure your project ([#735](https://github.com/sveltejs/cli/pull/735))


- feat(cli): `--from-playground` will now bring a PlaygroundLayout to get a more consistent experience with the online playground ([#731](https://github.com/sveltejs/cli/pull/731))

## 0.9.8
### Patch Changes


- fix(tailwindcss): add `@tailwindcss/oxide` to approve-builds in `pnpm` ([#717](https://github.com/sveltejs/cli/pull/717))


- feat(drizzle): user ID is now a string to ease migration to auth ([#733](https://github.com/sveltejs/cli/pull/733))


- feat(cli): pnpm config will now be stored in `pnpm-workspace.yaml` (e.g. `onlyBuiltDependencies`) ([#717](https://github.com/sveltejs/cli/pull/717))

## 0.9.7
### Patch Changes


- fix(cli): export types ([#719](https://github.com/sveltejs/cli/pull/719))


- chore(cli): improve `typescript` detection ([#710](https://github.com/sveltejs/cli/pull/710))


- chore(cli): bump defaults versions ([#722](https://github.com/sveltejs/cli/pull/722))


- fix(cli): `--from-playground` will create projects with `experimental.async` enabled _(if svelte version allows it)_ ([#729](https://github.com/sveltejs/cli/pull/729))


- fix(cli): `--from-playground` option now works correctly from node 20 ([#720](https://github.com/sveltejs/cli/pull/720))

## 0.9.6
### Patch Changes


- fix(vitest): now import `defineConfig` from `vitest/config` ([#703](https://github.com/sveltejs/cli/pull/703))

## 0.9.5
### Patch Changes


- feat(cli): create projects from the svelte playground with `npx sv create --from-playground <url>` ([#662](https://github.com/sveltejs/cli/pull/662))


- chore(cli): speedup internal tests ([#698](https://github.com/sveltejs/cli/pull/698))


- chore(core): streamline object helpers ([#685](https://github.com/sveltejs/cli/pull/685))


- fix(eslint): update eslint to `^9.22.0` and use `defineConfig` from `eslint/config` _(to fix a deprecation warning)_ ([#712](https://github.com/sveltejs/cli/pull/712))


- fix(eslint): add `@types/node` in devDependencies ([#711](https://github.com/sveltejs/cli/pull/711))

## 0.9.4
### Patch Changes


- chore(addons): change some dependencies to devDependencies ([#682](https://github.com/sveltejs/cli/pull/682))


- fix(add): allow passing add-on as argument that depends on another add-on ([#691](https://github.com/sveltejs/cli/pull/691))


- fix: improve add-on option types ([#692](https://github.com/sveltejs/cli/pull/692))

## 0.9.3
### Patch Changes


- chore(core): change `defineAddonOptions({ /*config */ })` to `defineAddonOptions().add('key', { /*config */ }).build()` in order to provide better type safety. ([#686](https://github.com/sveltejs/cli/pull/686))


- fix(migrate): allow `migrate` to run without specifying a migration arg ([#676](https://github.com/sveltejs/cli/pull/676))


- fix(add): improve robustness of add-on args parsing ([#681](https://github.com/sveltejs/cli/pull/681))

## 0.9.2
### Patch Changes


- fix(cli): `vite.config.*` file detection works for both .js and .ts variants ([#673](https://github.com/sveltejs/cli/pull/673))

## 0.9.1
### Patch Changes


- chore(create): recommend the `kit.typescript.config` setting instead of copying from the generated config ([#668](https://github.com/sveltejs/cli/pull/668))


- chore(devtools-json): update `vite-plugin-devtools-json` ([#667](https://github.com/sveltejs/cli/pull/667))

## 0.9.0
### Minor Changes


- feat(cli): rework preconditions: ([#650](https://github.com/sveltejs/cli/pull/650))
  
  - remove `--no-preconditions` option from `sv add`
  - add `--no-git-check` option to `sv add`. With this flag, even if some files are dirty, no prompt will be shown

### Patch Changes


- fix(create): update library docs to reflect proper `pack` command ([#655](https://github.com/sveltejs/cli/pull/655))

## 0.8.21
### Patch Changes


- feat: `vitest` require assertions ([#647](https://github.com/sveltejs/cli/pull/647))


- fix: handle `satisfies` keyword for `vite.addPlugin` ([#653](https://github.com/sveltejs/cli/pull/653))


- chore: remove `git init` next step when creating a new project ([#645](https://github.com/sveltejs/cli/pull/645))


- feat: improve minimal template ([#643](https://github.com/sveltejs/cli/pull/643))
  
  - move `favicon.svg` to `src/lib/assets` folder (to show inline/immutable assets)
  - add `static/robots.txt` (to keep static folder)
  - add `routes/+layout.svelte` (to show layout)

- feat(drizzle): add `db:generate` script to `package.json` ([#648](https://github.com/sveltejs/cli/pull/648))

## 0.8.20
### Patch Changes


- fix: align project steps ([#644](https://github.com/sveltejs/cli/pull/644))


- chore: allow passing an array of import names to imports.addNamed ([#639](https://github.com/sveltejs/cli/pull/639))


- feat: add `vite.addPlugin` to simplify adding a plugin on various vite config styles ([#633](https://github.com/sveltejs/cli/pull/633))

## 0.8.19
### Patch Changes


- feat: combine next steps prompt for `create` ([#637](https://github.com/sveltejs/cli/pull/637))


- chore: use `create-storybook` instead of `storybook init` ([#638](https://github.com/sveltejs/cli/pull/638))


- feat: print warning if using Node.js version below 18.3 ([#625](https://github.com/sveltejs/cli/pull/625))


- fix(tailwindcss): ensure `tailwindStylesheet` is added to `.prettierrc`, when applicable ([#636](https://github.com/sveltejs/cli/pull/636))

## 0.8.18
### Patch Changes


- feat: update templates to vite 7 and vite-plugin-svelte 6 ([#629](https://github.com/sveltejs/cli/pull/629))

## 0.8.17
### Patch Changes


- fix(add): add `/drizzle/` folder to `.prettierignore` if `prettier` is installed when adding `drizzle` addon ([#623](https://github.com/sveltejs/cli/pull/623))


- fix: update `static/` to `/static/` in `.prettierignore` ([#624](https://github.com/sveltejs/cli/pull/624))

## 0.8.16
### Patch Changes


- chore: use plain-text svg favicon ([#617](https://github.com/sveltejs/cli/pull/617))


- fix(add): add `static` folder to `.prettierignore` ([#618](https://github.com/sveltejs/cli/pull/618))

## 0.8.15
### Patch Changes


- fix: resolve to `task` instead of `run` in addon instructions for `deno` ([#599](https://github.com/sveltejs/cli/pull/599))

## 0.8.14
### Patch Changes


- fix: preserve comments when parsing JS AST ([#609](https://github.com/sveltejs/cli/pull/609))

## 0.8.13
### Patch Changes


- chore: don't select `devtools-json` by default ([#598](https://github.com/sveltejs/cli/pull/598))

## 0.8.12
### Patch Changes


- feat(vitest): support vite browser mode ([#588](https://github.com/sveltejs/cli/pull/588))

## 0.8.11
### Patch Changes


- fix(eslint): generated import order are now sorted alphabetically ([#592](https://github.com/sveltejs/cli/pull/592))


- feat: add `devtools-json` addon (using `vite-plugin-devtools-json`) ([#581](https://github.com/sveltejs/cli/pull/581))

## 0.8.10
### Patch Changes


- chore: update lucia template ([#586](https://github.com/sveltejs/cli/pull/586))

## 0.8.9
### Patch Changes


- fix(vitest): unpin vitest to ^3.2.3 after it fixed a regression ([#587](https://github.com/sveltejs/cli/pull/587))

## 0.8.8
### Patch Changes


- fix(vitest): `mount(...)` not available ([#584](https://github.com/sveltejs/cli/pull/584))

## 0.8.7
### Patch Changes


- fix: removed unused import in `drizzle` schema to fix lint ([#571](https://github.com/sveltejs/cli/pull/571))


- fix: add null check for `kit` in the `drizzle` add-on's setup ([#574](https://github.com/sveltejs/cli/pull/574))

## 0.8.6
### Patch Changes


- fix: account for Node `current` releases with even majors when resolving `@types/node` version ([#565](https://github.com/sveltejs/cli/pull/565))

## 0.8.5
### Patch Changes


- fix: directory selection placeholder value was taken as folder path ([#564](https://github.com/sveltejs/cli/pull/564))

## 0.8.4
### Patch Changes


- fix: lucia require user redirect moved to auth guard function ([#558](https://github.com/sveltejs/cli/pull/558))


- feat: expose `runsAfter` to add-ons ([#554](https://github.com/sveltejs/cli/pull/554))

## 0.8.3
### Patch Changes


- fix: always add `storybook` after all other add-ons ([#547](https://github.com/sveltejs/cli/pull/547))


- security: upgrade vite to avoid CVE-2025-32395 ([#548](https://github.com/sveltejs/cli/pull/548))

## 0.8.2
### Patch Changes


- fix: rename Cloudflare adapter option from `cloudflare-pages` to `cloudflare` ([#545](https://github.com/sveltejs/cli/pull/545))


- chore: update `adapter-auto` ([#542](https://github.com/sveltejs/cli/pull/542))


- fix: add `@types/node` as a dev dependency to the `drizzle` and `storybook` add-ons ([#541](https://github.com/sveltejs/cli/pull/541))


- fix: use connection pool when using mysql2 with `drizzle` ([#537](https://github.com/sveltejs/cli/pull/537))

## 0.8.1
### Patch Changes


- feat: adds `--install <package-manager>` flag to `create` and `add` ([#531](https://github.com/sveltejs/cli/pull/531))


- fix: warn on an unparsable `.prettierrc` config file ([#527](https://github.com/sveltejs/cli/pull/527))


- chore: remove redundant `ignores` property in `eslint` config ([#533](https://github.com/sveltejs/cli/pull/533))

## 0.8.0
### Minor Changes


- feat: remove `adapter-cloudflare-workers` and upgrade other adapters ([#520](https://github.com/sveltejs/cli/pull/520))


### Patch Changes


- security: Upgrade Vite to avoid CVE-2025-31125 ([#517](https://github.com/sveltejs/cli/pull/517))


- security: upgrade vite to avoid CVE-2025-31486 ([#522](https://github.com/sveltejs/cli/pull/522))

## 0.7.2
### Patch Changes


- chore: added GitHub official logo to demo template ([#508](https://github.com/sveltejs/cli/pull/508))

## 0.7.1
### Patch Changes


- fix: package manager detection in non interactive environments ([#503](https://github.com/sveltejs/cli/pull/503))

## 0.7.0
### Minor Changes


- feat: enhanced code generation for more intuitive formatting ([#380](https://github.com/sveltejs/cli/pull/380))


- chore: switch to `estree` compatible ast tooling ([#380](https://github.com/sveltejs/cli/pull/380))


### Patch Changes


- chore: use writable derived in sverdle `demo` project ([#500](https://github.com/sveltejs/cli/pull/500))


- chore: disable `no-undef` ESLint rule in TypeScript project ([#483](https://github.com/sveltejs/cli/pull/483))


- chore: replace `create-svelte` in library template readme ([#499](https://github.com/sveltejs/cli/pull/499))

## 0.6.27
### Patch Changes


- chore: updates the paraglide-js addon to setup v2 of paraglide-js ([#461](https://github.com/sveltejs/cli/pull/461))


- fix: add bun lockfiles to `.prettierignore` ([#492](https://github.com/sveltejs/cli/pull/492))


- fix: add volumes to docker compose files generated by `drizzle` ([#475](https://github.com/sveltejs/cli/pull/475))

## 0.6.26
### Patch Changes


- fix: insert the `tailwindcss` vite plugin at the start of the plugin array ([#478](https://github.com/sveltejs/cli/pull/478))


- chore: add keywords to library template ([#473](https://github.com/sveltejs/cli/pull/473))

## 0.6.25
### Patch Changes


- chore: detect package manager asynchronously ([#465](https://github.com/sveltejs/cli/pull/465))


- chore: add keys to `{#each}` blocks ([#466](https://github.com/sveltejs/cli/pull/466))


- fix: pass `schema` to `drizzle` client for better type generation ([#459](https://github.com/sveltejs/cli/pull/459))


- fix: addons executed in the wrong order in certain circumstances ([#462](https://github.com/sveltejs/cli/pull/462))

## 0.6.24
### Patch Changes


- fix: use 'prettier' instead of ['flat/prettier'] ([#467](https://github.com/sveltejs/cli/pull/467))


- fix: properly add tailwind plugins on subsequent add-on executions ([#456](https://github.com/sveltejs/cli/pull/456))

## 0.6.23
### Patch Changes


- fix: use `eslint-plugin-svelte` v3 ([#455](https://github.com/sveltejs/cli/pull/455))

## 0.6.22
### Patch Changes


- fix: make `drizzle` next steps more precise ([#447](https://github.com/sveltejs/cli/pull/447))


- chore: update addon dependencies ([#450](https://github.com/sveltejs/cli/pull/450))


- fix: allow selecting adapter auto ([#446](https://github.com/sveltejs/cli/pull/446))


- feat: update `eslint-plugin-svelte` v3 ([#453](https://github.com/sveltejs/cli/pull/453))


- fix: re-add `tailwindcss` plugins ([#448](https://github.com/sveltejs/cli/pull/448))

## 0.6.21
### Patch Changes


- feat: `vitest` use client and server side testing for `kit` ([#311](https://github.com/sveltejs/cli/pull/311))

## 0.6.20
### Patch Changes


- Remove comment about adapter-auto once a specific sveltekit adapter is chosen ([#436](https://github.com/sveltejs/cli/pull/436))


- fix: `onlyBuiltDependencies` not added on new projects ([#439](https://github.com/sveltejs/cli/pull/439))


- fix: generate correct table defintion for `turso` in `lucia` demo ([#433](https://github.com/sveltejs/cli/pull/433))

## 0.6.19
### Patch Changes


- feat: update to `tailwindcss` v4.0.0 ([#422](https://github.com/sveltejs/cli/pull/422))


- feat: support `pnpm` version `10` ([#432](https://github.com/sveltejs/cli/pull/432))

## 0.6.18
### Patch Changes


- fix: `checkjs` library template ([#428](https://github.com/sveltejs/cli/pull/428))

## 0.6.17
### Patch Changes


- fix: properly pass through arguments to `sv check` ([#420](https://github.com/sveltejs/cli/pull/420))


- chore: use `rolldown` instead of `rollup` ([#371](https://github.com/sveltejs/cli/pull/371))

## 0.6.16
### Patch Changes


- fix: ensure Sverdle keyboard events modify game state without a trip to the server if client-side JavaScript is enabled ([#416](https://github.com/sveltejs/cli/pull/416))

## 0.6.15
### Patch Changes


- chore: add prepare script to run `svelte-kit sync` ([#409](https://github.com/sveltejs/cli/pull/409))

## 0.6.14
### Patch Changes


- chore: update `vite@6` and related packages ([#410](https://github.com/sveltejs/cli/pull/410))


- fix: forward exit code of external package commands ([#412](https://github.com/sveltejs/cli/pull/412))

## 0.6.13
### Patch Changes


- chore: update `adapter-auto` and `adapter-cloudflare` ([#401](https://github.com/sveltejs/cli/pull/401))

## 0.6.12
### Patch Changes


- fix: git detection inside preconditions failed ([#394](https://github.com/sveltejs/cli/pull/394))


- chore: update addon dependencies ([#357](https://github.com/sveltejs/cli/pull/357))


- chore: utilize prepack lifecycle script ([#396](https://github.com/sveltejs/cli/pull/396))


- chore: improve cli help menu ([#294](https://github.com/sveltejs/cli/pull/294))


- fix: use modern `Spring` and `MediaQuery` implementation ([#361](https://github.com/sveltejs/cli/pull/361))


- fix: tailwind plugins as dev dependencies ([#400](https://github.com/sveltejs/cli/pull/400))

## 0.6.11
### Patch Changes


- fix: properly add `eslint` dependency ([#375](https://github.com/sveltejs/cli/pull/375))


- feat: migrate to `$app/state` ([#358](https://github.com/sveltejs/cli/pull/358))

## 0.6.10
### Patch Changes


- fix: correctly resolve package manager commands in `create`'s next-steps ([#360](https://github.com/sveltejs/cli/pull/360))


- fix: don't generate sourcemaps for release ([#373](https://github.com/sveltejs/cli/pull/373))


- chore: update-dependencies ([#356](https://github.com/sveltejs/cli/pull/356))


- fix: make `lucia` validation error messages more descriptive ([#363](https://github.com/sveltejs/cli/pull/363))

## 0.6.9
### Patch Changes


- fix: use `vite@5` again due to compatability issues with `vitest@2` (#341) ([#353](https://github.com/sveltejs/cli/pull/353))

## 0.6.8
### Patch Changes


- feat: add `sveltekit-adapter` add-on ([#346](https://github.com/sveltejs/cli/pull/346))

## 0.6.7
### Patch Changes


- fix: updated jsdoc type for `paraglide` demo ([#337](https://github.com/sveltejs/cli/pull/337))


- feat: set app templates to `private` by default ([#343](https://github.com/sveltejs/cli/pull/343))


- chore: upgrade `package-manager-detector` to add Deno support ([#313](https://github.com/sveltejs/cli/pull/313))

## 0.6.6
### Patch Changes


- feat: respect `.gitignore` in `eslint` add-on ([#335](https://github.com/sveltejs/cli/pull/335))


- feat: update `create` templates to Vite 6 ([#340](https://github.com/sveltejs/cli/pull/340))


- fix: add paraglide output directory to `.gitignore` ([#338](https://github.com/sveltejs/cli/pull/338))


- chore: replace svelte-5-preview link ([#327](https://github.com/sveltejs/cli/pull/327))

## 0.6.5
### Patch Changes


- chore: remove `@types/eslint` package from `eslint` add-on ([#323](https://github.com/sveltejs/cli/pull/323))


- chore: remove `aspect-ratio` plugin from `tailwindcss` add-on ([#322](https://github.com/sveltejs/cli/pull/322))


- feat: add short descriptions for each add-on ([#299](https://github.com/sveltejs/cli/pull/299))

## 0.6.4
### Patch Changes


- fix: limit window height of dependency install's output ([#307](https://github.com/sveltejs/cli/pull/307))

## 0.6.3
### Patch Changes


- feat: display package manager output during dependency installs ([#305](https://github.com/sveltejs/cli/pull/305))


- chore: rename `adder` to `add-on` ([#303](https://github.com/sveltejs/cli/pull/303))

## 0.6.2
### Patch Changes


- fix: ignore path prompt if user provided path in `create` ([#292](https://github.com/sveltejs/cli/pull/292))


- feat: add `jsconfig.json` to the 'no type checking' template ([#290](https://github.com/sveltejs/cli/pull/290))


- fix: disable add-on preconditions during `create` ([#288](https://github.com/sveltejs/cli/pull/288))

## 0.6.1
### Patch Changes


- fix: use base32 IDs in lucia add-on ([#262](https://github.com/sveltejs/cli/pull/262))

## 0.6.0
### Minor Changes


- chore: remove routify ([#252](https://github.com/sveltejs/cli/pull/252))


- feat: rename `--check-types <typescript|checkjs|none>` to `--types <ts|js>` with a `--no-types` flag ([#249](https://github.com/sveltejs/cli/pull/249))


### Patch Changes


- fix: update lucia add-on ([#254](https://github.com/sveltejs/cli/pull/254))

## 0.5.11
### Patch Changes


- fix: revert logging dependency install errors ([#244](https://github.com/sveltejs/cli/pull/244))

## 0.5.10
### Patch Changes


- chore: replace mention of `create-svelte` in newly created `README.md` ([#235](https://github.com/sveltejs/cli/pull/235))


- fix: log error when dependency installs fail ([#235](https://github.com/sveltejs/cli/pull/235))


- fix: use `satisfies` instead of `as` in `tailwindcss` config ([#235](https://github.com/sveltejs/cli/pull/235))

## 0.5.9
### Patch Changes


- fix: `tailwindcss` import insertions and execution order ([#221](https://github.com/sveltejs/cli/pull/221))


- fix: adjusted next steps instructions for `create` ([#222](https://github.com/sveltejs/cli/pull/222))

## 0.5.8
### Patch Changes


- fix: quotes in `cd` output if necessary ([#207](https://github.com/sveltejs/cli/pull/207))


- chore: update documentation url hash ([#208](https://github.com/sveltejs/cli/pull/208))


- chore: clarify cli instructions ([#212](https://github.com/sveltejs/cli/pull/212))

## 0.5.7
### Patch Changes


- fix: improve package manager detection ([#178](https://github.com/sveltejs/cli/pull/178))

## 0.5.6
### Patch Changes


- chore: use `svelte@5` full release ([#174](https://github.com/sveltejs/cli/pull/174))

## 0.5.5
### Patch Changes


- feat: create `/demo` page ([#171](https://github.com/sveltejs/cli/pull/171))


- chore: remove auto-installing dependencies ([#164](https://github.com/sveltejs/cli/pull/164))


- feat: add `--version` flag ([#160](https://github.com/sveltejs/cli/pull/160))


- chore: update `silver-fleece` ([#169](https://github.com/sveltejs/cli/pull/169))


- fix: adjust ordering of "next steps" in `create` ([#166](https://github.com/sveltejs/cli/pull/166))


- chore: ensure stack trace is logged ([#172](https://github.com/sveltejs/cli/pull/172))

## 0.5.4
### Patch Changes


- chore: move paraglide demo into seperate page ([#149](https://github.com/sveltejs/cli/pull/149))


- chore: improve unsupported environment message ([#152](https://github.com/sveltejs/cli/pull/152))


- feat: tailwindcss plugins ([#127](https://github.com/sveltejs/cli/pull/127))

## 0.5.3
### Patch Changes


- fix: ensure `lang="ts"` is added in `paraglide` demo ([#145](https://github.com/sveltejs/cli/pull/145))


- fix: rename `auth` handler to `handleAuth` for `lucia` ([#145](https://github.com/sveltejs/cli/pull/145))


- chore: log the external command being executed ([#145](https://github.com/sveltejs/cli/pull/145))


- fix: always add new handlers for hooks ([#145](https://github.com/sveltejs/cli/pull/145))


- fix: better prompt for paraglide langs ([#130](https://github.com/sveltejs/cli/pull/130))


- chore(lucia): update demo to use svelte 5 syntax ([#141](https://github.com/sveltejs/cli/pull/141))

## 0.5.2
### Patch Changes


- fix: improve formatting on new script files ([#96](https://github.com/sveltejs/cli/pull/96))


- fix: dont check preconditions if no add-on selected ([#125](https://github.com/sveltejs/cli/pull/125))


- feat: improved homescreen for adding or creating projects ([#112](https://github.com/sveltejs/cli/pull/112))


- fix: ignore hidden directories in empty directory detection ([#126](https://github.com/sveltejs/cli/pull/126))


- fix: prompt to install dependencies in `sv create` ([#117](https://github.com/sveltejs/cli/pull/117))

## 0.5.1
### Patch Changes


- feat: paraglide add-on ([#67](https://github.com/sveltejs/cli/pull/67))
