import {
	color,
	isVersionUnsupportedBelow,
	js,
	loadFile,
	minVersion,
	parse,
	svelteConfig,
	type AstTypes
} from '@sveltejs/sv-utils';
import { findTypeConfig } from '../../../core/workspace.ts';
import { isKitProject } from '../../dependencies.ts';
import { defineMigration } from '../../index.ts';
import { getSvelteVersion } from '../svelte.ts';
import { KIT_MIN_VERSION } from '../typescript-7/tasks/package-json.ts';
import { configsNeedingMapper } from '../typescript-7/tasks/tsconfig.ts';
import packageJson from './tasks/package-json.ts';

function usesSvelte5(range: string): boolean {
	try {
		return minVersion(range).startsWith('5.');
	} catch {
		// Tags and unresolved workspace versions don't guarantee Svelte 5.
		return false;
	}
}

function autoProcessesTypeScript(call: AstTypes.CallExpression): boolean {
	// sveltePreprocess() includes TypeScript by default. Don't guess about dynamic options.
	const options = call.arguments[0];
	if (!options) return true;
	if (options.type !== 'ObjectExpression') return false;
	if (options.properties.some((p) => p.type === 'SpreadElement' || p.computed)) return false;

	const ts = js.object.findProperty(options, { name: 'typescript' })?.value;
	return !ts || ts.type === 'ObjectExpression' || (ts.type === 'Literal' && ts.value === true);
}

// svelteConfig.read handles svelte.config and sveltekit(), but the packager also
// reads inline options from the standalone Svelte Vite plugin.
function standaloneConfig(cwd: string) {
	for (const ext of ['js', 'mjs', 'ts', 'cjs', 'mts', 'cts']) {
		const path = `vite.config.${ext}`;
		const source = loadFile(cwd, path);
		if (!source) continue;
		let ast;
		try {
			({ ast } = parse.script(source));
		} catch {
			// An unparseable Vite config shouldn't hide a static svelte.config.
			return;
		}
		const binding = js.imports
			.bindings(ast, { from: '@sveltejs/vite-plugin-svelte', name: 'svelte' })
			.find((b) => !b.isType);
		if (!binding) return;
		const vite = js.vite.getConfig(ast);
		if (vite.type !== 'ObjectExpression') return;
		const plugins = js.vite.configProperty(ast, vite, {
			name: 'plugins',
			fallback: js.array.create()
		});
		if (plugins?.type !== 'ArrayExpression') return;
		for (const plugin of plugins.elements) {
			if (
				plugin?.type !== 'CallExpression' ||
				plugin.callee.type !== 'Identifier' ||
				plugin.callee.name !== binding.local
			)
				continue;
			const config = plugin.arguments[0];
			if (
				config?.type === 'ObjectExpression' &&
				js.object.findProperty(config, { name: 'preprocess' })
			) {
				return { ast, config, location: { path } };
			}
		}
		return;
	}
}

function checkPreprocess(cwd: string) {
	let config;
	try {
		config = standaloneConfig(cwd) ?? svelteConfig.read(cwd);
	} catch {
		// Don't execute dynamic configs to determine which preprocessors are enabled.
		return;
	}
	if (!config) return;

	const preprocess = js.object.findProperty(config.config, { name: 'preprocess' })?.value;
	if (!preprocess) return;
	const bindings = js.imports.bindings(config.ast, { from: 'svelte-preprocess' });
	const entries = preprocess.type === 'ArrayExpression' ? preprocess.elements : [preprocess];
	for (const entry of entries) {
		if (entry?.type !== 'CallExpression' || entry.callee.type !== 'Identifier') continue;
		const name = entry.callee.name;
		const binding = bindings.find((b) => !b.isType && b.local === name);
		if (!binding) continue;

		let fix;
		if (binding.imported === 'typescript') {
			fix = `Remove ${name}()`;
		} else if (binding.imported === 'default' || binding.imported === 'sveltePreprocess') {
			if (!autoProcessesTypeScript(entry)) continue;
			fix = `Set typescript: false in ${name}()`;
		} else continue;

		throw new Error(
			`${config.location.path} uses svelte-preprocess to transpile TypeScript. ` +
				`${fix} before migrating to @sveltejs/package 4. ` +
				`If you need script preprocessing, use ${color.command('vitePreprocess({ script: true })')} from @sveltejs/vite-plugin-svelte instead.`
		);
	}
}

export default defineMigration({
	id: 'package-4',
	changelog: 'https://svelte.dev/docs/kit/packaging#Migrating-from-version-3-to-4',
	description: 'Migrate a library to @sveltejs/package 4',
	setup: async (options) => {
		const { cwd, pkg, dependencyVersion, requires } = options;
		const deps = { ...pkg.devDependencies, ...pkg.dependencies };
		if (!deps['@sveltejs/package']) {
			throw new Error(
				`${color.command('@sveltejs/package')} is not a dependency in package.json. ` +
					`Point to a library with ${color.command('--cwd <path>')}.`
			);
		}

		const svelte = await getSvelteVersion(options);
		if (!svelte || !usesSvelte5(svelte)) {
			throw new Error(
				`@sveltejs/package 4 requires Svelte 5. Upgrade to Svelte 5 first with ${color.command('sv migrate svelte-5')}.`
			);
		}

		checkPreprocess(cwd);

		// Even the --no-types library template runs svelte-kit sync before packaging.
		const kit = isKitProject(cwd, pkg) && dependencyVersion('@sveltejs/kit');
		// A shared TypeScript upgrade doesn't configure the mapper for this library's svelte-check.
		const checks =
			deps['svelte-check'] ||
			Object.values(pkg.scripts ?? {}).some((script) =>
				/\b(?:svelte-check|sv\s+check)\b/.test(script)
			);
		const needsMapper =
			checks &&
			(!dependencyVersion('@sveltejs/ts-content-mapper') ||
				configsNeedingMapper(findTypeConfig(cwd)).length > 0);
		if ((kit && isVersionUnsupportedBelow(kit, KIT_MIN_VERSION)) || needsMapper) {
			if (!deps.svelte && !kit) {
				throw new Error(
					`Add Svelte 5 as a devDependency and run ${color.command('sv migrate typescript-7')} to configure svelte-check first.`
				);
			}
			requires('typescript-7');
		}
	},
	collect: ({ tasks }) => {
		tasks.add(packageJson, { prerequisite: true });
	}
});
