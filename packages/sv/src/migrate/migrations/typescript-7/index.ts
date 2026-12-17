import { coerceVersion, color, loadPackageJson } from '@sveltejs/sv-utils';
import { defineMigration } from '../../index.ts';
import addTypes from './tasks/add-types.ts';
import packageJson from './tasks/package-json.ts';
import tsconfig from './tasks/tsconfig.ts';

export default defineMigration({
	id: 'typescript-7',
	description: 'Migrate a Svelte/SvelteKit project to TypeScript 7.1 with content mappers',
	setup: ({ pkg, requires }) => {
		const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
		if (!dependencies.svelte && !dependencies['@sveltejs/kit']) {
			throw new Error(
				`${color.command('svelte')} is not a dependency in package.json - this doesn't look like a Svelte project.\n` +
					`Point to one with ${color.command('--cwd <path>')}, or see ${color.command('sv migrate --help')}.`
			);
		}

		if (dependencies.svelte) {
			const svelteVersion = coerceVersion(dependencies.svelte);
			if (svelteVersion.major && svelteVersion.major < 5) {
				requires('svelte-5');
			}
		}

		if (dependencies['@sveltejs/kit']) {
			const kitVersion = coerceVersion(dependencies['@sveltejs/kit']);
			if (kitVersion.major && kitVersion.major < 3) {
				requires('sveltekit-3');
			}
		}
	},
	collect: ({ cwd, tasks }) => {
		tasks.add(packageJson, { prerequisite: true });
		tasks.add(tsconfig, { prerequisite: true });

		let isKit = false;
		try {
			const { data: pkg } = loadPackageJson(cwd);
			isKit = Boolean(
				pkg.devDependencies?.['@sveltejs/kit'] || pkg.dependencies?.['@sveltejs/kit']
			);
		} catch {
			// ignore when package.json cannot be read
		}

		if (isKit) {
			tasks.add(addTypes, { prerequisite: true });
		}
	}
});
