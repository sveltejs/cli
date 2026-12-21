import { loadFile } from './files.ts';
import type { AstTypes, Comments } from './tooling/index.ts';
import * as jsNs from './tooling/js/index.ts';
import {
	findStandaloneCall,
	findSveltekitCall,
	getConfigRoot,
	getKitObject,
	hasDefaultExport,
	type SvelteConfigKind
} from './tooling/js/svelte-config.ts';
import { parseScript } from './tooling/parsers.ts';
import * as transforms from './tooling/transforms.ts';

export type { SvelteConfigKind } from './tooling/js/svelte-config.ts';

export type SvelteConfigPath =
	| (typeof SVELTE_CANDIDATES)[number]
	| (typeof VITE_CANDIDATES)[number];

export type SvelteConfigLocation = {
	/** path relative to the workspace root, e.g. `vite.config.ts` or `svelte.config.js` */
	path: SvelteConfigPath;
	kind: SvelteConfigKind;
	/** The Vite config uses `svelte()` rather than `sveltekit()`. */
	standalone?: true;
};

/** The located config plus its resolved object expressions (returned by `read`). */
export type SvelteConfigObjects = {
	location: SvelteConfigLocation;
	/** svelte-level config object (`preprocess`, `extensions`, `compilerOptions`, `vitePlugin`). */
	config: AstTypes.ObjectExpression;
	/** Kit options (`adapter`, `alias`, `files`, ...). Empty for standalone `svelte()`. */
	kit: AstTypes.ObjectExpression;
	/** the full config file's AST */
	ast: AstTypes.Program;
	/** the comments parsed from the config file, so callers can preserve them when moving nodes */
	comments: Comments;
};

/** Reads a workspace file. Returns `null` when the file doesn't exist. (the injected environment) */
export type ConfigFileReader = (path: string) => string | null;

/**
 * A `cwd` (read through `loadFile`) or an explicit reader (e.g. an in-memory map for tests).
 * `loadFile` returns `''` for a missing file, treated like `null` from a custom reader.
 */
type ConfigSource = string | ConfigFileReader;
const toReader = (source: ConfigSource): ConfigFileReader =>
	typeof source === 'string' ? (path) => loadFile(source, path) : source;

type ObjectMap = Parameters<typeof jsNs.object.overrideProperties>[1];

/**
 * The top-level options that live on the svelte config object itself. Everything else (`adapter`,
 * `alias`, `files`, `typescript`, ...) is a kit-level option, which sits under `kit` in a
 * `svelte.config` but flattened onto the `sveltekit()` argument in a `vite.config`. Callers address
 * options by name and `edit` routes them to the right place, so they never have to know about `kit`.
 */
const SVELTE_LEVEL_OPTIONS = new Set([
	'compilerOptions',
	'preprocess',
	'extensions',
	'vitePlugin',
	'onwarn'
]);

// `svelte.config` is checked first so legacy projects (where the real config lives there) win
// even if a `vite.config` with a bare `sveltekit()` call is also present.
const SVELTE_CANDIDATES = ['svelte.config.js', 'svelte.config.ts'] as const;
const VITE_CANDIDATES = [
	'vite.config.ts',
	'vite.config.js',
	'vite.config.mjs',
	'vite.config.cjs',
	'vite.config.mts',
	'vite.config.cts'
] as const;

type ParsedConfig = { ast: AstTypes.Program; comments: Comments };

function tryParse(read: ConfigFileReader, path: string): ParsedConfig | undefined {
	const source = read(path);
	if (!source) return undefined;
	try {
		const { ast, comments } = parseScript(source);
		return { ast, comments };
	} catch {
		return undefined;
	}
}

/** Detects the config location AND keeps the parsed AST, so callers don't have to parse twice. */
function locate(
	read: ConfigFileReader
): { location: SvelteConfigLocation; ast: AstTypes.Program; comments: Comments } | null {
	for (const path of SVELTE_CANDIDATES) {
		const parsed = tryParse(read, path);
		if (parsed && hasDefaultExport(parsed.ast)) {
			return { location: { path, kind: 'svelte' }, ...parsed };
		}
	}
	for (const path of VITE_CANDIDATES) {
		const parsed = tryParse(read, path);
		if (!parsed) continue;
		// An exported plugin takes precedence over the broad sveltekit() fallback.
		const standalone = findStandaloneCall(parsed.ast);
		if (findSveltekitCall(parsed.ast, !!standalone)) {
			return { location: { path, kind: 'vite' }, ...parsed };
		}
		if (standalone) return { location: { path, kind: 'vite', standalone: true }, ...parsed };
	}
	return null;
}

