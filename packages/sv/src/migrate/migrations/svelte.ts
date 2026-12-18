import path from 'node:path';
import { log } from '@clack/prompts';
import {
	color,
	isRangeWithin,
	isVersionUnsupportedBelow,
	loadPackageJson,
	minVersion
} from '@sveltejs/sv-utils';
import * as find from 'empathic/find';
import type { PackageJSON } from '../../core/common.ts';
import { defineMigration, type Task, type TaskRunOptions } from '../index.ts';

/** A single-task migration for syntax introduced in Svelte 5. */
export function defineSvelteMigration(task: Task) {
	return defineMigration({
		id: task.id,
		description: task.description,
		setup: ({ pkg, requires }) => {
			const svelteVersion = pkg.dependencies?.svelte ?? pkg.devDependencies?.svelte;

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
	// Don't coerce digits in paths, catalog names or patch URLs into versions.
	try {
		return isVersionUnsupportedBelow(minVersion(range), minimum);
	} catch {
		return undefined;
	}
}

/** Only migrate components governed by the package.json and config we're checking. */
export function migrateSvelteFiles(
	{ sv, cwd }: TaskRunOptions,
	marker: string,
	minimum: string,
	migrate: (content: string, filename: string) => { code: string | false; migrated: boolean }
) {
	const skipped = new Set<string>();
	let migrated = false;
	sv.files(
		{ include: '**/*.svelte', where: (content) => content.includes(marker) },
		(content, file) => {
			const filename = path.resolve(cwd, file);
			const manifest = find.up('package.json', { cwd: path.dirname(filename), last: cwd });
			if (manifest && path.dirname(manifest) !== cwd) {
				skipped.add(path.dirname(manifest));
				return false;
			}

			const result = migrate(content, filename);
			if (result.migrated) migrated = true;
			return result.code;
		}
	);

	for (const dir of skipped) {
		log.warn(`Skipped nested package ${dir}. Run the migration separately with --cwd "${dir}".`);
	}
	if (!migrated) return;

	const pkg: PackageJSON = loadPackageJson(cwd).data;
	const svelteVersion = pkg.dependencies?.svelte ?? pkg.devDependencies?.svelte;
	const version = minVersion(minimum);
	if (svelteVersion) {
		const unsupported = isSvelteBelow(svelteVersion, minimum);
		// An explicit workspace range can establish the prerequisite, but must not
		// be replaced with a registry dependency.
		if (unsupported === undefined || (unsupported && svelteVersion.startsWith('workspace:'))) {
			log.warn(
				`Could not determine or update the Svelte version from "${svelteVersion}". Check that your project uses Svelte ${version} or newer.`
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
