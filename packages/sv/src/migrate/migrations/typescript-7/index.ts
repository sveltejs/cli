import { coerceVersion, color, loadPackageJson } from '@sveltejs/sv-utils';
import { defineMigration } from '../../index.ts';
import addTypes from './tasks/add-types.ts';
import { createPackageJsonTasks, NATIVE_TS_PACKAGES } from './tasks/package-json.ts';
import tsconfig from './tasks/tsconfig.ts';

export default defineMigration({
	id: 'typescript-7',
	description: 'Migrate a Svelte/SvelteKit project to TypeScript 7.1 with content mappers',
	setup: ({ pkg, dependencyVersion, requires }) => {
		const dependencies = { ...pkg.devDependencies, ...pkg.dependencies };
		if (!dependencies.svelte && !dependencies['@sveltejs/kit']) {
			throw new Error(
				`${color.command('svelte')} is not a dependency in package.json - this doesn't look like a Svelte project.\n` +
					`Point to one with ${color.command('--cwd <path>')}, or see ${color.command('sv migrate --help')}.`
			);
		}

		const svelte = dependencies.svelte && dependencyVersion('svelte');
		const kit = dependencies['@sveltejs/kit'] && dependencyVersion('@sveltejs/kit');
		if (svelte) {
			const svelteVersion = coerceVersion(svelte);
			if (svelteVersion.major !== undefined && svelteVersion.major < 5) {
				requires('svelte-5');
			}
		}

		if (kit) {
			const kitVersion = coerceVersion(kit);
			if (kitVersion.major !== undefined && kitVersion.major < 3) {
				requires('sveltekit-3');
			}
		}
	},
	collect: ({ cwd, tasks }) => {
		const { data: pkg } = loadPackageJson(cwd);
		const dependencies = { ...pkg.devDependencies, ...pkg.dependencies };
		const { packageJson, removeNative } = createPackageJsonTasks();
		tasks.add(packageJson, { prerequisite: true });
		if (NATIVE_TS_PACKAGES.some((name) => dependencies[name])) {
			tasks.add(removeNative, { prerequisite: true });
		}
		tasks.add(tsconfig, { prerequisite: true });
		if (dependencies['@sveltejs/kit']) {
			tasks.add(addTypes, { prerequisite: true });
		}
	}
});
