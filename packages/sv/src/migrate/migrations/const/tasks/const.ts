import path from 'node:path';
import { defineMigrationTask } from '../../../index.ts';
import { migrateSvelteFiles } from '../../svelte.ts';
import { migrateConstTags } from './const/migrate.ts';
import { loadRunesOption } from './const/runes-option.ts';

/** Declaration tags were added in 5.56. */
const SVELTE_MIN_VERSION = '^5.56.0';

export default defineMigrationTask({
	id: 'const',
	deferWrites: true,
	description: 'Migrate from "{@const x = y}" to "{const x = $derived(y)}"',
	run: async (options) => {
		const runes = await loadRunesOption(options.cwd);
		migrateSvelteFiles(options, '{@const', SVELTE_MIN_VERSION, (content, filename) => {
			// the compiler gets absolute paths with forward slashes from Vite
			const code = migrateConstTags(content, runes(filename.split(path.sep).join('/')));
			return { code, migrated: code !== false };
		});
	}
});
