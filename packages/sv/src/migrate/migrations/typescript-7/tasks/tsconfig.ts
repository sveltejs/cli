import fs from 'node:fs';
import path from 'node:path';
import { log } from '@clack/prompts';
import { KIT3_TSCONFIG, parse, transforms } from '@sveltejs/sv-utils';
import * as find from 'empathic/find';
import * as resolve from 'empathic/resolve';
import { parseImportPath } from '../../../../core/npm-registry.ts';
import { defineMigrationTask } from '../../../index.ts';
import { workspaceSourceGlobs } from '../workspace.ts';

const CONTENT_MAPPER_PACKAGE = '@sveltejs/ts-content-mapper';
const STRICT_CONDITION = 'svelte-strict';

type ContentMapperEntry = {
	package?: string;
	extensions?: string[];
	include?: string[];
	[key: string]: unknown;
};

type TypeConfig = {
	extends?: string | string[];
	files?: string[];
	include?: string[];
	references?: Array<{ path?: string }>;
	contentMappers?: ContentMapperEntry[];
	compilerOptions?: { customConditions?: string[] | null };
	[key: string]: unknown;
};

export default defineMigrationTask({
	id: 'tsconfig',
	description: 'Register @sveltejs/ts-content-mapper in tsconfig.json / jsconfig.json',
	run: ({ sv, cwd, file, directory, dependencyVersion, packageManager }) => {
		let sourceGlobs: string[] | undefined;
		for (const config of resolveTargetConfigs(file.typeConfig)) {
			const { configPath, hasMapper, customConditions, unresolvedBase } = config;
			const needsCondition = !customConditions?.includes(STRICT_CONDITION);
			if (hasMapper && !needsCondition) continue;
			if (needsCondition && unresolvedBase) {
				log.warn(
					`Could not read ${unresolvedBase}. Check ${path.relative(cwd, configPath)} for any customConditions that should be preserved from that config.`
				);
			}

			sv.file(
				// `typeConfig` is resolved by walking up from `cwd`, so it can sit outside the project
				path.relative(cwd, configPath),
				transforms.json<TypeConfig>(({ data }) => {
					if (needsCondition) {
						data.compilerOptions ??= {};
						data.compilerOptions.customConditions = [...(customConditions ?? []), STRICT_CONDITION];
					}
					if (hasMapper || containsSvelteContentMapper(data.contentMappers)) return;

					// Workspace globs use real paths. Use the same base for the app and configs when
					// the project is reached through a symlink (e.g. /var -> /private/var on macOS).
					sourceGlobs ??= [
						path.resolve(fs.realpathSync(cwd), directory.src.replaceAll('\\', '/'), '**/*'),
						...workspaceSourceGlobs(cwd, packageManager)
					];
					const configDir = fs.realpathSync(path.dirname(configPath));
					const include = sourceGlobs.map((glob) =>
						path.relative(configDir, glob).replaceAll('\\', '/')
					);
					const entry: ContentMapperEntry = {
						package: CONTENT_MAPPER_PACKAGE,
						...(dependencyVersion('tsrs') ? { extensions: ['.svelte'] } : {}),
						include
					};

					if (Array.isArray(data.contentMappers)) {
						data.contentMappers.push(entry);
					} else {
						data.contentMappers = [entry];
					}
				})
			);
		}
	}
});

/**
 * Resolves which tsconfig/jsconfig file(s) should receive the `contentMappers` entry.
 * For solution-style roots (`"files": []` + `"references": [...]`), targets the referenced
 * app config(s) rather than the empty root config.
 */
export function configsNeedingMapper(rootConfigPath: string | undefined): string[] {
	return resolveTargetConfigs(rootConfigPath)
		.filter((config) => !config.hasMapper)
		.map((config) => config.configPath);
}

function resolveTargetConfigs(rootConfigPath: string | undefined) {
	if (!rootConfigPath) return [];
	const data = readJsonConfig(rootConfigPath);
	if (!data) return [];

	const isSolutionRoot =
		Array.isArray(data.files) &&
		data.files.length === 0 &&
		Array.isArray(data.references) &&
		data.references.length > 0;

	if (!isSolutionRoot) return [resolveConfig(rootConfigPath, data)];

	const references = data.references!.flatMap((ref) => {
		if (typeof ref?.path !== 'string') return [];
		const configPath = resolveReferencePath(rootConfigPath, ref.path);
		if (!configPath) return [];
		const config = readJsonConfig(configPath);
		return config ? [resolveConfig(configPath, config)] : [];
	});

	// Respect existing mapper placement, but still update the conditions on those configs.
	const mapped = references.filter((ref) => ref.hasMapper);
	if (mapped.length > 0) return mapped;

	const appConfigs = references.filter(
		({ include }) =>
			Array.isArray(include) &&
			include.some((pattern) => pattern.includes('.svelte') || /(?:^|\/)src(?:\/|$)/.test(pattern))
	);
	if (appConfigs.length > 0) return appConfigs;

	const namedApp = references.find(({ configPath }) =>
		/^(?:ts|js)config\.app\.json$/.test(path.basename(configPath))
	);
	return namedApp ? [namedApp] : [];
}

