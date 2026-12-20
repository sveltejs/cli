import { color, js, minVersion, svelteConfig, type AstTypes } from '@sveltejs/sv-utils';
import { defineMigration } from '../../index.ts';
import packageJson, { type Library } from './tasks/package-json.ts';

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

function checkPreprocess(cwd: string) {
	let config;
	try {
		config = svelteConfig.read(cwd);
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
	setup: ({ cwd, pkg }) => {
		const { devDependencies, dependencies, peerDependencies }: Library = pkg;
		if (!devDependencies?.['@sveltejs/package'] && !dependencies?.['@sveltejs/package']) {
			throw new Error(
				`${color.command('@sveltejs/package')} is not a dependency in package.json. ` +
					`Point to a library with ${color.command('--cwd <path>')}.`
			);
		}

		const svelte = devDependencies?.svelte ?? dependencies?.svelte ?? peerDependencies?.svelte;
		if (!svelte || !usesSvelte5(svelte)) {
			throw new Error(
				`@sveltejs/package 4 requires Svelte 5. Upgrade to Svelte 5 first with ${color.command('sv migrate svelte-5')}.`
			);
		}

		checkPreprocess(cwd);
	},
	collect: ({ tasks }) => {
		tasks.add(packageJson, { prerequisite: true });
	}
});
