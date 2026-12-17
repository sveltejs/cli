import { log } from '@clack/prompts';
import {
	coerceVersion,
	color,
	isRangeWithin,
	isVersionUnsupportedBelow,
	loadPackageJson,
	minVersion
} from '@sveltejs/sv-utils';
import type { PackageJSON } from '../../core/common.ts';
import { defineMigration, type Task, type TaskRunOptions } from '../index.ts';

/** A single-task migration for syntax introduced in Svelte 5. */
export function defineSvelteMigration(task: Task) {
	return defineMigration({
		id: task.id,
		description: task.description,
		setup: ({ pkg, requires }) => {
			const svelteVersion = pkg.devDependencies?.svelte ?? pkg.dependencies?.svelte;

			if (!svelteVersion)
				throw new Error(
					`${color.command('svelte')} is not a dependency in package.json - this doesn't look like a Svelte project.\n` +
						`Point to one with ${color.command('--cwd <path>')}, or see ${color.command('sv migrate --help')}.`
				);

			const { major } = coerceVersion(svelteVersion);
			if (major && major < 5) {
				requires('svelte-5');
			}
		},
		collect: ({ tasks }) => {
			tasks.add(task, { prerequisite: true });
		}
	});
}

export function ensureSvelteVersion(
	{ sv, cwd, dependencyVersion }: TaskRunOptions,
	minimum: string
) {
	const pkg: PackageJSON = loadPackageJson(cwd).data;
	const svelteVersion = dependencyVersion('svelte');
	if (svelteVersion && isVersionUnsupportedBelow(svelteVersion, minimum)) {
		if (pkg.dependencies?.svelte) sv.dependency('svelte', minimum);
		else sv.devDependency('svelte', minimum);
	}

	// Libraries may support a wider range than they use for development.
	const peer = pkg.peerDependencies?.svelte;
	const version = minVersion(minimum);
	if (peer && !isRangeWithin(peer, `>=${version}`)) {
		log.warn(
			`Review peerDependencies.svelte in package.json: migrated components require Svelte ${version} or newer.`
		);
	}
}
