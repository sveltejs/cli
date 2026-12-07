import { color } from '@sveltejs/sv-utils';
import { defineMigration } from '../../index.ts';
import addTypes from './tasks/add-types.ts';

export default defineMigration({
	id: 'add-types',
	description: 'Add explicit TypeScript and JSDoc type annotations to SvelteKit files',
	setup: ({ pkg }) => {
		const kitPackageName = '@sveltejs/kit';

		if (!pkg.devDependencies?.[kitPackageName] && !pkg.dependencies?.[kitPackageName])
			throw new Error(
				`${color.command(kitPackageName)} is not a dependency in package.json - this doesn't look like a SvelteKit project.\n` +
					`Point to one with ${color.command('--cwd <path>')}, or see ${color.command('sv migrate --help')}.`
			);
	},
	collect: ({ tasks }) => {
		tasks.add(addTypes, { prerequisite: true });
	}
});
