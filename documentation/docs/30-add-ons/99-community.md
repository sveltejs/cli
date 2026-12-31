---
title: [create your own]
---

This guide covers how to create, test, and publish community add-ons for the Svelte CLI.

## Quick start

The easiest way to create an add-on is by using the `addon` template:

```sh
npx sv create --template addon [path]
```

The newly created project will have a `README.md` and `CONTRIBUTING.md` to guide you along.

## Project structure

Typically, an add-on looks like this:

```js
import { transforms } from '@sveltejs/sv-utils';
import { defineAddon, defineAddonOptions } from 'sv';

export default defineAddon({
	id: 'addon-name',

	// optional, shown in prompts and tools that list add-ons (defaults to the `id` in title case)
	name: 'Cool Addon Name',

	shortDescription: 'a better description of what your addon does ;)',

	options: defineAddonOptions()
		.add('who', {
			question: 'To whom should the addon say hello?',
			type: 'string' // boolean | number | select | multiselect
		})
		.build(),

	setup: ({ dependsOn, runsAfter, isKit, unsupported, addOption }) => {
		if (!isKit) unsupported('Requires SvelteKit');
		dependsOn('vitest'); // required add-on
		runsAfter('prettier'); // ordering only

		// dynamically add options (e.g. based on workspace state or fetched data)
		// addOption('key', { question: '...', type: 'boolean', default: true });
	},

	run: ({ isKit, cancel, sv, options, file, language, directory }) => {
		// Add "Hello [who]!" to the root page
		sv.file(
			directory.kitRoutes + '/+page.svelte',
			transforms.svelte(({ ast, svelte }) => {
				svelte.addFragment(ast, `<p>Hello ${options.who}!</p>`);
			})
		);
	},

	nextSteps: ({ options }) => ['enjoy the add-on!']
});
```

The CLI is split into two packages with a clear boundary:

- [**`sv`**](sv) = **where and when** to do it. It owns paths, workspace detection, dependency tracking, and file I/O. The engine orchestrates add-on execution.
- [**`@sveltejs/sv-utils`**](sv-utils) = **what** to do to content. It provides parsers, language tooling, and typed transforms. Everything here is pure - no file system, no workspace awareness.