function resolveReferencePath(fromConfigPath: string, refPath: string): string | undefined {
	const resolved = path.resolve(path.dirname(fromConfigPath), refPath);
	if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved;

	const withJson = `${resolved}.json`;
	if (fs.existsSync(withJson) && fs.statSync(withJson).isFile()) return withJson;

	const nestedTsconfig = path.join(resolved, 'tsconfig.json');
	if (fs.existsSync(nestedTsconfig) && fs.statSync(nestedTsconfig).isFile()) return nestedTsconfig;

	return undefined;
}

function resolveBasePath(configPath: string, base: string) {
	base = base.replaceAll('\\', '/');
	if (base.startsWith('.') || path.isAbsolute(base)) return resolveReferencePath(configPath, base);

	// TypeScript looks for JSON configs, not a package's runtime `main` entry.
	const cwd = path.dirname(configPath);
	const { packageName } = parseImportPath(base);
	const manifest = find.file(`node_modules/${packageName}/package.json`, { cwd });
	if (manifest) {
		const pkg = readJsonConfig<{ tsconfig?: string; exports?: Record<string, unknown> }>(manifest);
		const subpath = '.' + base.slice(packageName.length);
		if (pkg?.exports) {
			const entry = pkg.exports[subpath] ?? (subpath === '.' ? pkg.exports : undefined);
			if (
				entry &&
				typeof entry === 'object' &&
				'types' in entry &&
				typeof entry.types === 'string' &&
				entry.types.endsWith('.json')
			) {
				return resolveReferencePath(manifest, entry.types);
			}
			const resolved = resolve.from(cwd, base, true);
			return resolved?.endsWith('.json') ? resolved : undefined;
		}
		if (subpath === '.' && typeof pkg?.tsconfig === 'string') {
			return resolveReferencePath(manifest, pkg.tsconfig);
		}
	}

	// Also covers SvelteKit's generated node_modules/$app/tsconfig.json.
	const file = `node_modules/${base}`;
	return find.any([file, `${file}.json`, `${file}/tsconfig.json`], { cwd, type: 'file' });
}

function resolveConfig(configPath: string, data: TypeConfig) {
	const visited = new Set<string>();
	let hasMapper: boolean | undefined;
	let customConditions: string[] | undefined;
	let unresolvedBase: string | undefined;

	// Both arrays replace inherited values independently. Visit the highest precedence
	// config first: local options win, then the last base in an `extends` array.
	function visit(file: string, config: TypeConfig) {
		visited.add(file);
		if (config.contentMappers !== undefined) {
			hasMapper ??= containsSvelteContentMapper(config.contentMappers);
		}
		const conditions = config.compilerOptions?.customConditions;
		if (conditions !== undefined) customConditions ??= conditions ?? [];
		const bases = Array.isArray(config.extends) ? config.extends : [config.extends];
		for (const base of bases.toReversed()) {
			if (hasMapper !== undefined && customConditions) break;
			if (typeof base !== 'string') continue;
			const basePath = resolveBasePath(file, base);
			if (basePath && visited.has(basePath)) continue;
			const parent = basePath && readJsonConfig(basePath);
			if (basePath && parent) visit(basePath, parent);
			else if (!customConditions && base !== KIT3_TSCONFIG) unresolvedBase ??= base;
		}
	}

	visit(configPath, data);
	return { configPath, include: data.include, hasMapper, customConditions, unresolvedBase };
}

function containsSvelteContentMapper(mappers: unknown): boolean {
	return (
		Array.isArray(mappers) &&
		mappers.some(
			(entry) =>
				Boolean(entry) &&
				typeof entry === 'object' &&
				(entry as ContentMapperEntry).package === CONTENT_MAPPER_PACKAGE
		)
	);
}

function readJsonConfig<T = TypeConfig>(filePath: string): T | undefined {
	try {
		const content = fs.readFileSync(filePath, 'utf8');
		return parse.json(content).data as T;
	} catch {
		return undefined;
	}
}
