import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { log } from '@clack/prompts';
import {
	color,
	dedent,
	fileExists,
	type AstTypes,
	isKit3,
	isRangeWithin,
	KIT3_TSCONFIG,
	loadPackageJson,
	pm,
	sanitizeName,
	type TransformFn,
	transforms
} from '@sveltejs/sv-utils';
import type { SvApi } from '../core/config.ts';
import type { Workspace } from '../core/workspace.ts';

// This is in common because the eslint addon installs this version,
// and the prettier addon uses this to check if the installed major version of
// eslint is supported by `addEslintConfigPrettier(...)`.
export const ESLINT_VERSION = /* update-deps: eslint */ '^10.15.0';

export const addEslintConfigPrettier = transforms.script(({ ast, js }) => {
	// if a default import for `eslint-plugin-svelte` already exists, then we'll use their specifier's name instead
	const importNodes = ast.body.filter((n) => n.type === 'ImportDeclaration');
	const sveltePluginImport = importNodes.find(
		(n) =>
			n.type === 'ImportDeclaration' &&
			n.source.value === 'eslint-plugin-svelte' &&
			n.specifiers?.some((n) => n.type === 'ImportDefaultSpecifier')
	);

	let svelteImportName: string;
	for (const specifier of sveltePluginImport?.specifiers ?? []) {
		if (specifier.type === 'ImportDefaultSpecifier' && specifier.local?.name) {
			svelteImportName = specifier.local.name;
		}
	}
	svelteImportName ??= 'svelte';

	js.imports.addDefault(ast, { from: 'eslint-plugin-svelte', as: svelteImportName });
	js.imports.addDefault(ast, { from: 'eslint-config-prettier', as: 'prettier' });

	const fallbackConfig = js.common.parseExpression('[]');
	const defaultExport = js.exports.createDefault(ast, { fallback: fallbackConfig });
	const eslintConfig = defaultExport.value;

	type Elements =
		| Extract<typeof eslintConfig, { type: 'CallExpression' }>['arguments']
		| Extract<typeof eslintConfig, { type: 'ArrayExpression' }>['elements'];

	let elements: Elements = [];

	if (eslintConfig.type === 'ArrayExpression') {
		// export default [...]
		elements = eslintConfig.elements;
	} else if (eslintConfig.type === 'CallExpression') {
		if (
			eslintConfig.arguments.length === 1 &&
			eslintConfig.arguments[0].type === 'ArrayExpression'
		) {
			// export default defineConfig([...])
			elements = eslintConfig.arguments[0].elements;
		} else {
			// export default defineConfig({...})
			elements = eslintConfig.arguments;
		}
	} else {
		// fallback: Not an array or a function call
		return false;
	}

	const prettier = js.common.parseExpression('prettier');
	const sveltePrettierConfig = js.common.parseExpression(`${svelteImportName}.configs.prettier`);

	const nodesToInsert = [];
	if (!js.common.contains(eslintConfig, prettier)) nodesToInsert.push(prettier);
	if (!js.common.contains(eslintConfig, sveltePrettierConfig))
		nodesToInsert.push(sveltePrettierConfig);

	const isSvelteConfig = (maybeSpread: Elements[number]) => {
		const el =
			maybeSpread?.type === 'SpreadElement'
				? // ...svelte.configs.*
					maybeSpread?.argument
				: // svelte.configs.*
					maybeSpread;
		return (
			el?.type === 'MemberExpression' &&
			el.object.type === 'MemberExpression' &&
			// Check for [svelte].configs.*
			el.object.object.type === 'Identifier' &&
			el.object.object.name === svelteImportName &&
			// Check for svelte.[configs].*
			el.object.property.type === 'Identifier' &&
			el.object.property.name === 'configs'
		);
	};
	const idx = elements.findIndex(isSvelteConfig);
	if (idx !== -1) {
		elements.splice(idx + 1, 0, ...nodesToInsert);
	} else {
		// append to the end as a fallback
		elements.push(...nodesToInsert);
	}
});

