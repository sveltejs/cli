import fs from 'node:fs';
import path from 'node:path';
import { isVersionUnsupportedBelow, loadFile, minVersion, parse } from '@sveltejs/sv-utils';
import * as walk from 'empathic/walk';
import { findWorkspaceRoot } from '../core/workspace.ts';
import type { MigrationCollectOptions, Task } from './index.ts';

// `parse.yaml` exposes a YAML document. Use the original scalar spans rather than
// reprinting the file: minimizeDiff can otherwise mix two indentation styles.
type Scalar = {
	value: unknown;
	source: string;
	type: string;
	range: [number, number, number];
	anchor?: string;
};
type CatalogMap = {
	anchor?: string;
	get(key: string): unknown;
	get(key: string, keepScalar: true): Scalar | undefined;
};
type Catalogs = CatalogMap & {
	items: Array<{ key: Scalar; value: CatalogMap }>;
};

type Catalog = {
	file: string;
	source: string;
	generateCode(): string;
	lookup(name: string, key: string): { range: string; set(value: string): void } | undefined;
};

function readCatalogs(cwd: string): Catalog[] {
	const root = findWorkspaceRoot(path.resolve(cwd));
	const manifest = parse.json(loadFile(root, 'package.json'));
	const pkg = manifest.data;
	const exists = (name: string) => fs.existsSync(path.join(root, name));
	const declared = pkg.packageManager?.split('@')[0] ?? pkg.devEngines?.packageManager?.name;
	// Yarn merges catalog entries from the project root down to the current directory.
	// Look up each dependency nearest-first so each edit targets its defining file.
	const yarnDirs = walk
		.up(path.resolve(cwd), { last: root })
		.filter((dir) => fs.existsSync(path.join(dir, '.yarnrc.yml')));
	// Bun only reads top-level catalogs if none are defined under workspaces.
	const bun = pkg.workspaces?.catalog || pkg.workspaces?.catalogs ? pkg.workspaces : pkg;
	const candidates = [
		{ name: 'pnpm', file: 'pnpm-workspace.yaml', lock: exists('pnpm-lock.yaml') },
		{ name: 'yarn', file: '.yarnrc.yml', lock: exists('yarn.lock') },
		{ name: 'bun', file: 'package.json', lock: exists('bun.lock') || exists('bun.lockb') }
	];
	// A previous package manager's configuration can remain after switching.
	const hasLock = candidates.some((candidate) => candidate.lock);
	const active = candidates.filter(({ name, file, lock }) => {
		if (declared) return name === declared;
		if (hasLock) return lock;
		if (name === 'yarn') return yarnDirs.length > 0;
		if (name === 'bun') return bun.catalog || bun.catalogs;
		return exists(file);
	});
	if (active.length > 1)
		throw new Error(
			`Multiple dependency catalogs found in ${root}. Set packageManager in package.json.`
		);
	const filename = active[0]?.file;
	if (filename === '.yarnrc.yml' && yarnDirs.length) {
		return yarnDirs.map((dir) =>
			readYamlCatalog(path.relative(cwd, path.join(dir, filename)), loadFile(dir, filename), true)
		);
	}
	if (!filename || !exists(filename)) throw new Error(`No dependency catalog found in ${root}`);
	const file = path.relative(cwd, path.join(root, filename));
	if (filename !== 'package.json') {
		return [readYamlCatalog(file, loadFile(root, filename), false)];
	}

	return [
		{
			file,
			source: manifest.source,
			generateCode: manifest.generateCode,
			lookup(name: string, key: string) {
				// Bun permits different packages in `catalog` and `catalogs.default`.
				const direct = !name || name === 'default' ? bun.catalog : undefined;
				const map = direct?.[key] !== undefined ? direct : bun.catalogs?.[name || 'default'];
				if (typeof map?.[key] !== 'string') return;
				return {
					range: map[key] as string,
					set(value: string) {
						map[key] = value;
					}
				};
			}
		}
	];
}

