import {
	coerceVersion,
	color,
	isVersionUnsupportedBelow,
	loadPackageJson
} from '@sveltejs/sv-utils';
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
	const svelteVersion = dependencyVersion('svelte');
	if (svelteVersion && isVersionUnsupportedBelow(svelteVersion, minimum)) {
		const { data: pkg } = loadPackageJson(cwd);
		if (pkg.dependencies?.svelte) sv.dependency('svelte', minimum);
		else sv.devDependency('svelte', minimum);
	}
}