/**
 * Path of the prettier config file we generate. We always emit a `.js` file (with a JSDoc `@type`)
 * rather than `.ts`, since the VSCode prettier extension can't load a `.ts` config without a recent
 * enough Node in its extension host (see prettier/prettier-vscode#3989).
 */
export function prettierConfigPath(): string {
	return 'prettier.config.js';
}

/**
 * Creates a `prettier.config.js` file with our defaults. Bails (leaving the file untouched)
 * if a config is already defined.
 */
export const createPrettierConfig = (opts: {
	tailwind: boolean;
	mdsvex: boolean;
	stylesheet?: string;
}): TransformFn =>
	transforms.script(({ ast, comments, js }) => {
		if (ast.body.some((node) => node.type === 'ExportDefaultDeclaration')) {
			log.warn(`A ${color.warning('prettier')} config already exists. Skipping initialization.`);
			return false;
		}

		const plugins = ['prettier-plugin-svelte'];
		if (opts.mdsvex) plugins.push('@mdsvex/prettier-plugin');
		if (opts.tailwind) plugins.push('prettier-plugin-tailwindcss');

		const properties = [
			'useTabs: true',
			'singleQuote: true',
			`trailingComma: 'none'`,
			'printWidth: 100',
			`plugins: [${plugins.map((p) => `'${p}'`).join(', ')}]`,
			`overrides: [{ files: '*.svelte', options: { parser: 'svelte' } }]`
		];
		if (opts.tailwind && opts.stylesheet) {
			properties.push(`tailwindStylesheet: '${opts.stylesheet}'`);
		}

		// parsed from source (rather than built node-by-node) so the JSDoc `@type` keeps its own line
		// above `const config`; esrap inlines programmatically-added comments but honors parsed ones.
		// indentation here is irrelevant - esrap reprints the parsed AST from scratch.
		js.common.appendFromString(ast, {
			comments,
			code: `
				/** @type {import("prettier").Config} */
				const config = { ${properties.join(', ')} };
				export default config;
			`
		});
	});

/**
 * Augments an existing `prettier.config.js` config object with the tailwindcss plugin and
 * stylesheet. Used when prettier was added before tailwindcss.
 */
export const addPrettierTailwind = (opts: { stylesheet: string }): TransformFn =>
	transforms.script(({ ast, js }) => {
		if (!ast.body.some((node) => node.type === 'ExportDefaultDeclaration')) return false;

		const { value } = js.exports.createDefault(ast, { fallback: js.object.create({}) });
		if (value.type !== 'ObjectExpression') return false;

		const plugins = js.object.property(value, { name: 'plugins', fallback: js.array.create() });
		if (plugins.type === 'ArrayExpression') js.array.append(plugins, 'prettier-plugin-tailwindcss');

		const hasStylesheet = value.properties.some(
			(p) =>
				p.type === 'Property' && p.key.type === 'Identifier' && p.key.name === 'tailwindStylesheet'
		);
		if (!hasStylesheet) {
			js.object.property(value, {
				name: 'tailwindStylesheet',
				fallback: js.common.createLiteral(opts.stylesheet)
			});
		}
	});

/**
 * Augments an existing `prettier.config.js` config object with the mdsvex plugin.
 * Used when prettier was added before mdsvex.
 */
export const addPrettierMdsvex: TransformFn = transforms.script(({ ast, js }) => {
	if (!ast.body.some((node) => node.type === 'ExportDefaultDeclaration')) return false;

	const { value } = js.exports.createDefault(ast, { fallback: js.object.create({}) });
	if (value.type !== 'ObjectExpression') return false;

	const plugins = js.object.property(value, { name: 'plugins', fallback: js.array.create() });
	if (plugins.type !== 'ArrayExpression') return false;

	js.array.append(plugins, '@mdsvex/prettier-plugin');

	// prettier-plugin-tailwindcss must remain last.
	const mdsvexIndex = plugins.elements.findIndex(
		(plugin) => plugin?.type === 'Literal' && plugin.value === '@mdsvex/prettier-plugin'
	);
	const tailwindIndex = plugins.elements.findIndex(
		(plugin) => plugin?.type === 'Literal' && plugin.value === 'prettier-plugin-tailwindcss'
	);
	if (tailwindIndex !== -1 && mdsvexIndex > tailwindIndex) {
		const [mdsvexPlugin] = plugins.elements.splice(mdsvexIndex, 1);
		plugins.elements.splice(tailwindIndex, 0, mdsvexPlugin);
	}
});

