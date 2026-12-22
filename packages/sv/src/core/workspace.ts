import fs from 'node:fs';
import path from 'node:path';
import { type AgentName, js, loadPackageJson, minVersion, svelteConfig } from '@sveltejs/sv-utils';
import * as find from 'empathic/find';
import * as walk from 'empathic/walk';
import { catalogConfig, readCatalog, type Catalog } from './catalogs.ts';
import { filePaths } from './common.ts';
import type { OptionDefinition, OptionValues } from './options.ts';
import { detectPackageManager } from './package-manager.ts';

export type WorkspaceOptions<Args extends OptionDefinition> = OptionValues<Args>;

export type Workspace = {
	cwd: string;
	/**
	 * Returns the dependency version declared in the package.json.
	 * Resolves catalog references. This may differ from the installed version.
	 * Includes both dependencies and devDependencies.
	 * Also checks parent package.json files if called in a monorepo.
	 * @param pkg the package to check for
	 * @returns the dependency version with any leading characters such as ^ or ~ removed
	 */
	dependencyVersion: (pkg: string) => string | undefined;
	/** to know if the workspace is using typescript or javascript */
	language: 'ts' | 'js';
	file: {
		viteConfig: 'vite.config.js' | 'vite.config.ts';
		/** @type {string} absolute path */
		typeConfig: `${string}jsconfig.json` | `${string}tsconfig.json` | undefined;
		/** `${directory.kitRoutes}/layout.css` or `src/app.css` */
		stylesheet: `${string}/layout.css` | 'src/app.css';
		package: 'package.json';
		gitignore: '.gitignore';

		/** Get the relative path between two files */
		getRelative: ({ from, to }: { from?: string; to: string }) => string;

		/**
		 * Find a file by walking up the directory tree from cwd.
		 * Returns the relative path from cwd, or the filename itself if not found.
		 */
		findUp: (filename: string) => string;
	};
	isKit: boolean;
	directory: {
		src: string;
		/** In SvelteKit taking `kit.files.lib` automatically. Falls back to `src/lib` in non-Kit projects */
		lib: string;
		/** In SvelteKit taking `kit.files.routes` automatically. Falls back to `src/routes` in non-Kit projects */
		kitRoutes: string;
	};
	/** The package manager used to install dependencies */
	packageManager: AgentName;
};

type CreateWorkspaceOptions = {
	cwd: string;
	packageManager?: AgentName;
	override?: {
		isKit?: boolean;
		directory?: Workspace['directory'];
		dependencies: Record<string, string>;
	};
};

/** Merge declared dependency specs, preferring the package nearest to cwd. */
export function readWorkspaceDependencies(
	cwd: string,
	root: string = findWorkspaceRoot(cwd)
): Record<string, string> {
	let dependencies: Record<string, string> = {};
	for (const directory of walk.up(cwd, { last: root })) {
		if (fs.existsSync(path.join(directory, filePaths.packageJson))) {
			const { data } = loadPackageJson(directory);
			dependencies = { ...data.devDependencies, ...data.dependencies, ...dependencies };
		}
	}
	return dependencies;
}

export function findTypeConfig(cwd: string): Workspace['file']['typeConfig'] {
	// Prefer jsconfig.json when both configs are present.
	return find.any([filePaths.jsconfig, filePaths.tsconfig], {
		cwd
	}) as Workspace['file']['typeConfig'];
}

