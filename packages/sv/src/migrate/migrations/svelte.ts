import { log } from '@clack/prompts';
import {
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

			if (isSvelteBelow(svelteVersion, '5')) {
				requires('svelte-5');
			}
		},
		collect: ({ tasks }) => {
			tasks.add(task, { prerequisite: true });
		}
	});
}

function isSvelteBelow(range: string, minimum: string) {
	// A catalog name like `catalog:svelte5` isn't a version, even if it contains digits.
	if (range.startsWith('catalog:')) return undefined;
	return isVersionUnsupportedBelow(range, minimum);
}

export function ensureSvelteVersion(
	{ sv, cwd, dependencyVersion }: TaskRunOptions,
	minimum: string
) {
	const pkg: PackageJSON = loadPackageJson(cwd).data;
	const svelteVersion = dependencyVersion('svelte');
	const version = minVersion(minimum);
	if (svelteVersion) {
		const unsupported = isSvelteBelow(svelteVersion, minimum);
		if (unsupported === undefined) {
			log.warn(
				`Could not determine the Svelte version from "${svelteVersion}". Check that your project uses Svelte ${version} or newer.`
			);
		} else if (unsupported) {
			if (pkg.dependencies?.svelte) sv.dependency('svelte', minimum);
			else sv.devDependency('svelte', minimum);
		}
	}

	// Libraries may support a wider range than they use for development.
	const peer = pkg.peerDependencies?.svelte;
	if (peer && !isRangeWithin(peer, `>=${version}`)) {
		log.warn(
			`Review peerDependencies.svelte in package.json: migrated components require Svelte ${version} or newer.`
		);
	}
}
