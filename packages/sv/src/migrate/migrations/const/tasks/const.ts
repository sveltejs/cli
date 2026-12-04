import path from 'node:path';
import { isVersionUnsupportedBelow, loadPackageJson } from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';
import { migrateConstTags } from './const/migrate.ts';
import { readRunesOption } from './const/runes-option.ts';

/** Declaration tags were added in 5.56. */
const SVELTE_MIN_VERSION = '^5.56.0';

export default defineMigrationTask({
	id: 'const',
	description: 'Migrate from "{@const x = y}" to "{const x = $derived(y)}"',
	run: ({ sv, cwd, dependencyVersion }) => {
		const runes = readRunesOption(cwd);
		let migrated = false;

		sv.files(
			{
				include: '**/*.svelte',
				where: (content) => content.includes('{@const')
			},
			(content, file) => {
				// the compiler gets absolute paths with forward slashes from Vite
				const filename = path.resolve(cwd, file).split(path.sep).join('/');
				const result = migrateConstTags(content, runes(filename));

				if (result !== false) migrated = true;
				return result;
			}
		);

		const svelteVersion = dependencyVersion('svelte');
		if (migrated && svelteVersion && isVersionUnsupportedBelow(svelteVersion, SVELTE_MIN_VERSION)) {
			const { data: pkg } = loadPackageJson(cwd);
			if (pkg.dependencies?.svelte) sv.dependency('svelte', SVELTE_MIN_VERSION);
			else sv.devDependency('svelte', SVELTE_MIN_VERSION);
		}
	}
});
