import { expect, test } from 'vitest';
import { getMigrationTaskCount, resetMigrationTaskCount } from '../../migration-task.ts';
import { migrateClassDirectives } from './tasks/class/migrate.ts';

test('a spread alone requires manual work, not a dependency update or duplicate comments', () => {
	resetMigrationTaskCount();
	const input = '<div {...props} class:active class:disabled></div>';
	const { code, migrated } = migrateClassDirectives(input);
	expect(migrated).toBe(false);
	expect(code).toContain(input);
	expect(getMigrationTaskCount()).toBe(1);

	if (code) {
		expect(migrateClassDirectives(code).code).toBe(false);
		expect(getMigrationTaskCount()).toBe(1);
	}
});