/**
 * Detects where the svelte/kit config lives, reading candidate files through the injected `read`.
 *
 * Returns `null` when no config could be found (e.g. not a Svelte project, or the config
 * file is unparsable). Detection is static - the config is never executed.
 */
function find(source: ConfigSource): SvelteConfigLocation | null {
	return locate(toReader(source))?.location ?? null;
}

/**
 * Locates the config and returns its `{ location, config, kit }` object expressions in a single
 * parse. Returns `null` when no config is found. Throws if the located config has an unexpected
 * shape (e.g. a non-object default export).
 */
function read(source: ConfigSource): SvelteConfigObjects | null {
	const found = locate(toReader(source));
	if (!found) return null;
	const config = getConfigRoot(found.ast, found.location);
	const kit = getKitObject(config, found.location);
	return { location: found.location, config, kit, ast: found.ast, comments: found.comments };
}

export type SvelteConfEdit = (file: {
	ast: AstTypes.Program;
	comments: Comments;
	js: typeof jsNs;
	location: SvelteConfigLocation;
	/** The resolved config root. In Vite this is the object passed to `sveltekit()` or `svelte()`. */
	config: AstTypes.ObjectExpression;
	/**
	 * Get-or-create a top-level config option's value, placed in the correct location for its name
	 * (kit-level options end up under `kit` in a `svelte.config`, flattened in a `vite.config`).
	 */
	property: <T extends AstTypes.Expression | AstTypes.Identifier>(
		name: string,
		opts: { fallback: T }
	) => T;
	/**
	 * Set/override top-level config options, each routed to the correct location by its name.
	 * Pass `dropLeadingComments` with option names whose now-stale leading comments should be removed
	 * (e.g. the adapter-auto note when switching adapters).
	 */
	override: (props: ObjectMap, opts?: { dropLeadingComments?: string[] }) => void;
}) => void | false;

/** Minimal shape of the `sv` api needed to write a file. */
export type SvFileApi = {
	file: (path: string, edit: (content: string) => string | false) => void;
};

/** Removes comments sitting between `name`'s property and its previous sibling (its leading note). */
function dropLeadingComments(
	container: AstTypes.ObjectExpression,
	name: string,
	comments: Comments
): void {
	const prop = jsNs.object.findProperty(container, { name });
	const start = prop?.loc?.start.line;
	if (start === undefined) return;

	let lowerBound = container.loc?.start.line ?? 0;
	for (const p of container.properties) {
		if (p === prop) continue;
		const end = p.loc?.end.line;
		if (end !== undefined && end < start && end > lowerBound) lowerBound = end;
	}
	comments.remove((c) => !!c.loc && c.loc.start.line > lowerBound && c.loc.end.line < start);
}

/** Preserve deep merging for plain objects and unwrap AST object literals by key. */
function inlinePluginOptions(value: ObjectMap[string]): ObjectMap {
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		if (!('type' in value)) return value;
		if (value.type === 'ObjectExpression' && 'properties' in value) {
			const options: ObjectMap = {};
			for (const option of value.properties) {
				const name = option.type === 'Property' && jsNs.object.propertyName(option);
				if (!name) throw new Error('Expected a statically named vitePlugin option');
				options[name] = option.value;
			}
			return options;
		}
	}
	throw new Error('Expected vitePlugin to be an object literal');
}

