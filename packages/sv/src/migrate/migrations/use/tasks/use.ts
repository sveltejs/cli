import { isRangeWithin, loadPackageJson } from '@sveltejs/sv-utils';
import type { PackageJSON } from '../../../../core/common.ts';
import { upgradeDependencies } from '../../../dependencies.ts';
import { defineMigrationTask, type TaskRunOptions } from '../../../index.ts';
import { migrateSvelteFiles, resolveRange } from '../../svelte.ts';
import { migrateUseDirectives } from './use/migrate.ts';

export default defineMigrationTask({
	id: 'use',
	deferWrites: true,
	description: 'Migrate from "use:" directives to "{@attach ...}" tags',
	run: (options) => {
		// Only check or update Kit if we actually migrate its enhance action.
		let supported: boolean | undefined;
		const canUseEnhance = () => (supported ??= ensureEnhance(options));
		// fromAction was added in 5.32, after attachments themselves.
		migrateSvelteFiles(options, 'use:', '^5.32.0', (content) =>
			migrateUseDirectives(content, canUseEnhance)
		);
	}
});

function ensureEnhance(options: TaskRunOptions) {
	const { cwd, packageManager, dependencyVersion } = options;
	const kit = '@sveltejs/kit';
	const version = dependencyVersion(kit);
	if (!version) return false;

	// A library may support older Kit versions than the one used for development.
	const { data: pkg } = loadPackageJson(cwd);
	const { peerDependencies }: PackageJSON = pkg;
	const peer = resolveRange(cwd, packageManager, kit, peerDependencies?.[kit]);
	if (peer && !isRangeWithin(peer, '>=3.7.0')) return false;
	if (isRangeWithin(version, '>=3.7.0')) return true;

	// Don't force a major upgrade or replace a workspace dependency. Older Kit
	// versions still work with the generic action adapter.
	if (!isRangeWithin(version, '^3.0.0')) return false;
	const local = pkg.dependencies?.[kit] ?? pkg.devDependencies?.[kit];
	const range = resolveRange(cwd, packageManager, kit, local);
	if (!range || range.startsWith('workspace:')) return false;
	upgradeDependencies(options, pkg, { [kit]: '^3.7.0' });
	return true;
}
