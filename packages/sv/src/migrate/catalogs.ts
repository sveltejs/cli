import fs from 'node:fs';
import path from 'node:path';
import { isVersionUnsupportedBelow, loadFile, minVersion, parse } from '@sveltejs/sv-utils';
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
	get(key: string, keepScalar: true): Scalar | undefined;
};
type Catalogs = {
	anchor?: string;
	items: Array<{ key: Scalar; value: CatalogMap }>;
};

function readCatalog(cwd: string) {
	const root = findWorkspaceRoot(path.resolve(cwd));
	const manifest = parse.json(loadFile(root, 'package.json'));
	const pkg = manifest.data;
	const exists = (name: string) => fs.existsSync(path.join(root, name));
	const declared = pkg.packageManager?.split('@')[0] ?? pkg.devEngines?.packageManager?.name;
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
		if (name === 'bun')
			return pkg.catalog || pkg.catalogs || pkg.workspaces?.catalog || pkg.workspaces?.catalogs;
		return exists(file);
	});
	if (active.length > 1)
		throw new Error(
			`Multiple dependency catalogs found in ${root}. Set packageManager in package.json.`
		);
	const filename = active[0]?.file;
	if (!filename || !exists(filename)) throw new Error(`No dependency catalog found in ${root}`);
	const file = path.relative(cwd, path.join(root, filename));
	if (filename !== 'package.json') {
		return readYamlCatalog(file, loadFile(root, filename), filename === '.yarnrc.yml');
	}

	return {
		file,
		source: manifest.source,
		generateCode: manifest.generateCode,
		lookup(name: string, key: string) {
			// Bun permits different packages in `catalog` and `catalogs.default`.
			for (const config of [pkg.workspaces, pkg]) {
				const direct = !name || name === 'default' ? config?.catalog : undefined;
				const map = direct?.[key] !== undefined ? direct : config?.catalogs?.[name || 'default'];
				if (typeof map?.[key] !== 'string') continue;
				return {
					range: map[key] as string,
					set(value: string) {
						map[key] = value;
					}
				};
			}
		}
	};
}

function readYamlCatalog(file: string, source: string, yarn: boolean) {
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
			const scalar = map?.get?.(key, true);
			if (!scalar) return;
			// Yarn reads plain scalars as strings: 5.10 must not become 5.1.
			const range = yarn && scalar.type === 'PLAIN' ? scalar.source : scalar.value;
			if (typeof range !== 'string') return;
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

type Catalog = ReturnType<typeof readCatalog>;

function getEntry(catalog: Catalog, pkg: string, reference: string) {
	const entry = catalog.lookup(reference.slice('catalog:'.length), pkg);
	if (!entry) throw new Error(`Cannot resolve ${pkg} (${reference}) in ${catalog.file}.`);
	const specifier = entry.range.replace(/^npm:/, '');
	let version: string | undefined;
	try {
		version = minVersion(specifier);
	} catch {
		// Don't let semver coercion mistake digits in a dist-tag (e.g. beta.1) for a version.
	}
	return { ...entry, specifier, version };
}

export function createCatalogResolver(cwd: string) {
	let catalog: Catalog | undefined;
	return (pkg: string, version: string | undefined) => {
		if (!version?.startsWith('catalog:')) return version;
		catalog ??= readCatalog(cwd);
		const entry = getEntry(catalog, pkg, version);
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
	const changes: string[] = [];
	let catalog: Catalog | undefined;
	for (const [pkg, target] of Object.entries(minimumVersions)) {
		const reference = dependencies[pkg];
		if (!reference?.startsWith('catalog:')) continue;
		catalog ??= readCatalog(cwd);
		const { set, range, version } = getEntry(catalog, pkg, reference);
		if (!version || !isVersionUnsupportedBelow(version, target)) continue;
		if (files && !path.matchesGlob(catalog.file, files)) {
			// Let the engine report the skipped file without preparing a write.
			const { file } = catalog;
			return {
				...task,
				run(options) {
					options.sv.file(file, (content) => content);
					return task.run(options);
				}
			};
		}
		if (range.startsWith('workspace:')) {
			throw new Error(
				`Update the linked workspace package ${pkg} and its range in ${catalog.file} manually before migrating.`
			);
		}
		const next = range.startsWith('npm:') ? `npm:${target}` : target;
		changes.push(`${pkg} (${reference}): ${range} → ${next}`);
		set(next);
	}
	if (!catalog || !changes.length) return task;

	const { file, source, generateCode } = catalog;
	return {
		...task,
		catalogUpdate: { file, changes },
		run(options) {
			options.sv.file(file, (content) => {
				if (content !== source)
					throw new Error(`${file} changed during migration. Please rerun the migration.`);
				return generateCode();
			});
			return task.run(options);
		}
	};
}
