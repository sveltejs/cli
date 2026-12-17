import { defineMigrationTask } from '../../../index.ts';
import { ensureSvelteVersion } from '../../svelte.ts';
import { migrateClassDirectives } from './class/migrate.ts';

export default defineMigrationTask({
	id: 'class',
	description: 'Migrate from "class:" directives to the "class" attribute',
	run: (options) => {
		let migrated = false;

		options.sv.files(
			{
				include: '**/*.svelte',
				where: (content) => content.includes('class:')
			},
			(content) => {
				const result = migrateClassDirectives(content);
				if (result.migrated) migrated = true;
				return result.code;
			}
		);

		if (migrated) ensureSvelteVersion(options, '^5.16.3');
	}
});
