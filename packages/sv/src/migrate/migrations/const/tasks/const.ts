import path from 'node:path';
import { defineMigrationTask } from '../../../index.ts';
import { ensureSvelteVersion } from '../../svelte.ts';
import { migrateConstTags } from './const/migrate.ts';
import { loadRunesOption } from './const/runes-option.ts';

/** Declaration tags were added in 5.56. */
const SVELTE_MIN_VERSION = '^5.56.0';

export default defineMigrationTask({
	id: 'const',
	description: 'Migrate from "{@const x = y}" to "{const x = $derived(y)}"',
	run: async (options) => {
		const { sv, cwd } = options;
		const runes = await loadRunesOption(cwd);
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

		if (migrated) ensureSvelteVersion(options, SVELTE_MIN_VERSION);
	}
});
