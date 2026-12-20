import { coerceVersion, color, loadPackageJson } from '@sveltejs/sv-utils';
import { isKitProject } from '../../dependencies.ts';
import { defineMigration } from '../../index.ts';
import addTypes from './tasks/add-types.ts';
import packageJson from './tasks/package-json.ts';
import tsconfig from './tasks/tsconfig.ts';

export default defineMigration({
	id: 'typescript-7',
	description: 'Migrate a Svelte/SvelteKit project to TypeScript 7.1 with content mappers',
	setup: ({ cwd, pkg, dependencyVersion, requires }) => {
		const kit = isKitProject(cwd, pkg) && dependencyVersion('@sveltejs/kit');
		if (!pkg.devDependencies?.svelte && !pkg.dependencies?.svelte && !kit) {
			throw new Error(
				`${color.command('svelte')} is not a dependency in package.json - this doesn't look like a Svelte project.\n` +
					`Point to one with ${color.command('--cwd <path>')}, or see ${color.command('sv migrate --help')}.`
			);
		}

		const svelte = dependencyVersion('svelte');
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
		tasks.add(packageJson, { prerequisite: true });
		tasks.add(tsconfig, { prerequisite: true });
		if (isKitProject(cwd, pkg)) {
			tasks.add(addTypes, { prerequisite: true });
		}
	}
});
