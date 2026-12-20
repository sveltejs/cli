import { isVersionUnsupportedBelow, loadPackageJson } from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';

const REQUIRED_PEERS = {
	vite: '^8.4.0',
	'@sveltejs/vite-plugin-svelte': '^7.0.0',
	svelte: '^5.57.2'
};

const KIT3_MIN_VERSIONS = {
	...REQUIRED_PEERS,
	'@sveltejs/package': '^3.0.0',
	'svelte-check': '^4.7.5',
	typescript: '^6.0.0'
};

const ADAPTERS: Record<string, string | undefined> = {
	'@sveltejs/adapter-auto': '^8.0.0',
	'@sveltejs/adapter-cloudflare': '^8.0.0',
	'@sveltejs/adapter-netlify': '^7.0.0',
	'@sveltejs/adapter-node': '^6.0.0',
	'@sveltejs/adapter-static': '^4.0.0',
	'@sveltejs/adapter-vercel': '^7.0.0'
};

export default defineMigrationTask({
	id: 'package-json',
	description: 'Update package.json to be compatible with SvelteKit 3.0',
	run: ({ sv, cwd, dependencyVersion }) => {
		sv.devDependency('@sveltejs/kit', '^3.0.0');

		const { data: pkg } = loadPackageJson(cwd);
		const dependencies = { ...pkg.devDependencies, ...pkg.dependencies };
		for (const [name, range] of Object.entries(KIT3_MIN_VERSIONS)) {
			// Kit's peers may be provided by the workspace root. Override outdated ones
			// locally, but don't pull unrelated tooling into this package.
			if (!dependencies[name] && !(name in REQUIRED_PEERS)) continue;
			const current = dependencyVersion(name);
			if (current && isVersionUnsupportedBelow(current, range)) {
				if (pkg.dependencies?.[name]) sv.dependency(name, range);
				else sv.devDependency(name, range);
			}
		}

		// Adapters track Kit's major, so installed adapters must move to their compatible major too.
		for (const name of Object.keys(dependencies)) {
			if (ADAPTERS[name]) sv.devDependency(name, ADAPTERS[name]);
		}
	}
});
