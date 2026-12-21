---
title: sv-utils
---

`@sveltejs/sv-utils` is an add-on utility for parsing, transforming, and generating code.

```sh
npm install -D @sveltejs/sv-utils
```

> [!NOTE]
> Bundle `@sveltejs/sv-utils` in your add-on to pin its version, or declare it in `peerDependencies` to use the copy `sv` ships. See [the trade-off](faq#Should-my-add-on-bundle-sveltejs-sv-utils).

## transforms

`transforms` is a collection of parser-aware functions that lets you modify the files via abstract syntax tree (AST). It accepts a callback function. The return value is designed to be be passed directly into `sv.file()`. The parser choice is baked into the transform type - you can't accidentally parse a vite config as Svelte because you never call a parser yourself.

Each transform injects relevant utilities into the callback, so you only need one import:

```js
import { transforms } from '@sveltejs/sv-utils';

transforms.script(/* ... */);
transforms.svelte(/* ... */);
// ...
```

### `transforms.script`

Transform a JavaScript/TypeScript file. The callback receives `{ ast, comments, content, js }`.

```js
// @noErrors
import { transforms } from '@sveltejs/sv-utils';

sv.file(
	file.viteConfig,
	transforms.script(({ ast, js }) => {
		js.imports.addDefault(ast, { as: 'foo', from: 'foo' });
		js.vite.addPlugin(ast, { code: 'foo()' });
	})
);
```

### `transforms.svelte`

Transform a Svelte component. The callback receives `{ ast, content, svelte, js }`.

```js
// @noErrors
import { transforms } from '@sveltejs/sv-utils';

sv.file(
	layoutPath,
	transforms.svelte(({ ast, svelte }) => {
		svelte.addFragment(ast, '<Foo />');
	})
);
```

### `transforms.svelteScript`

Transform a Svelte component with a `<script>` block guaranteed. Pass `{ language }` as the first argument. The callback receives `{ ast, content, svelte, js }` where `ast.instance` is always non-null.

```js
// @noErrors
import { transforms } from '@sveltejs/sv-utils';

sv.file(
	layoutPath,
	transforms.svelteScript({ language: 'ts' }, ({ ast, svelte, js }) => {
		js.imports.addDefault(ast.instance.content, { as: 'Foo', from: './Foo.svelte' });
		svelte.addFragment(ast, '<Foo />');
	})
);
```

### `transforms.css`

Transform a CSS file. The callback receives `{ ast, content, css }`.

```js
// @noErrors
import { transforms } from '@sveltejs/sv-utils';

sv.file(
	file.stylesheet,
	transforms.css(({ ast, css }) => {
		css.addAtRule(ast, { name: 'import', params: "'tailwindcss'" });
	})
);
```

### `transforms.json`

Transform a JSON file. Mutate the `data` object directly. The callback receives `{ data, content, json }`.

```js
// @noErrors
import { transforms } from '@sveltejs/sv-utils';

sv.file(
	file.typeConfig,
	transforms.json(({ data }) => {
		data.compilerOptions ??= {};
		data.compilerOptions.strict = true;
	})
);
```

### `transforms.yaml` / `transforms.toml`

Same pattern as `transforms.json`, for YAML and TOML files respectively. The callback receives `{ data, content }`.

### `transforms.text`

Transform a plain text file (.env, .gitignore, etc.). No parser - string in, string out. The callback receives `{ content, text }`.

```js
// @noErrors
import { transforms } from '@sveltejs/sv-utils';

sv.file(
	'.env',
	transforms.text(({ content }) => {
		return content + '\nDATABASE_URL="file:local.db"';
	})
);
```

### Aborting a transform

Return `false` from any transform callback to abort - the original content is returned unchanged.

```js
// @noErrors
import { transforms } from '@sveltejs/sv-utils';

sv.file(
	'eslint.config.js',
	transforms.script(({ ast, js }) => {
		const { value: existing } = js.exports.createDefault(ast, { fallback: myConfig });
		if (existing !== myConfig) {
			// config already exists, don't touch it
			return false;
		}
		// ... continue modifying ast
	})
);
```

### Standalone usage & testing

Transforms are curried functions - call them with the callback, then apply to content:

```js
import { transforms } from '@sveltejs/sv-utils';

const transform = transforms.script(({ ast, js }) => {
	js.imports.addDefault(ast, { as: 'foo', from: 'foo' });
});
const result = transform('export default {}');
```

### Composability

For cases where you need to mix and match transforms and raw edits, use `sv.file` with a content callback and invoke the curried transform manually:

```js
// @noErrors
sv.file(path, (content) => {
	// curried
	const transform = transforms.script(({ ast, js }) => {
		js.imports.addDefault(ast, { as: 'foo', from: 'bar' });
	});

	// parser manipulation
	content = transform(content);

	// raw string manipulation
	content = content.replace('foo', 'baz');

	return content;
});
```

Add-ons can also export reusable transform functions:

```js
// @errors: 7006
import { transforms } from '@sveltejs/sv-utils';

// reusable - export from your package
export const addFooImport = transforms.svelte(({ ast, svelte, js }) => {
	svelte.ensureScript(ast, { language });
	js.imports.addDefault(ast.instance.content, { as: 'Foo', from: './Foo.svelte' });
});
```

```js
sv.file('+page.svelte', addFooImport);
sv.file('index.svelte', addFooImport);
```

## Parsers (low-level)

`transforms` will fit most users needs (e.g., conditional parsing, error handling around the parser). If not, `parse` is a low-level API available to you:

```js
// @noErrors
import { parse } from '@sveltejs/sv-utils';

const { ast, generateCode } = parse.script(content);
const { ast, generateCode } = parse.svelte(content);
const { ast, generateCode } = parse.css(content);
const { data, generateCode } = parse.json(content);
const { data, generateCode } = parse.yaml(content);
const { data, generateCode } = parse.toml(content);
const { ast, generateCode } = parse.html(content);
```

## Language tooling

Namespaced helpers for AST manipulation:

- **`js.*`** - imports, exports, objects, arrays, variables, functions, vite config helpers, SvelteKit helpers
- **`css.*`** - rules, declarations, at-rules, imports
- **`svelte.*`** - ensureScript, addSlot, addFragment
- **`json.*`** - arrayUpsert, packageScriptsUpsert
- **`html.*`** - attribute manipulation
- **`text.*`** - `add` (add if missing) or `set` lines in flat files (.env, .gitignore)

## Svelte config

`svelteConfig` lets add-ons read and edit the default export in `svelte.config.{js,ts}` or the options passed to a Vite plugin: `sveltekit()` from `@sveltejs/kit/vite` or `svelte()` from `@sveltejs/vite-plugin-svelte`. If both files are present, `svelte.config` takes precedence.

### `svelteConfig.edit`

You address options by name and the helper writes each one to the right place. Svelte options like `compilerOptions`, `preprocess` and `extensions` sit on the config object. SvelteKit options like `adapter`, `alias` and `files` sit directly on the `sveltekit()` argument or under `kit` in a `svelte.config`. They don't apply to the standalone `svelte()` plugin. For `svelte()`, `vitePlugin` options like `emitCss` go directly on the plugin argument, alongside `onwarn`.

```js
// @noErrors
import { svelteConfig } from '@sveltejs/sv-utils';

// inside an add-on's `run({ sv, cwd, isKit })`:
svelteConfig.edit({ sv, cwd }, ({ ast, property, override, js }) => {
	// svelte-level option - get-or-create its value, then mutate in place:
	js.array.append(property('extensions', { fallback: js.array.create() }), '.svx');

	if (!isKit) return;

	// kit option - routed automatically, no `kit` nesting to think about:
	js.imports.addDefault(ast, { from: '@sveltejs/adapter-node', as: 'adapter' });
	override({
		adapter: js.functions.createCall({ name: 'adapter', args: [], useIdentifiers: true })
	});
});
```

- **`property(name, { fallback })`** - get-or-create an option's value to mutate in place (arrays, nested objects).
- **`override(props, { dropLeadingComments })`** - set/replace options; `dropLeadingComments` clears a now-stale leading comment (e.g. the adapter-auto note when switching adapters).
- **`config`** - the resolved raw config object for edits that need lower-level AST operations. In a Vite config this is the object passed to `sveltekit()` or `svelte()`.

It writes through `sv.file`, so the edit is tracked like any other. If no config is found, it adds `sveltekit()` to `vite.config.js`. If the plugin already takes an argument, it must be an object literal. The helper won't replace a variable or a function call with an empty object.

### `svelteConfig.find` / `svelteConfig.read`

Lower-level building blocks, both reading candidate files through an injected `read(path)` (returns the file contents or `null`) so detection stays static - the config is never executed:

- **`svelteConfig.find(read)`** - returns `{ path, kind }` or `null`. `kind` is `'vite'` or `'svelte'`. For the standalone Vite plugin the location also includes `standalone: true`.
- **`svelteConfig.read(read)`** - locates and parses in one pass, returning `{ location, config, kit }` (the object expressions) or `null`. For the standalone plugin, `kit` is an empty object expression.

### `svelteConfig.findStandaloneCall`

If you're already editing a Vite config with `transforms.script`, use `svelteConfig.findStandaloneCall(ast)` to find the `svelte()` call in its `plugins` array, even when the import is aliased. It returns `undefined` if not found. To inspect the exported Vite config object itself without creating one, use `js.vite.findConfig(ast)`.

## Package manager helpers

Add-ons describe what they need; the helpers pick the file and format for the project's package manager and version, and do nothing where it doesn't apply.

### `pm.allowBuilds`

Allows packages to run their install scripts (native builds like `esbuild`, `sharp`). Pass the add-on's `run` context as-is, no package manager check needed.

```js
// @noErrors
import { pm } from '@sveltejs/sv-utils';

// inside an add-on's `run({ sv, file, cwd, packageManager })`:
pm.allowBuilds({ sv, file, cwd, packageManager, packages: ['my-native-dep'] });
```

Only pnpm blocks install scripts today, other package managers are a no-op. On pnpm, the version that would run in `cwd` decides the shape:

- pnpm `>= 10.26`: writes to the unified `allowBuilds` map (`{ pkg: true }`), migrating any legacy `onlyBuiltDependencies` list into the map.
- pnpm `10.5` to `10.25`: writes to the legacy `onlyBuiltDependencies` list.
- pnpm `< 10.5`: writes nothing.

### `pm.version`

Returns `{ major, minor, patch, version }` for the package manager that would run in `cwd` (so the project's pin wins over the invoker's), or `undefined` when unknown. Results are memoised.

Prefer the use-case helpers above. Reach for `pm.version` only for what they don't cover, and treat `undefined` as "unknown", not "old".

```js
// @noErrors
import { pm } from '@sveltejs/sv-utils';

const v = pm.version({ cwd, packageManager });
```

> [!NOTE]
> The `pnpm` namespace (`pnpm.allowBuilds`, `pnpm.supportsWorkspaceSettings`) is deprecated in favor of `pm`.

## Demo pages

### `defineDemoPage`

Wires an add-on demo into a SvelteKit project. Every demo is listed in a floating `DemoLinks` post-it rendered from the root layout, whatever the template. It returns the pieces you spread into `sv.file()`:

```js
// @noErrors
import { defineDemoPage } from '@sveltejs/sv-utils';

const demo = defineDemoPage('my-addon', language, directory.kitRoutes);

sv.file(...demo.links); // adds `/demo/my-addon` to `<routes>/demo/DemoLinks.svelte`
sv.file(...demo.layout); // renders `<DemoLinks />` in `<routes>/+layout.svelte`
sv.file(`${demo.addonPath}/+page.svelte` /* your demo route */);
```

- **`addonPath`** - `<routes>/demo/<name>`, where your own demo route belongs.
- **`links`** - a `[path, transform]` pair for `<routes>/demo/DemoLinks.svelte` (created if missing).
- **`layout`** - a `[path, transform]` pair for `<routes>/+layout.svelte` (created if missing).

Both transforms are idempotent, so re-running an add-on won't duplicate entries. Only call them when the user asked for a demo (e.g. a `demo` option), so projects without demos don't get the post-it. To opt out, delete `DemoLinks.svelte` and its usage in the layout.

## Browser usage

The package root pulls in Node-only APIs (file system, package manager detection, shell lookups, terminal colors). For browser bundles - in-browser playgrounds, sandboxes, ... - import `@sveltejs/sv-utils/browser` instead, which exposes the environment-agnostic subset: `parse`, `transforms`, the language namespaces (`js`, `svelte`, `css`, `html`, `json`, `text`), `Walker`, `dedent`, the version helpers, `sanitizeName`, `minimizeDiff`, `createPrinter` and `downloadJson`.

```js
// @noErrors
import { parse, transforms } from '@sveltejs/sv-utils/browser';
```