function readYamlCatalog(file: string, source: string, yarn: boolean): Catalog {
	const { data } = parse.yaml(source);
	const { errors } = data as typeof data & { errors: Error[] };
	const edits: Array<{ start: number; end: number; text: string }> = [];
	return {
		file,
		source,
		generateCode() {
			let result = source;
			for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
				result = result.slice(0, start) + text + result.slice(end);
			}
			return result;
		},
		lookup(name: string, key: string) {
			// Only pnpm aliases `catalog:default` to `catalog:`. YAML keys can be numeric.
			let map: CatalogMap | undefined;
			let catalogs: Catalogs | undefined;
			if (!name || (!yarn && name === 'default')) {
				map = data.get('catalog') as CatalogMap | undefined;
			}
			if (!map && (name || !yarn)) {
				catalogs = data.get('catalogs') as Catalogs | undefined;
				map = catalogs?.items?.find(
					({ key }) => (yarn ? key.source : String(key.value)) === (name || 'default')
				)?.value;
			}
			// Don't fall through to an outer catalog for an unsupported local alias.
			if ((catalogs && !catalogs.items) || (map && !map.get)) {
				throw new Error(`Cannot resolve the catalog for ${key} in ${file}.`);
			}
			const scalar = map?.get(key, true);
			if (yarn) {
				// Custom merge rules can hide inherited entries or wrap them in `value`.
				for (const node of [data, catalogs, map]) {
					const rule = node?.get('onConflict');
					if (
						rule === 'hardReset' ||
						(rule === 'reset' && !scalar) ||
						(typeof rule === 'string' && node?.get('value') !== undefined)
					) {
						throw new Error(
							`Cannot safely resolve ${key} with Yarn's onConflict setting in ${file}.`
						);
					}
				}
			}
			if (!scalar) return;
			// Yarn reads plain scalars as strings: 5.10 must not become 5.1.
			const range = yarn && scalar.type === 'PLAIN' ? scalar.source : scalar.value;
			if (typeof range !== 'string') throw new Error(`Cannot resolve ${key} in ${file}.`);
			return {
				range,
				set(value: string) {
					// Scalar edits bypass the YAML serializer's check for parse errors.
					if (errors.length)
						throw new Error(`Cannot update ${file}: invalid YAML. ${errors[0].message}`);
					if (catalogs?.anchor || map?.anchor || scalar.anchor) {
						throw new Error(
							`Update the YAML anchor for ${key} in ${file} manually before migrating.`
						);
					}
					if (scalar.type.startsWith('BLOCK')) {
						throw new Error(
							`Update the YAML block for ${key} in ${file} manually before migrating.`
						);
					}
					const [start, end] = scalar.range;
					const quote =
						scalar.type === 'QUOTE_SINGLE' ? "'" : scalar.type === 'QUOTE_DOUBLE' ? '"' : '';
					edits.push({ start, end, text: quote + value + quote });
				}
			};
		}
	};
}

function getEntry(catalogs: Catalog[], pkg: string, reference: string) {
	const name = reference.slice('catalog:'.length);
	for (const catalog of catalogs) {
		const entry = catalog.lookup(name, pkg);
		if (!entry) continue;
		const specifier = entry.range.replace(/^npm:/, '');
		let version: string | undefined;
		try {
			version = minVersion(specifier);
		} catch {
			// Don't let semver coercion mistake digits in a dist-tag (e.g. beta.1) for a version.
		}
		return { catalog, ...entry, specifier, version };
	}
	throw new Error(
		`Cannot resolve ${pkg} (${reference}) in ${catalogs.map(({ file }) => file).join(', ')}.`
	);
}

export function createCatalogResolver(cwd: string) {
	let catalogs: Catalog[] | undefined;
	return (pkg: string, version: string | undefined) => {
		if (!version?.startsWith('catalog:')) return version;
		catalogs ??= readCatalogs(cwd);
		const entry = getEntry(catalogs, pkg, version);
		// Keep unknown versions present but non-numeric. Kit recognises `next` explicitly.
		return entry.version ?? (entry.specifier === 'next' ? 'next' : 'catalog:');
	};
}

/** Build the preview and the edit together so only the reviewed changes can be applied. */
export function withCatalogUpdates(
	task: Task,
	{ cwd, listing, files }: MigrationCollectOptions,
	dependencies: Record<string, string>,
	minimumVersions: Record<string, string>
): Task {
	if (listing) return task;
	const updates = new Map<Catalog, string[]>();
	let catalogs: Catalog[] | undefined;
	for (const [pkg, target] of Object.entries(minimumVersions)) {
		const reference = dependencies[pkg];
		if (!reference?.startsWith('catalog:')) continue;
		catalogs ??= readCatalogs(cwd);
		const { catalog, set, range, version } = getEntry(catalogs, pkg, reference);
		if (!version || !isVersionUnsupportedBelow(version, target)) continue;
		const changes = updates.get(catalog) ?? [];
		updates.set(catalog, changes);
		if (files && !path.matchesGlob(catalog.file, files)) continue;
		if (range.startsWith('workspace:')) {
			throw new Error(
				`Update the linked workspace package ${pkg} and its range in ${catalog.file} manually before migrating.`
			);
		}
		const next = range.startsWith('npm:') ? `npm:${target}` : target;
		changes.push(`${pkg} (${reference}): ${range} → ${next}`);
		set(next);
	}
	if (!updates.size) return task;

	return {
		...task,
		catalogUpdates: Array.from(updates, ([{ file }, changes]) => ({ file, changes })).filter(
			({ changes }) => changes.length
		),
		run(options) {
			for (const [{ file, source, generateCode }, changes] of updates) {
				options.sv.file(file, (content) => {
					// Let the engine report excluded files without preparing a write.
					if (!changes.length) return content;
					if (content !== source)
						throw new Error(`${file} changed during migration. Please rerun the migration.`);
					return generateCode();
				});
			}
			return task.run(options);
		}
	};
}
