import fs from 'node:fs';
import path from 'node:path';
import { parse, type AgentName, type YamlDocument } from '@sveltejs/sv-utils';
import * as find from 'empathic/find';

export type ConfirmCatalogUpdates = (update: {
	file: string;
	changes: string[];
}) => boolean | Promise<boolean>;

type Entry = { range: string; set(version: string): void };
export type Catalog = {
	file: string;
	source: string;
	get(pkg: string, reference: string): Entry;
	generateCode(): string;
};

/** Keep the root Bun manifest and ordinary package edits on the same JSON document. */
export function readCatalog(
	cwd: string,
	root: string,
	packageManager: AgentName,
	manifest?: ReturnType<typeof parse.json>
): Catalog {
	const rootManifest =
		cwd === root && manifest
			? manifest
			: fs.existsSync(path.join(root, 'package.json'))
				? parse.json(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
				: undefined;
	const data = rootManifest?.data;
	const files = new Map<string, string>();
	if (fs.existsSync(path.join(root, 'pnpm-workspace.yaml')))
		files.set('pnpm', 'pnpm-workspace.yaml');
	if (fs.existsSync(path.join(root, '.yarnrc.yml'))) files.set('yarn', '.yarnrc.yml');
	if (data?.workspaces?.catalog || data?.workspaces?.catalogs || data?.catalog || data?.catalogs) {
		files.set('bun', 'package.json');
	}

	// A project may keep configuration files for several managers. The root declaration
	// takes precedence over detection (which can fall back to the CLI's own user agent).
	const declared =
		typeof data?.packageManager === 'string'
			? data.packageManager.split('@')[0]
			: data?.devEngines?.packageManager?.name;
	// pnpm ignores nested package.json workspaces fields. Look above that boundary
	// for its workspace file without changing where we read Yarn or Bun settings.
	const manager = declared ?? packageManager;
	if (
		!files.has('pnpm') &&
		(manager === 'pnpm' || (!declared && !files.size && manager === 'npm'))
	) {
		const pnpm = find.up('pnpm-workspace.yaml', { cwd: root });
		if (pnpm && (!root.includes('.test-output') || pnpm.includes('.test-output'))) {
			files.set('pnpm', path.relative(root, pnpm));
		}
	}
	const filename =
		files.get(manager) ?? (!declared && files.size === 1 ? [...files.values()][0] : undefined);
	if (!filename)
		throw new Error(
			`Cannot determine the dependency catalog for ${root}. Check the workspace packageManager and catalog configuration.`
		);
	const file = path.relative(cwd, path.join(root, filename));
	const catalog =
		filename === 'package.json'
			? jsonCatalog(rootManifest!)
			: yamlCatalog(file, fs.readFileSync(path.join(root, filename), 'utf8'));
	return {
		file,
		source: catalog.source,
		generateCode: catalog.generateCode,
		get(pkg, reference) {
			const name = reference.slice('catalog:'.length) || 'default';
			const entry = catalog.lookup(name, pkg);
			if (!entry) throw new Error(`Cannot resolve ${pkg} (${reference}) in ${file}.`);
			return entry;
		}
	};
}

function jsonCatalog({ data, source, generateCode }: ReturnType<typeof parse.json>) {
	const config = data.workspaces?.catalog || data.workspaces?.catalogs ? data.workspaces : data;
	return {
		source,
		generateCode,
		lookup(name: string, pkg: string): Entry | undefined {
			// Bun can split the default catalog between these two maps.
			const map =
				name === 'default' && config.catalog?.[pkg] !== undefined
					? config.catalog
					: config.catalogs?.[name];
			if (typeof map?.[pkg] !== 'string') return;
			return {
				range: map[pkg],
				set(version) {
					map[pkg] = version;
				}
			};
		}
	};
}

// `get(key, true)` keeps scalar nodes, including the source offsets of just their value.
type YamlNode = {
	anchor?: string;
	resolve?(document: YamlDocument): YamlNode | undefined;
	get?(key: string, keepScalar: true): YamlNode | undefined;
	value?: unknown;
	range?: [number, number, number];
};

function parseCatalogYaml(file: string, source: string) {
	const { data } = parse.yaml(source);
	const { errors } = data as YamlDocument & { errors: Error[] };
	if (errors.length) throw new Error(`Invalid YAML in ${file}: ${errors[0].message}`);
	return data;
}

function yamlCatalog(file: string, source: string) {
	const data = parseCatalogYaml(file, source);
	const edits = new Map<number, { end: number; text: string }>();
	return {
		source,
		lookup(name: string, pkg: string): Entry | undefined {
			let shared = false;
			function resolve(value: unknown) {
				const node = value as YamlNode | undefined;
				if (node?.anchor || node?.resolve) shared = true;
				return node?.resolve ? node.resolve(data) : node;
			}
			const direct = name === 'default' && data.get('catalog');
			const map = resolve(direct || resolve(data.get('catalogs'))?.get?.(name, true));
			const scalar = resolve(map?.get?.(pkg, true));
			if (typeof scalar?.value !== 'string' || !scalar.range) return;
			const [start, end] = scalar.range;
			return {
				range: scalar.value,
				set(version) {
					if (shared)
						throw new Error(
							`Update the YAML anchor for ${pkg} in ${file} manually before proceeding.`
						);
					// Reprinting the entire document and restoring whitespace hunks can corrupt
					// indentation. Replace only this scalar, quoting arbitrary package specs.
					const text =
						source[start] === "'"
							? `'${version.replaceAll("'", "''")}'`
							: source[start] !== '"' && /^[~^]?\d+\.\d+\.\d+[-+.\w]*$/.test(version)
								? version
								: JSON.stringify(version);
					// Block scalars include the following line break in their source range.
					const newline = source.slice(start, end).match(/(?:\r?\n)+$/)?.[0] ?? '';
					edits.set(start, { end, text: text + newline });
				}
			};
		},
		generateCode() {
			let result = source;
			for (const [start, { end, text }] of [...edits].sort(([a], [b]) => b - a)) {
				result = result.slice(0, start) + text + result.slice(end);
			}
			parseCatalogYaml(file, result);
			return result;
		}
	};
}
