import fs from 'node:fs';
import path from 'node:path';
import {
	isVersionUnsupportedBelow,
	minVersion,
	parse,
	type YamlDocument
} from '@sveltejs/sv-utils';
import { findWorkspaceRoot } from '../core/workspace.ts';
import type { Task } from './index.ts';

// YAML maps expose the underlying scalar when get's keepScalar argument is true.
type CatalogMap = {
	get(key: string, keepScalar?: boolean): unknown;
	set(key: string, value: string): void;
};

function hasAnchor(node: unknown) {
	return node && typeof node === 'object' && 'anchor' in node && node.anchor;
}

function readCatalog(cwd: string) {
	const root = findWorkspaceRoot(path.resolve(cwd));
	const filename = ['pnpm-workspace.yaml', '.yarnrc.yml', 'package.json'].find((name) =>
		fs.existsSync(path.join(root, name))
	);
	if (!filename) throw new Error(`No dependency catalog found in ${root}`);
	const file = path.relative(cwd, path.join(root, filename));
	const source = fs.readFileSync(path.join(root, filename), 'utf8');
	if (filename === 'package.json') {
		const { data, generateCode } = parse.json(source);
		return {
			file,
			source,
			generateCode,
			lookup(name: string) {
				for (const config of [data.workspaces, data]) {
					const map = (name === 'default' && config?.catalog) || config?.catalogs?.[name];
					if (!map) continue;
					return {
						get: (key: string): unknown => map[key],
						set: (key: string, value: string) => {
							map[key] = value;
						}
					};
				}
			}
		};
	}

	const { data, generateCode } = parse.yaml(source);
	return {
		file,
		source,
		generateCode,
		lookup(name: string) {
			const direct = name === 'default' && data.get('catalog');
			const catalogs = direct ? undefined : (data.get('catalogs') as YamlDocument | undefined);
			const map = (direct || catalogs?.get(name)) as CatalogMap | undefined;
			if (!map) return;
			return {
				get: (key: string) => map.get(key),
				set(key: string, value: string) {
					if (hasAnchor(catalogs) || hasAnchor(map) || hasAnchor(map.get(key, true))) {
						throw new Error(
							`Update the YAML anchor for ${key} in ${file} manually before migrating.`
						);
					}
					map.set(key, value);
				}
			};
		}
	};
}

type Catalog = ReturnType<typeof readCatalog>;

function getEntry(catalog: Catalog, pkg: string, reference: string) {
	const map = catalog.lookup(reference.slice('catalog:'.length) || 'default');
	const range = map?.get(pkg);
	if (!map || typeof range !== 'string') {
		throw new Error(`Cannot resolve ${pkg} (${reference}) in ${catalog.file}.`);
	}
	let version: string | undefined;
	try {
		version = minVersion(range);
	} catch {
		// Don't let semver coercion mistake digits in a dist-tag (e.g. beta.1) for a version.
	}
	return { map, range, version };
}

export function createCatalogResolver(cwd: string) {
	let catalog: Catalog | undefined;
	return (pkg: string, version: string | undefined) => {
		if (!version?.startsWith('catalog:')) return version;
		catalog ??= readCatalog(cwd);
		const entry = getEntry(catalog, pkg, version);
		// Keep unknown versions present but non-numeric. Kit recognises `next` explicitly.
		return entry.version ?? (entry.range === 'next' ? 'next' : 'catalog:');
	};
}

/** Build the preview and the edit together so only the reviewed changes can be applied. */
export function withCatalogUpdates(
	task: Task,
	cwd: string,
	dependencies: Record<string, string>,
	minimumVersions: Record<string, string>
): Task {
	const changes: string[] = [];
	let catalog: Catalog | undefined;
	for (const [pkg, target] of Object.entries(minimumVersions)) {
		const reference = dependencies[pkg];
		if (!reference?.startsWith('catalog:')) continue;
		catalog ??= readCatalog(cwd);
		const { map, range, version } = getEntry(catalog, pkg, reference);
		if (!version || !isVersionUnsupportedBelow(version, target)) continue;
		changes.push(`${pkg} (${reference}): ${range} → ${target}`);
		map.set(pkg, target);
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
