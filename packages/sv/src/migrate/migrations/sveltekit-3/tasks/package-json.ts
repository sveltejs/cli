import { loadPackageJson } from '@sveltejs/sv-utils';
import { upgradeDependencies } from '../../../dependencies.ts';
import { defineMigrationTask } from '../../../index.ts';

const KIT3_MIN_VERSIONS = {
	vite: '^8.4.0',
	'@sveltejs/vite-plugin-svelte': '^7.0.0',
	svelte: '^5.57.2',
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
	run: (options) => {
		const { sv, cwd } = options;
		const { data: pkg } = loadPackageJson(cwd);
		if (pkg.dependencies?.['@sveltejs/kit']) sv.dependency('@sveltejs/kit', '^3.0.0');
		else sv.devDependency('@sveltejs/kit', '^3.0.0');

		upgradeDependencies(options, pkg, KIT3_MIN_VERSIONS);

		// Adapters track Kit's major, so installed adapters must move to their compatible major too.
		const dependencies = { ...pkg.devDependencies, ...pkg.dependencies };
		for (const name of Object.keys(dependencies)) {
			const range = ADAPTERS[name];
			if (!range) continue;
			if (pkg.dependencies?.[name]) sv.dependency(name, range);
			else sv.devDependency(name, range);
		}
	}
});