export async function createWorkspace({
	cwd,
	packageManager,
	override
}: CreateWorkspaceOptions): Promise<Workspace> {
	const resolvedCwd = path.resolve(cwd);

	const typeConfig = findTypeConfig(cwd);
	const typescript = typeConfig?.endsWith(filePaths.tsconfig) ?? false;
	// This is not linked with typescript detection
	const viteConfigPath = path.join(resolvedCwd, filePaths.viteConfigTS);
	const viteConfig = fs.existsSync(viteConfigPath) ? filePaths.viteConfigTS : filePaths.viteConfig;

	const manager = packageManager ?? (await detectPackageManager(cwd));
	const workspaceRoot = override?.dependencies
		? undefined
		: findWorkspaceRoot(resolvedCwd, manager);
	const dependencies =
		override?.dependencies ?? readWorkspaceDependencies(resolvedCwd, workspaceRoot);

	// Resolve on demand: an unrelated missing catalog entry must not prevent workspace setup.
	let catalog: Catalog | undefined;
	function dependencyVersion(pkg: string) {
		const declared = dependencies[pkg];
		if (!declared) return declared;
		const reference = declared.startsWith('catalog:');
		let range = declared;
		if (reference) {
			catalog ??= readCatalog(
				resolvedCwd,
				workspaceRoot ?? findWorkspaceRoot(resolvedCwd, manager),
				manager
			);
			range = catalog.get(pkg, declared).range;
		}
		try {
			return minVersion(range);
		} catch {
			// Keep non-semver specs present, but don't let version coercion interpret digits
			// from a catalog tag (e.g. beta.1) as a version. Kit recognises `next` explicitly.
			return reference && /\d/.test(range) ? 'catalog:' : range;
		}
	}

	const isKit = override?.isKit ?? !!dependencies['@sveltejs/kit'];
	const directory = override?.directory
		? override.directory
		: isKit
			? parseKitOptions(resolvedCwd)
			: { src: 'src', lib: 'src/lib', kitRoutes: 'src/routes' };

	const stylesheet: `${string}/layout.css` | 'src/app.css' = isKit
		? `${directory.kitRoutes}/layout.css`
		: 'src/app.css';

	return {
		cwd: resolvedCwd,
		packageManager: manager,
		language: typescript ? 'ts' : 'js',
		file: {
			viteConfig,
			typeConfig,
			stylesheet,
			package: 'package.json',
			gitignore: '.gitignore',
			getRelative({ from, to }) {
				from = from ?? '';
				let relativePath = path.posix.relative(path.posix.dirname(from), to);
				// Ensure relative paths start with ./ for proper relative path syntax
				if (!relativePath.startsWith('.') && !relativePath.startsWith('/')) {
					relativePath = `./${relativePath}`;
				}
				return relativePath;
			},
			findUp(filename) {
				const found = find.up(filename, { cwd: resolvedCwd });
				if (!found) return filename;
				// don't escape .test-output during tests
				if (resolvedCwd.includes('.test-output') && !found.includes('.test-output')) {
					return filename;
				}
				return path.relative(resolvedCwd, found);
			}
		},
		isKit,
		directory,
		dependencyVersion
	};
}

export function findWorkspaceRoot(cwd: string, packageManager?: AgentName): string {
	let fallback: string | undefined;
	for (const directory of walk.up(cwd)) {
		if (fs.existsSync(path.join(directory, 'pnpm-workspace.yaml'))) return directory;
		if (!fallback && fs.existsSync(path.join(directory, filePaths.packageJson))) {
			const { data } = loadPackageJson(directory);
			if (data.workspaces) {
				if (!packageManager) return directory;
				// Detection already recognizes pnpm-workspace.yaml. Only pnpm should
				// look past a nested workspaces field for an enclosing workspace.
				const { declared } = catalogConfig(directory, data);
				if ((declared ?? packageManager) !== 'pnpm') return directory;
				fallback = directory;
			}
		}
		const parent = path.dirname(directory);
		// For test isolation: don't walk up past .test-output directories
		if (directory.includes('.test-output') && !parent.includes('.test-output')) break;
	}
	return fallback ?? cwd;
}

/**
 * Reads `kit.files.src` / `kit.files.lib` / `kit.files.routes` from wherever the config lives - a
 * `svelte.config.{js,ts}` default export, or the object passed to `sveltekit()` in a
 * `vite.config.{js,ts}`. Falls back to the SvelteKit defaults when no config is found,
 * and resolves default lib/routes paths relative to the configured source directory.
 */
function parseKitOptions(cwd: string): Workspace['directory'] {
	const fallback = { src: 'src', lib: 'src/lib', kitRoutes: 'src/routes' };

	let kit;
	try {
		// `read` locates + parses in one pass (no double parse); tolerate a malformed/odd config
		const config = svelteConfig.read(cwd);
		if (!config) return fallback;
		kit = config.kit;
	} catch {
		return fallback;
	}

	const files = js.object.findProperty(kit, { name: 'files' })?.value;
	if (files?.type !== 'ObjectExpression') return fallback;

	const stringProperty = (name: string): string | undefined => {
		const value = js.object.findProperty(files, { name })?.value;
		return value?.type === 'Literal' && typeof value.value === 'string' ? value.value : undefined;
	};
	const src = stringProperty('src') ?? fallback.src;

	return {
		src,
		lib: stringProperty('lib') || path.posix.join(src, 'lib'),
		kitRoutes: stringProperty('routes') || path.posix.join(src, 'routes')
	};
}
