import path from 'node:path';
import { log } from '@clack/prompts';
import {
	color,
	isRangeWithin,
	isVersionUnsupportedBelow,
	loadPackageJson,
	minVersion,
	Walker,
	type AgentName,
	type AstTypes,
	type SvelteAst
} from '@sveltejs/sv-utils';
import * as find from 'empathic/find';
import { readCatalog } from '../../core/catalogs.ts';
import type { PackageJSON } from '../../core/common.ts';
import { detectPackageManager } from '../../core/package-manager.ts';
import { findWorkspaceRoot } from '../../core/workspace.ts';
import {
	defineMigration,
	type MigrationSetupOptions,
	type Task,
	type TaskRunOptions
} from '../index.ts';

/** A single-task migration for syntax introduced in Svelte 5. */
export function defineSvelteMigration(task: Task) {
	return defineMigration({
		id: task.id,
		description: task.description,
		setup: async (options) => {
			const svelteVersion = await getSvelteVersion(options);

			if (!svelteVersion)
				throw new Error(
					`${color.command('svelte')} is not a dependency in package.json - this doesn't look like a Svelte project.\n` +
						`Point to one with ${color.command('--cwd <path>')}, or see ${color.command('sv migrate --help')}.`
				);

			if (isSvelteBelow(svelteVersion, '5')) {
				options.requires('svelte-5');
			}
		},
		collect: ({ tasks }) => {
			tasks.add(task, { prerequisite: true });
		}
	});
}

export async function getSvelteVersion({ cwd, pkg, dependencyVersion }: MigrationSetupOptions) {
	return dependencyVersion('svelte') ?? sveltePeerRange(pkg, cwd, await detectPackageManager(cwd));
}

/** Check the full peer range independently of the version used for development. */
function sveltePeerRange(pkg: PackageJSON, cwd: string, packageManager: AgentName) {
	return resolveRange(cwd, packageManager, 'svelte', pkg.peerDependencies?.svelte);
}

/** Unlike dependencyVersion, keep the full range and any workspace: prefix. */
export function resolveRange(
	cwd: string,
	packageManager: AgentName,
	name: string,
	range: string | undefined
) {
	if (!range?.startsWith('catalog:')) return range;
	const root = findWorkspaceRoot(cwd, packageManager);
	return readCatalog(cwd, root, packageManager).get(name, range).range;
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
	{ sv, cwd, dependencyVersion, packageManager }: TaskRunOptions,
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
		log.warn(`Skipped nested package ${dir}. Run the migration separately in that directory.`);
	}
	if (!migrated) return;

	const pkg: PackageJSON = loadPackageJson(cwd).data;
	const local = pkg.dependencies?.svelte ?? pkg.devDependencies?.svelte;
	const svelteVersion = dependencyVersion('svelte');
	const version = minVersion(minimum);
	if (svelteVersion) {
		const unsupported = isSvelteBelow(svelteVersion, minimum);
		if (!local && unsupported !== false) {
			log.warn(
				`Check the Svelte dependency inherited from the workspace ("${svelteVersion}"). Migrated components require Svelte ${version} or newer.`
			);
		} else if (unsupported === undefined || (unsupported && local?.startsWith('workspace:'))) {
			log.warn(
				`Could not determine or update the Svelte version from "${local ?? svelteVersion}". Check that your project uses Svelte ${version} or newer.`
			);
		} else if (unsupported) {
			if (pkg.dependencies?.svelte) sv.dependency('svelte', minimum);
			else sv.devDependency('svelte', minimum);
		}
	}

	const peer = sveltePeerRange(pkg, cwd, packageManager);
	if (peer && !isRangeWithin(peer, `>=${version}`)) {
		log.warn(
			`Review peerDependencies.svelte in package.json: migrated components require Svelte ${version} or newer.`
		);
	}
}

const RUNES = new Set([
	'$state',
	'$derived',
	'$props',
	'$bindable',
	'$effect',
	'$inspect',
	'$host'
]);

/** Whether the compiler would infer runes mode, which it does for components that use runes. */
export function usesRunes(ast: SvelteAst.Root): boolean {
	let found = false;

	Walker.walk(ast as unknown as AstTypes.Node, null, {
		CallExpression(node, { next, stop }) {
			// `$state(...)` or `$derived.by(...)`. Anything else, like `$state.count`, is a store
			const callee = node.callee.type === 'MemberExpression' ? node.callee.object : node.callee;

			if (callee.type === 'Identifier' && RUNES.has(callee.name)) {
				found = true;
				stop();
			} else {
				next();
			}
		}
	});

	return found;
}
