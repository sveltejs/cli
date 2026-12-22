---
title: sv migrate
---

`sv migrate` migrates Svelte and SvelteKit codebases. Newer migrations use the task-based migration system in `sv`. Legacy migrations are delegated to [`svelte-migrate@1`](https://www.npmjs.com/package/svelte-migrate) and are kept available for older projects, but no longer receive updates.

Before migrating, make sure the project is committed and read the migration's linked changelog or migration guide. Migration code cannot account for every application, so review the resulting diff and run your project's checks after every step.

## Usage

```sh
npx sv migrate
```

When no migration is specified, `sv migrate` prompts you to pick one.

You can also specify a migration directly via the CLI:

```sh
npx sv migrate [migration]
```

For task-based migrations, `sv migrate` shows the migration tasks before applying them. Prerequisite tasks always run, and the remaining tasks can be selected interactively or with `--tasks`.

To make migration changes easier to review, run one selectable task at a time and commit the result before starting the next one. The task system is intended to create focused commits, not independent migration paths. Do not expect a project to work after running only a few tasks. Most projects need all applicable tasks before the migration is complete.

After a successful task-based migration, `sv` will prompt to install updated dependencies and runs the repo's (or monorepo's) `format` or `fmt` script when one exists. Some transformations leave `@migration-task` comments where manual work is required; search the project for that exact marker before considering the migration complete.

## Task-based migrations

### `sveltekit-3`