/**
 * Returns the corresponding `@types/node` version for the version of Node.js running in the current process.
 *
 * If the installed version of Node.js is from a `Current` release, then the major is decremented to
 * the nearest `LTS` release version.
 */
export function getNodeTypesVersion(): string {
	const nodeVersion = process.versions.node;
	const isDenoOrBun = Boolean(process.versions.deno ?? process.versions.bun);
	const [major] = nodeVersion.split('.');

	const majorNum = Number(major);
	const isEvenMajor = majorNum % 2 === 0;
	const isLTS = !!process.release.lts || (isDenoOrBun && isEvenMajor);
	if (isLTS) {
		return `^${major}`;
	}

	// It's possible for an even major number to _temporarily_ not
	// be an `LTS` release (meaning `process.release.lts` is `undefined`) during it's `Current` stage.
	// In those cases, we'll decrement the major by 2.
	const previousLTSMajor = isEvenMajor ? majorNum - 2 : majorNum - 1;
	return `^${previousLTSMajor}`;
}

/**
 * Kit 3 no longer generates an `include`, so root files outside `src` (like tool configs) must be
 * listed in the project's own ts/jsconfig to be type-checked. No-op before Kit 3.
 */
export function addToTypeConfigInclude(opts: {
	sv: SvApi;
	cwd: string;
	language: 'ts' | 'js';
	kitVersion: string | undefined;
	entry: string;
}): boolean {
	if (!isKit3(opts.kitVersion)) return false;

	const configFile = opts.language === 'ts' ? 'tsconfig.json' : 'jsconfig.json';
	if (!fileExists(opts.cwd, configFile)) return false;

	opts.sv.file(
		configFile,
		transforms.json(({ data }) => {
			const include: string[] = (data.include ??= ['src']);
			if (!include.includes(opts.entry)) include.push(opts.entry);
		})
	);
	return true;
}

export function addToTypeConfigType(opts: {
	sv: SvApi;
	cwd: string;
	language: 'ts' | 'js';
	entry: string;
}): void {
	const configFile = opts.language === 'ts' ? 'tsconfig.json' : 'jsconfig.json';
	if (!fileExists(opts.cwd, configFile)) return;

	opts.sv.file(
		configFile,
		transforms.json(({ data }) => {
			data.compilerOptions ??= {};
			data.compilerOptions.types ??= [];
			const types: string[] = data.compilerOptions.types;
			if (!types.includes(opts.entry)) types.push(opts.entry);
			// a child `types` replaces the one from `$app/tsconfig`, so `$app/types` must be re-added
			const extendsAppTsconfig = [data.extends].flat().includes(KIT3_TSCONFIG);
			if (extendsAppTsconfig && !types.includes('$app/types')) types.unshift('$app/types');
		})
	);
}

/**
 * The `@sveltejs/adapter-cloudflare` version to base support decisions on.
 * `dependencyVersion` reads the manifest, which can hold an unparseable range
 * (`latest`, `workspace:*`); when the range doesn't pin down a major we fall
 * back to the installed version, so support checks don't have to guess.
 */
export function cloudflareAdapterVersion({
	cwd,
	dependencyVersion
}: Pick<Workspace, 'cwd' | 'dependencyVersion'>): string | undefined {
	const range = dependencyVersion('@sveltejs/adapter-cloudflare');
	if (!range) return undefined;

	// the range already pins the major (`^10.0.0`, `9.x`) — or it straddles majors /
	// can't be parsed (`>=9 <11`, `latest`), in which case the installed version is
	// the better signal
	if (isRangeWithin(range, '>=10.0.0') || isRangeWithin(range, '<10.0.0')) return range;
	return loadInstalledVersion(cwd, '@sveltejs/adapter-cloudflare') ?? range;
}