/** The environment-free core of `edit` - parse `content`, apply `editFn`, return the new source. */
function editContent(
	content: string,
	location: SvelteConfigLocation,
	editFn: SvelteConfEdit
): string | false {
	return transforms.script(({ ast, comments, js }) => {
		const config = getConfigRoot(ast, location);
		// the `kit` object is only materialized when a kit-level option is actually edited, so a
		// svelte-only edit (e.g. mdsvex) doesn't leave a spurious empty `kit: {}` behind
		let kit: AstTypes.ObjectExpression | undefined;
		const kitObject = () => (kit ??= getKitObject(config, location));

		// the `sveltekit()` arg omits `onwarn` (`KitConfig & Omit<SvelteConfig, 'onwarn'>`), so in a
		// `vite.config` it has to be nested under `vitePlugin` instead of the root
		const onwarnIsNested = (name: string) =>
			name === 'onwarn' && location.kind === 'vite' && !location.standalone;
		const vitePluginObject = () =>
			js.object.property(config, { name: 'vitePlugin', fallback: js.object.create({}) });
		const containerFor = (name: string) => {
			if (onwarnIsNested(name)) return vitePluginObject();
			return SVELTE_LEVEL_OPTIONS.has(name) ? config : kitObject();
		};

		const property: Parameters<SvelteConfEdit>[0]['property'] = (name, opts) => {
			// The standalone plugin takes vitePlugin options directly, not under a wrapper.
			if (location.standalone && name === 'vitePlugin') return config as typeof opts.fallback;
			return js.object.property(containerFor(name), { name, ...opts });
		};

		const override: Parameters<SvelteConfEdit>[0]['override'] = (props, opts) => {
			const svelteProps: ObjectMap = {};
			const kitProps: ObjectMap = {};
			let nestedOnwarn: ObjectMap[string] | undefined;
			for (const [key, value] of Object.entries(props)) {
				if (location.standalone && key === 'vitePlugin' && value !== undefined) {
					Object.assign(svelteProps, inlinePluginOptions(value));
				} else if (onwarnIsNested(key)) nestedOnwarn = value;
				else (SVELTE_LEVEL_OPTIONS.has(key) ? svelteProps : kitProps)[key] = value;
			}
			if (Object.keys(svelteProps).length) js.object.overrideProperties(config, svelteProps);
			if (Object.keys(kitProps).length) js.object.overrideProperties(kitObject(), kitProps);
			// last, so it merges into a `vitePlugin` an earlier prop may have just written
			if (nestedOnwarn !== undefined)
				js.object.overrideProperties(vitePluginObject(), { onwarn: nestedOnwarn });
			for (const name of opts?.dropLeadingComments ?? []) {
				dropLeadingComments(containerFor(name), name, comments);
			}
		};

		return editFn({
			ast,
			comments,
			js,
			location,
			config,
			property,
			override
		});
	})(content);
}

/**
 * Edits the svelte/kit config wherever it lives. When there is none, scaffolds `sveltekit()`
 * in `vite.config.js`.
 *
 * Options are addressed by name and routed to the right place internally, so add-ons never have to
 * know whether something lives under `kit`:
 *
 * @example
 * ```ts
 * svelteConfig.edit({ sv, cwd }, ({ override, js }) => {
 *   js.imports.addDefault(ast, { from: '@sveltejs/adapter-node', as: 'adapter' });
 *   override({ adapter: js.functions.createCall({ name: 'adapter', args: [], useIdentifiers: true }) });
 * });
 * ```
 */
function edit({ sv, cwd }: { sv: SvFileApi; cwd: string }, editFn: SvelteConfEdit): void {
	const location = find(cwd) ?? {
		path: 'vite.config.js',
		kind: 'vite'
	};

	sv.file(location.path, (content) => editContent(content, location, editFn));
}

/**
 * Helpers for the svelte/kit config, which can live either in a `svelte.config.{js,ts}` default
 * export or in the object passed to `sveltekit()` or `svelte()` in a Vite config.
 */
export const svelteConfig: {
	/** Edit the config wherever it lives (creating `vite.config.js` if there is none). */
	edit: (target: { sv: SvFileApi; cwd: string }, editFn: SvelteConfEdit) => void;
	/** Locate the config file, returning `{ path, kind }` or `null`. Detection is static (no execution). */
	find: (source: ConfigSource) => SvelteConfigLocation | null;
	/** Find the standalone `svelte()` plugin in an already parsed Vite config. */
	findStandaloneCall: typeof findStandaloneCall;
	/** Locate + parse the config in one pass, returning `{ location, config, kit }` or `null`. */
	read: (source: ConfigSource) => SvelteConfigObjects | null;
} = {
	edit,
	find,
	findStandaloneCall,
	read
};

/** @internal exported for tests - the environment-free core of `svelteConfig.edit`. */
export { editContent as _editConfigContent };