[Why are there two packages.](faq#Why-are-there-two-packages-sv-and-sveltejs-sv-utils)

### Dependencies

`setup` receives `draftOptions`, the options chosen so far, so dependencies can follow them. `run` gets the final `options`. `dependsOn` also takes preferred options for an official add-on: they answer its questions when the CLI pulls it in, and are ignored when the user selects it themselves.

```js
import { defineAddon, defineAddonOptions } from 'sv';

export default defineAddon({
	id: 'my-auth',

	options: defineAddonOptions()
		.add('database', {
			question: 'Store users in a database?',
			type: 'boolean',
			default: true
		})
		.build(),

	setup: ({ draftOptions, dependsOn, dependencyVersion }) => {
		// don't reconfigure a database the project already has
		if (draftOptions.database && !dependencyVersion('drizzle-orm')) {
			dependsOn('drizzle', { database: 'postgresql' });
		}
	},

	run: ({ options }) => {}
});
```

### Running on new and existing projects

An add-on can run in several situations:

- **`sv create`** applies it to a newly scaffolded project.
- **The first `sv add`** applies it to an existing project, which may have its own dependencies, configuration, and customizations. Check what is there before changing it.
- **A later `sv add`** may apply the same add-on again. Make changes safe to repeat, support an incremental update when appropriate, or stop with an explanation if you cannot safely proceed.

`dependencyVersion` resolves `catalog:` and `catalog:name` references in pnpm, Yarn and Bun workspaces. Use `sv.dependency` and `sv.devDependency` to request version changes rather than replacing these references in `package.json`. The CLI asks before updating shared entries.

Use `setup` and `unsupported(reason)` for project-wide requirements, such as requiring SvelteKit. In `run`, inspect existing files or use `dependencyVersion(packageName)` before queuing edits. If you find a configuration you cannot safely modify, call `cancel(reason)` **before** queuing changes:

```js
import fs from 'node:fs';
import path from 'node:path';
import { defineAddon } from 'sv';

export default defineAddon({
	id: 'my-tool',
	options: {},
	setup: ({ isKit, unsupported }) => {
		if (!isKit) unsupported('Requires SvelteKit');
	},
	run: ({ cwd, cancel, sv }) => {
		if (fs.existsSync(path.join(cwd, 'my-tool.config.js'))) {
			return cancel('my-tool.config.js already exists; configure it manually');
		}

		sv.file('my-tool.config.js', () => 'export default {};\n');
	}
});
```

This example deliberately stops on a second run rather than overwriting a configuration the user might have edited. For files you _can_ update safely, prefer transforms that leave existing entries alone and only add what is missing.

## Development

You can run your add-on locally using the `file:` protocol:

```sh
cd /path/to/test-project
npx sv add file:../path/to/my-addon
```

This allows you to iterate quickly without publishing to npm.

The `file:` protocol also works for custom or private add-ons that you don't intend to publish - for example, to standardize project setup across your team or organization.

> [!NOTE]
> The `demo-add` script automatically builds your add-on before running it.

## Testing

The `sv/testing` module provides utilities for testing your add-on. `createSetupTest` is a factory that takes your vitest imports and returns a `setupTest` function. It creates real SvelteKit projects from templates, runs your add-on, and gives you access to the resulting files.

```js
import fs from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { createSetupTest } from 'sv/testing';
import * as vitest from 'vitest';
import addon from './index.js';

const { test, testCases } = createSetupTest(vitest)(
	{ addon },
	{
		kinds: [
			{
				type: 'default',
				options: {
					'your-addon-name': { who: 'World' }
				}
			}
		],
		filter: (testCase) => testCase.variant.includes('kit'),
		browser: false
	}
);

test.concurrent.for(testCases)('my-addon $kind.type $variant', async (testCase, ctx) => {
	const cwd = ctx.cwd(testCase);

	const page = fs.readFileSync(path.resolve(cwd, 'src/routes/+page.svelte'), 'utf8');
	expect(page).toContain('Hello World!');
});
```

Your `vitest.config.js` must include the global setup from `sv/testing`:

```js
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['tests/**/*.test.{js,ts}'],
		globalSetup: ['tests/setup/global.js']
	}
});
```

And the global test setup script `tests/setup/global.js`:

```js
import path from 'node:path';
import { setupGlobal } from 'sv/testing';
// test projects are scaffolded into `<project-root>/.test-output`
const TEST_DIR = path.resolve(import.meta.dirname, '..', '..', '.test-output');

export default setupGlobal({ TEST_DIR });
```

## Publishing

### Bundling

Community add-ons are bundled with [tsdown](https://tsdown.dev/) into a single file. Everything is bundled except `sv`. (It is a peer dependency provided at runtime.)

[`@sveltejs/sv-utils`](sv-utils) is bundled as well to pin its version. To keep your add-on small, you can leave it unbundled by moving it to `peerDependencies` (tsdown never bundles peers):

```jsonc
"peerDependencies": {
	"sv": "^1.4.0",
	// resolved from the copy `sv` ships, `sv` warns on a major mismatch
	"@sveltejs/sv-utils": "^1.1.0"
}
```

Keep `sv` at the version you tested with: on mismatch, users are told to run `npx sv@1.4.0 add <your-addon>`. See [the trade-off](faq#Should-my-add-on-bundle-sveltejs-sv-utils).

### `package.json`

Your add-on must have `sv` as a peer dependency. Any `dependencies` declared will **not** be available at runtime, everything must be bundled:

```jsonc
{
	"name": "@my-org/sv",
	"version": "1.0.0",
	"type": "module",
	// bundled entry point (tsdown outputs .mjs for ESM)
	"exports": {
		".": { "default": "./dist/index.mjs" }
	},
	"publishConfig": {
		"access": "public"
	},
	// packages declared here will not be available during runtime, it must be bundled
	"dependencies": {},
	"peerDependencies": {
		// minimum version required to run by this add-on
		"sv": "^0.13.0"
	},
	// Add the "sv-add" keyword so users can discover your add-on with https://www.npmx.dev/search?q=keyword:sv-add
	"keywords": ["sv-add", "svelte", "sveltekit"]
}
```

### Get listed in the CLI

`sv add` and `sv create` let users [search for community add-ons](sv-add#Community-add-ons), sorted by weekly downloads. Add the `sv-add` keyword to your package. The CLI fetches the list from npm at runtime, so your add-on can appear once npm indexes it, without waiting for an `sv` release.

The CLI checks the `sv` peer dependency after the user selects an add-on. It rejects packages that omit this dependency and warns if the major versions differ. For example, `^0.13.0 || ^1.0.0` counts as `0.13.0` for this check, so users running `sv` 1.x see a warning.

### Package names

Naming follows the same [restrictions](https://npmx.dev/package/validate-npm-package-name#user-content-naming-rules) as on npm:

```sh
npx sv add my-addon
npx sv add @my-org/sv
npx sv add @my-org/foo
```

An add-on published as `@<org>/sv` can also be installed as `@<org>`. The following all resolve to the same package:

```sh
npx sv add @my-org
npx sv add @my-org/sv
npx sv add @my-org/sv@latest
```

For a specific version, append `@<semver>`:

```sh
npx sv add @my-org/sv@1.2.3
npx sv add my-addon@1.2.3
```

### Entry points

The CLI looks for `./sv` first. If that is not found, it defaults to the `.` entry point. This means you have two options:

1. **Default export** (for a dedicated add-on package):

```json
{
	"name": "@my-org/sveltekit-addon",
	"exports": {
		".": "./dist/addon.mjs"
	}
}
```

2. **`./sv` export** (for packages that also export other functionality):

```json
{
	"name": "@my-org/sveltekit-addon",
	"exports": {
		".": "./dist/main.mjs",
		"./sv": "./dist/addon.mjs"
	}
}
```

### Publish to npm

```sh
npm login
npm publish
```

> `prepublishOnly` automatically runs the build before publishing.

## Next steps

You can optionally display guidance in the console after your add-on runs:

```js
import { color } from '@sveltejs/sv-utils';

export default defineAddon({
	// ...

	nextSteps: ({ options }) => [
		`Run ${color.command('npm run dev')} to start developing`,
		`Check out the docs at https://...`
	]
});
```

## Version compatibility

Your add-on should specify a minimum `sv` version in `peerDependencies`. Your users will get a compatibility warning if their `sv` version has a different major version than what was specified.

## Examples

See the [official add-on source code](https://github.com/sveltejs/cli/tree/main/packages/sv/src/addons) for some real world examples.
