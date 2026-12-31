import { expect, it } from 'vitest';
import { officialAddons, type OfficialAddonOptions } from '../../index.ts';

it('exposes the option values of official add-ons, keyed by id', () => {
	// partial, like `add()` accepts: unanswered questions fall back to their default
	const drizzle: OfficialAddonOptions['drizzle'] = { database: 'sqlite', docker: false };
	const adapter: OfficialAddonOptions['sveltekit-adapter'] = { adapter: 'node' };

	// @ts-expect-error not a postgres driver
	const wrong: OfficialAddonOptions['drizzle'] = { postgresql: 'libsql' };

	expect([drizzle.database, adapter.adapter, wrong]).toBeTruthy();
	expect(officialAddons.drizzle.options.database.default).toBe('sqlite');
});

it('locks disabled multiselect options in the default, like clack `initialValues`', () => {
	// the engine only merges disabled options into provided values when they are
	// part of the default, so a disabled option missing from the default would be
	// silently unlockable (e.g. installable via a flag but not by the prompt)
	for (const addon of Object.values(officialAddons)) {
		for (const question of Object.values(addon.options)) {
			if (question.type !== 'multiselect') continue;
			for (const option of question.options) {
				if (!option.disabled) continue;
				expect(
					question.default,
					`'${addon.id}': disabled option '${String(option.value)}' must be part of the default`
				).toContain(option.value);
			}
		}
	}
});