Upgrades a SvelteKit 2 app to SvelteKit 3. Read the [SvelteKit 3 changelog](https://github.com/sveltejs/kit/blob/main/packages/kit/CHANGELOG.md#300) before running it.

The migration is divided into these tasks:

- `package-json` (prerequisite) updates package versions for SvelteKit 3.
- `tsconfig` (prerequisite) extends the generated `$app/tsconfig` instead of `.svelte-kit/tsconfig.json`.
- `svelte-config` (prerequisite) moves supported configuration from `svelte.config.*` into `vite.config.*` and updates imports of the old config where possible.
- `environment` replaces legacy environment modules with `$app/env` and creates `src/env.js` or `src/env.ts` declarations when needed.
- `paths` migrates deprecated `$app/paths` APIs and path types.
- `external-redirects` opts external redirects into the new redirect behavior.
- `shallow-routing` replaces shallow-routing APIs with `goto` calls.
- `params` consolidates route parameter matchers into `src/params.js` or `src/params.ts`.
- `app-state` migrates `$app/stores` usage to `$app/state`.

The migration only changes patterns it can identify safely. Review `@migration-task` comments and the SvelteKit 3 changelog for changes that require manual work.

### `app-state`

Migrates `$app/stores` usage to `$app/state` in `.svelte` files. See the [migration guide](/docs/kit/migrating-to-sveltekit-2#SvelteKit-2.12:-$app-stores-deprecated) for more details.

### `class`

Replaces [`class:` directives](../svelte/class) with a single `class` attribute in `.svelte` files, in both legacy and runes mode. For example, `<div class="card" class:active class:disabled={!enabled}>` becomes `<div class={['card', { active, disabled: !enabled }]}>`.

The migration leaves an `@migration-task` comment when a spread could supply the `class` attribute, a directive could remove an existing class, or merging classes could cause a call or `await` expression to run again on unrelated updates. It also flags class names containing backslashes that CSS tools like Tailwind scan in the source. On `<svelte:element>` and inputs with `defaultValue` or `defaultChecked`, it flags quoted class expressions that can render differently on the server and client.

The migration treats a shorthand like `{Class}` as `class`, but flags it for manual review if the element also has another `class` attribute or a spread. Review these shorthands on SVG and MathML elements even when they appear alone: attribute names there are case-sensitive.

Review dynamic class values for overlaps: unlike `class:active`, `{ active: false }` in a class array won't remove `active` from another entry. If you rely on a boolean or `0` becoming a class name, convert it to a string explicitly. Class arrays ignore these values.

To support class objects and arrays on custom elements as well as ordinary elements, the migration updates `svelte` in your `package.json` if it allows a version below 5.16.3. If the version can't be determined (for example, when using a package manager catalog), the migration warns you to check it manually. `sv migrate class`, `sv migrate const` and `sv migrate use` check `peerDependencies.svelte` without changing it, even if it's your library's only Svelte dependency. Review the range if you see a warning.

In a monorepo, `sv migrate class`, `sv migrate const` and `sv migrate use` skip nested packages with their own `package.json`. Run the migration in each Svelte package using `--cwd <path>` so it checks the right Svelte version. If the package inherits Svelte from the workspace, the migration warns you when the version needs review instead of adding a local dependency.

### `const`

Migrates legacy [`{@const ...}`](../svelte/@const) tags to [declaration tags](../svelte/declaration-tags) in `.svelte` files, turning `{@const x = y}` into `{const x = $derived(y)}`.

Declaration tags are only available in runes mode, so the migration leaves components in legacy mode untouched. A component is migrated if it uses runes, opts in with `<svelte:options runes />`, or is put in runes mode by the `compilerOptions.runes` option in your config. Reading that option means loading your config, so install your project's dependencies before running the migration. If the config cannot be loaded, only components that use runes or opt in are migrated.

Declaration tags require Svelte 5.56, so the migration updates `svelte` in your `package.json` if it allows an older version.

### `use`

Converts [`use:` directives](../svelte/use) to [attachments](../svelte/@attach) in legacy and runes mode. For SvelteKit’s `enhance` imported from `$app/forms`, the migration uses the [attachment syntax](../kit/form-actions#Progressive-enhancement-enhance) directly. For other actions it imports [`fromAction`](../svelte/svelte-attachments#fromAction) from `svelte/attachments` so you can keep using them without rewriting their implementations.

```svelte
<!-- before -->
<input use:tooltip={label} />
<form method="POST" use:enhance></form>
<form method="POST" use:enhance={callback}></form>

<!-- after -->
<input {@attach fromAction(tooltip, () => label)} />
<form method="POST" {@attach enhance()}></form>
<form method="POST" {@attach enhance(callback)}></form>
```

The `enhance` attachment requires SvelteKit 3.7. The migration raises the minimum version of a local SvelteKit 3 dependency when converting `enhance`. It falls back to `fromAction` if you use SvelteKit 2, your workspace or peer dependencies allow older versions, or the version is unknown.

The getter passed to `fromAction` lets the action receive updated parameters through its `update` method. In components with legacy syntax such as `export let`, the migration wraps the call in `node => fromAction(...)(node)` so that changing the parameter doesn't remount the action. Review actions that rely on mutations inside an object parameter, since `fromAction` doesn't track those deeply.

The migration leaves an `@migration-task` comment for actions that may change or be undefined, such as props, template bindings and optional chains. Unlike `use:`, attachments react to changes to the action itself. Check that any actions you migrate are stable functions.

It also flags actions that precede a `bind:` or `on:` directive when converting them could change the order of event listeners. For example, an input mask may need to run before `bind:value` reads the input. On elements such as `<img>`, check whether the action relies on Svelte replaying `load` or `error` events that fired before hydration. Attachments alone don't enable this replay.

`fromAction` requires Svelte 5.32, so the migration updates `svelte` in your `package.json` if it allows an older version and at least one directive was converted.

### `typescript-7`

Migrates a Svelte 5 or SvelteKit 3 project to TypeScript 7.1 using content mappers. SvelteKit projects also get explicit type annotations for `.ts` and `.js` files (`+page`, `+page.server`, `+layout`, `+layout.server`, `+server`, hooks, and param matchers) that previously relied on automatic type annotations - TypeScript 7 doesn't provide a way anymore to hook into `.ts` and `.js` files. SvelteKit projects on version 2 or earlier must run `sv migrate sveltekit-3` first.

If your project uses `catalog:` or `catalog:name`, the migration updates the referenced versions in `pnpm-workspace.yaml` (pnpm), `.yarnrc.yml` (Yarn), or the workspace root `package.json` (Bun). It shows the proposed changes and asks for confirmation before writing any files. Other packages using the same entries will also get the new versions. To migrate just one app, give it separate catalog entries or inline versions first.

When adding the Svelte content mapper, the migration looks for Svelte source files in workspace and local dependencies. If you add a dependency later or change how it's installed, you may need to update the mapper's `include` paths in `tsconfig.json` or `jsconfig.json`.

The migration skips components with sibling declarations so that TypeScript uses their public types. If a package exports a `.svelte` file directly and TypeScript reports `TS18140` despite a sibling `.svelte.d.ts` file, add a `types` condition pointing to the declaration before the runtime conditions in the package's `exports` map.

### `package-4`

Upgrades a library from `@sveltejs/package` 3 to 4. If you're not using Svelte 5 yet, run `sv migrate svelte-5` first. Run `sv migrate typescript-7` first if your library uses SvelteKit before 3.5 or uses `svelte-check` (including via `sv check`) without the Svelte content mapper.

## Legacy migrations

The migrations below run through `svelte-migrate@1`. They remain available so older projects can move forward, but they no longer receive fixes or support for newly discovered code patterns. Commit your project first and carefully review their output.

### `svelte-5`

Upgrades a Svelte 4 app to use Svelte 5, and updates individual components to use [runes](../svelte/what-are-runes) and other Svelte 5 syntax ([see migration guide](../svelte/v5-migration-guide)).

### `self-closing-tags`

Replaces all the self-closing non-void elements in your `.svelte` files. See the [pull request](https://github.com/sveltejs/kit/pull/12128) for more details.

### `svelte-4`

Upgrades a Svelte 3 app to use Svelte 4 ([see migration guide](../svelte/v4-migration-guide)).

### `sveltekit-2`

Upgrades a SvelteKit 1 app to SvelteKit 2 ([see migration guide](../kit/migrating-to-sveltekit-2)).

### `package`

Upgrades a library using `@sveltejs/package` version 1 to version 2. See the [pull request](https://github.com/sveltejs/kit/pull/8922) for more details.

### `routes`

Upgrades a pre-release SvelteKit app to use the filesystem routing conventions in SvelteKit 1. See the [pull request](https://github.com/sveltejs/kit/discussions/5774) for more details.

## Options

These options apply to both task-based and legacy migrations.

### `-C`, `--cwd <path>`

Run the migration in a different working directory. The path defaults to the current directory and must contain a `package.json`.

### `--no-git-check`

By default, `sv migrate` prompts before making changes when the git working tree is dirty. Use `--no-git-check` to skip this check.

### `--confirm`

Skip the final confirmation prompt before applying the migration. This does not skip migration selection or the dirty-working-tree check; provide the migration name and corresponding options for non-interactive use.

## Task-based migration options

These options do not apply to legacy migrations. Legacy migrations do not support task or file selection, and manage their own dependency installation behavior.

### `--update-catalogs`

Allow migrations to update shared pnpm, Yarn or Bun catalog entries without prompting. `--confirm` alone does not authorize catalog changes. For non-interactive use, pass both `--confirm` and `--update-catalogs` when catalog changes are needed.

By default, `sv migrate` shows the proposed catalog changes and asks for confirmation before writing them. Declining does not undo edits a task has already made to other files.

### `--files <glob>`

Limit the files saved by the migration to those matching a glob. This is an advanced escape hatch, not a way to run a complete migration on part of a project. Tasks often make related changes across configuration, source, and generated files; excluding any of them can leave imports, configuration, or types inconsistent and the project temporarily broken.

A task may still attempt to edit or create a file outside the glob. `sv migrate` does not save that file and reports it under **Unmodified files**. Review that list and rerun the relevant task without the filter, with a broader filter, or make the omitted changes manually.

When used with `--cwd`, the glob is relative to the working directory.

### `--tasks [task...]`

Select migration tasks without the interactive task prompt. Prerequisite tasks always run because they lay the foundation for the remaining tasks.

Use `--tasks` without any task IDs to print all available tasks for the migration without running them.

Use `--tasks all` to run every task, or `--tasks prerequisite` to run only the prerequisite tasks.

To keep changes reviewable, pass one task ID at a time, review and commit the result, then run the next task. Use `--tasks all` primarily for automation or when a single combined diff is intentional.

### `--install <package-manager>`

Install dependencies with a specified package manager:

- `npm`
- `pnpm`
- `yarn`
- `bun`
- `deno`

### `--no-install`

Skip installing dependencies after the migration.
