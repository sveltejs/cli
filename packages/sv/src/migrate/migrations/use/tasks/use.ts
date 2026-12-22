import { defineMigrationTask } from '../../../index.ts';
import { migrateSvelteFiles } from '../../svelte.ts';
import { migrateUseDirectives } from './use/migrate.ts';

export default defineMigrationTask({
	id: 'use',
	deferWrites: true,
	description: 'Migrate from "use:" directives to "{@attach ...}" tags',
	run: (options) => {
		// fromAction was added in 5.32, after attachments themselves.
		migrateSvelteFiles(options, 'use:', '^5.32.0', migrateUseDirectives);
	}
});
