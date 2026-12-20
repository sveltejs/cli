import { defineMigrationTask } from '../../../index.ts';
import { migrateSvelteFiles } from '../../svelte.ts';
import { migrateClassDirectives } from './class/migrate.ts';

export default defineMigrationTask({
	id: 'class',
	deferWrites: true,
	description: 'Migrate from "class:" directives to the "class" attribute',
	run: (options) => {
		migrateSvelteFiles(options, 'class:', '^5.16.3', migrateClassDirectives);
	}
});
