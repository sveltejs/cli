import { coerceVersion, color } from '@sveltejs/sv-utils';
import { defineMigration } from '../../index.ts';
import constTags from './tasks/const.ts';

export default defineMigration({
	id: 'const',
	description: 'Migrate from "{@const x = y}" to "{const x = $derived(y)}"',
	setup: ({ pkg, requires, dependencyVersion }) => {
		const svelteVersion = pkg.devDependencies?.svelte ?? pkg.dependencies?.svelte;

		if (!svelteVersion)
			throw new Error(
				`${color.command('svelte')} is not a dependency in package.json - this doesn't look like a Svelte project.\n` +
					`Point to one with ${color.command('--cwd <path>')}, or see ${color.command('sv migrate --help')}.`
			);

		const { major } = coerceVersion(dependencyVersion('svelte')!);
		if (major !== undefined && major < 5) {
			requires('svelte-5');
		}
	},
	collect: ({ tasks }) => {
		tasks.add(constTags, { prerequisite: true });
	}
});
