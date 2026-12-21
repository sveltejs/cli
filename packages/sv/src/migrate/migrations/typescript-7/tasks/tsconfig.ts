import fs from 'node:fs';
import path from 'node:path';
import { parse, transforms } from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';
import { workspaceSourceGlobs } from '../workspace.ts';

const CONTENT_MAPPER_PACKAGE = '@sveltejs/ts-content-mapper';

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
	[key: string]: unknown;
};

export default defineMigrationTask({
	id: 'tsconfig',
	description: 'Register @sveltejs/ts-content-mapper in tsconfig.json / jsconfig.json',
	run: ({ sv, cwd, file, directory, dependencyVersion, packageManager }) => {
		const targetConfigs = configsNeedingMapper(file.typeConfig);
		if (targetConfigs.length === 0) return;

		const hasTsrs = Boolean(dependencyVersion('tsrs'));
		// Workspace globs use real paths. Use the same base for the app and configs when
		// the project is reached through a symlink (e.g. /var -> /private/var on macOS).
		const sourceGlobs = [
			path.resolve(fs.realpathSync(cwd), directory.src.replaceAll('\\', '/'), '**/*'),
			...workspaceSourceGlobs(cwd, packageManager)
		];

		for (const configPath of targetConfigs) {
			const configDir = fs.realpathSync(path.dirname(configPath));
			const include = sourceGlobs.map((glob) =>
				path.relative(configDir, glob).replaceAll('\\', '/')
			);

			sv.file(
				// `typeConfig` is resolved by walking up from `cwd`, so it can sit outside the project
				path.relative(cwd, configPath),
				transforms.json<TypeConfig>(({ data }) => {
					if (containsSvelteContentMapper(data.contentMappers)) return false;

					const entry: ContentMapperEntry = {
						package: CONTENT_MAPPER_PACKAGE,
						...(hasTsrs ? { extensions: ['.svelte'] } : {}),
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
	if (!rootConfigPath) return [];
	return resolveTargetConfigs(rootConfigPath).filter(
		(configPath) => !hasSvelteContentMapper(configPath)
	);
}

function resolveTargetConfigs(rootConfigPath: string): string[] {
	const data = readJsonConfig(rootConfigPath);
	if (!data) return [];

	const isSolutionRoot =
		Array.isArray(data.files) &&
		data.files.length === 0 &&
		Array.isArray(data.references) &&
		data.references.length > 0;

	if (!isSolutionRoot) return [rootConfigPath];

	const referencedPaths = data
		.references!.map((ref) =>
			typeof ref?.path === 'string' ? resolveReferencePath(rootConfigPath, ref.path) : undefined
		)
		.filter((refPath): refPath is string => Boolean(refPath));

	if (referencedPaths.length === 0) return [];

	// If any referenced config already sets up the Svelte content mapper, nothing to add.
	if (referencedPaths.some((refPath) => hasSvelteContentMapper(refPath))) {
		return [];
	}

	const appConfigs = referencedPaths.filter((refPath) => {
		const refData = readJsonConfig(refPath);
		if (!refData) return false;
		if (
			Array.isArray(refData.include) &&
			refData.include.some(
				(pattern) => pattern.includes('.svelte') || /(?:^|\/)src(?:\/|$)/.test(pattern)
			)
		) {
			return true;
		}
		return false;
	});

	if (appConfigs.length > 0) return appConfigs;

	const namedApp = referencedPaths.find((refPath) =>
		/^(?:ts|js)config\.app\.json$/.test(path.basename(refPath))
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

function hasSvelteContentMapper(configPath: string, visited = new Set<string>()): boolean {
	const key = path.resolve(configPath);
	if (visited.has(key)) return false;
	visited.add(key);

	const data = readJsonConfig(key);
	if (!data) return false;

	if (containsSvelteContentMapper(data.contentMappers)) return true;

	// If this config explicitly defines `contentMappers` without our mapper, it overrides any parent.
	if (Object.prototype.hasOwnProperty.call(data, 'contentMappers')) return false;

	const bases = Array.isArray(data.extends) ? data.extends : data.extends ? [data.extends] : [];
	for (const base of bases) {
		if (typeof base !== 'string' || !base.startsWith('.')) continue;
		const basePath = resolveReferencePath(key, base);
		if (basePath && hasSvelteContentMapper(basePath, visited)) return true;
	}

	return false;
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

function readJsonConfig(filePath: string): TypeConfig | undefined {
	try {
		const content = fs.readFileSync(filePath, 'utf8');
		return parse.json(content).data as TypeConfig;
	} catch {
		return undefined;
	}
}