function loadInstalledVersion(cwd: string, name: string): string | undefined {
	try {
		const pkg = path.join(cwd, 'node_modules', ...name.split('/'), 'package.json');
		return JSON.parse(fs.readFileSync(pkg, 'utf8')).version;
	} catch {
		return undefined;
	}
}

/**
 * Declares worker bindings in `cloudflare.config.ts`, creating the file when it doesn't exist.
 * The worker only receives env values/bindings declared there, so anything used at runtime
 * must be listed. Bindings that are already declared are left untouched.
 *
 * Returns, per requested binding, whether it is (now) declared as the requested binding
 * kind. `false` covers bindings that already exist with a different binding type (warned
 * about as a conflict) and configs the helper had to bail on.
 */
export function declareCloudflareBindings(
	{ sv, cwd, file, packageManager, dependencyVersion }: Workspace & { sv: SvApi },
	opts: { bindings: Record<string, string> }
): Record<string, boolean> {
	const names = Object.keys(opts.bindings);
	if (names.length === 0) return {};

	let declared: Record<string, boolean> = {};
	const unsupported = () => Object.fromEntries(names.map((name) => [name, false]));
	const adapterVersion = cloudflareAdapterVersion({ cwd, dependencyVersion });

	// only adapters known to be below v10 declare bindings in `wrangler.jsonc` —
	// warn instead of writing the wrong file. An unknown major (`latest`) proceeds,
	// like a missing adapter does.
	if (adapterVersion && isRangeWithin(adapterVersion, '<10.0.0')) {
		log.warn(
			`An unsupported major version of ${color.warning(
				'@sveltejs/adapter-cloudflare'
			)} was detected. Please declare the ${names
				.map((name) => color.env(name))
				.join(', ')} bindings in ${color.path('wrangler.jsonc')} manually.`
		);
		return unsupported();
	}

	// cloudflare.config.ts imports from cf/config
	sv.devDependency('cf', '^1.0.0');
	pm.allowBuilds({
		sv,
		file,
		cwd,
		packageManager,
		packages: ['workerd']
	});

	sv.file('cloudflare.config.ts', (content) => {
		if (!content.trim()) {
			const name = sanitizeName(loadPackageJson(cwd).data.name ?? '', 'wrangler');
			const compatibilityDate = new Date().toISOString().split('T')[0];
			content = dedent`
				import { defineConfig } from 'cf/config';

				export default defineConfig({
					worker: {
						name: '${name}',
						compatibilityDate: '${compatibilityDate}'
					}
				});
			`;
		}

		return transforms.script(({ ast, js }) => {
			const warnManual = (names: string[]) =>
				log.warn(
					`Could not add the ${names
						.map((name) => color.env(name))
						.join(', ')} bindings to ${color.path('cloudflare.config.ts')}. Please add them manually.`
				);

			// configs shared via a re-export can't be augmented safely: `export { default } from
			// './shared.ts'` would end up with a duplicate `default` export, and rewriting
			// `import config from './shared.ts'; export default config` appends bindings that
			// belong to another module. Bail without modifying the file.
			const reExportsDefault = ast.body.some(
				(node) =>
					(node.type === 'ExportNamedDeclaration' &&
						node.specifiers?.some(
							(specifier) =>
								specifier.type === 'ExportSpecifier' &&
								((specifier.exported.type === 'Identifier' &&
									specifier.exported.name === 'default') ||
									(specifier.exported.type === 'Literal' &&
										specifier.exported.value === 'default'))
						)) ||
					(node.type === 'ExportAllDeclaration' &&
						node.exported?.type === 'Identifier' &&
						node.exported.name === 'default')
			);
			const existingDefaultExport = ast.body.find(
				(node): node is AstTypes.ExportDefaultDeclaration =>
					node.type === 'ExportDefaultDeclaration'
			);
			if (reExportsDefault || existingDefaultExport?.declaration.type === 'Identifier') {
				warnManual(Object.keys(opts.bindings));
				return false;
			}

			const { value, isFallback } = js.exports.createDefault(ast, {
				fallback: js.common.parseExpression('defineConfig({})')
			});
			if (isFallback) {
				js.imports.addNamed(ast, { from: 'cf/config', imports: ['defineConfig'] });
			}

			let config: AstTypes.Expression = value;
			if (config.type === 'TSSatisfiesExpression' || config.type === 'TSAsExpression') {
				config = config.expression;
			}
			if (config.type === 'CallExpression') {
				config = js.functions.getArgument(config, { index: 0, fallback: js.object.create({}) });
			}

			/**
			 * Spread elements make an object's contents dynamic — a property can come from
			 * the spread, so synthesizing a fallback (or appending a "missing" binding after
			 * the spread) would shadow the spread's values. Bail instead of rewriting.
			 */
			const resolveObjectProperty = (
				node: AstTypes.ObjectExpression,
				name: string
			): AstTypes.ObjectExpression | undefined => {
				const existing = js.object.findProperty(node, { name });
				if (existing) {
					return existing.value.type === 'ObjectExpression' ? existing.value : undefined;
				}
				if (node.properties.some((property) => property.type === 'SpreadElement')) return undefined;
				return js.object.property(node, { name, fallback: js.object.create({}) });
			};

			const worker =
				config.type === 'ObjectExpression' ? resolveObjectProperty(config, 'worker') : undefined;
			const env = worker ? resolveObjectProperty(worker, 'env') : undefined;

			if (!env) {
				warnManual(Object.keys(opts.bindings));
				return false;
			}

			const hasSpread = env.properties.some((property) => property.type === 'SpreadElement');

			/**
			 * Whether an existing binding value is declared as the requested binding kind
			 * (`bindings.d1()`, `bindings.secret()`, ...). A `bindings.d1({ name: '...' })
			 * call counts too. Anything else is preserved as a conflict instead of being
			 * replaced.
			 */
			const matchesRequestedKind = (
				binding: string,
				value: AstTypes.Expression | AstTypes.Pattern
			): boolean => {
				const method = /^bindings\.(\w+)\(/.exec(binding)?.[1];
				if (!method) return false;
				return (
					value.type === 'CallExpression' &&
					value.callee.type === 'MemberExpression' &&
					!value.callee.computed &&
					value.callee.property.type === 'Identifier' &&
					value.callee.property.name === method
				);
			};

			const missing: Array<[string, string]> = [];
			declared = {};
			for (const [name, binding] of Object.entries(opts.bindings)) {
				const existing = js.object.findProperty(env, { name });
				if (existing) {
					declared[name] = matchesRequestedKind(binding, existing.value);
				} else {
					// a spread can supply the binding too — appending after it would shadow it
					declared[name] = !hasSpread;
					missing.push([name, binding]);
				}
			}

			if (missing.length > 0) {
				if (hasSpread) {
					warnManual(missing.map(([name]) => name));
					return false;
				}

				// the requested binding expressions reference `bindings` — reuse the user's local
				// name when they imported it aliased (`import { bindings as b } from 'cf/config'`),
				// otherwise the rewritten config references an identifier that doesn't exist
				const bindingsLocal =
					js.imports.bindings(ast, { from: 'cf/config', name: 'bindings' })[0]?.local ??
					'bindings';

				for (const [name, binding] of missing) {
					js.object.property(env, {
						name,
						fallback: js.common.parseExpression(
							binding.replace(/^bindings(?=\.)/, bindingsLocal)
						)
					});
				}
				js.imports.addNamed(ast, { from: 'cf/config', imports: ['bindings'] });
			}

			const conflicts = names.filter((name) => !declared[name]);
			if (conflicts.length > 0) {
				log.warn(
					`The ${conflicts
						.map((name) => color.env(name))
						.join(', ')} binding${conflicts.length === 1 ? ' is' : 's are'} already declared with a different binding type in ${color.path('cloudflare.config.ts')} and ${conflicts.length === 1 ? 'was' : 'were'} left untouched.`
				);
			}
		})(content);
	});

	return declared;
}
