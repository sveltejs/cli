import fs from 'node:fs';
import path from 'node:path';
import { loadPackageJson, parse, type Package } from '@sveltejs/sv-utils';
import { findWorkspaceRoot } from '../../../core/workspace.ts';

type LocalPackage = {
	directory: string;
	pkg: Package & {
		optionalDependencies?: Record<string, string>;
		dependenciesMeta?: Record<string, { injected?: boolean }>;
		packageManager?: string;
	};
	installed?: string;
};

// pnpm copies file: dependencies into the virtual store. Match the local package
// without baking the encoded path or peer dependency versions into the config.
const pnpmFile = /@file\+[^/\\]+(?=[/\\]node_modules[/\\])/;

function readPackage(directory: string): LocalPackage | undefined {
	try {
		directory = fs.realpathSync(directory);
		if (directory.split(path.sep).includes('node_modules')) return;
		return { directory, pkg: loadPackageJson(directory).data };
	} catch {
		// Missing or unreadable local dependencies shouldn't prevent migrating the app.
		return;
	}
}

function resolveDependency(
	parent: LocalPackage,
	name: string,
	spec: string,
	packages: Map<string, LocalPackage>
): LocalPackage | undefined {
	const workspace = spec.startsWith('workspace:');
	const target = workspace ? spec.slice('workspace:'.length) : spec;
	const localPath = target.replace(/^(file|link):/, '');
	if (localPath !== target || /^\.{1,2}[/\\]/.test(localPath)) {
		return readPackage(path.resolve(parent.directory, localPath));
	}

	// pnpm aliases, e.g. "ui": "workspace:@org/components@*".
	const separator = target.lastIndexOf('@');
	if (workspace && separator > 0) name = target.slice(0, separator);

	// npm and Bun can link ordinary semver ranges. Match by name regardless of the
	// declared version so this also works with unresolved catalog references.
	return packages.get(name);
}

function installedCopy(parent: LocalPackage, name: string): string | undefined {
	// In the virtual store, pnpm links a package's dependencies alongside it.
	const base = parent.installed
		? parent.installed.slice(0, parent.installed.lastIndexOf(`${path.sep}node_modules${path.sep}`))
		: parent.directory;
	try {
		const installed = fs.realpathSync(path.join(base, 'node_modules', name));
		if (pnpmFile.test(installed)) return installed;
	} catch {
		// The migration runs before installing dependencies.
	}
}

function packageJsonPatterns(root: string): string[] {
	if (!fs.existsSync(path.join(root, 'package.json'))) return [];
	const workspaces = loadPackageJson(root).data.workspaces as
		| string[]
		| { packages?: string[] }
		| undefined;
	const packages = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
	return Array.isArray(packages) ? packages : [];
}

function readWorkspace(app: LocalPackage) {
	const root = findWorkspaceRoot(app.directory);
	const yaml = path.join(root, 'pnpm-workspace.yaml');
	const pnpm = fs.existsSync(yaml) ? parse.yaml(fs.readFileSync(yaml, 'utf8')).data : undefined;
	const patterns = pnpm?.get('packages') as { items?: Array<{ value: string }> } | undefined;
	const packages = new Map<string, LocalPackage>();
	// pnpm always includes the workspace root, regardless of the package patterns.
	const include = pnpm ? ['package.json'] : [];
	const exclude = ['**/node_modules/**'];
	for (const pattern of patterns?.items?.map((item) => item.value) ?? packageJsonPatterns(root)) {
		if (typeof pattern !== 'string') continue;
		if (pattern.startsWith('!')) exclude.push(path.posix.join(pattern.slice(1), 'package.json'));
		else include.push(path.posix.join(pattern, 'package.json'));
	}
	if (include.length) {
		for (const file of fs.globSync(include, { cwd: root, exclude })) {
			const member = readPackage(path.resolve(root, path.dirname(file)));
			if (member?.pkg.name) packages.set(member.pkg.name, member);
		}
	}

	const isPnpm =
		pnpm ||
		fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ||
		app.pkg.packageManager?.startsWith('pnpm@');
	const store = pnpm?.get('virtualStoreDir');
	return {
		packages,
		inject: pnpm?.get('injectWorkspacePackages') === true,
		store: isPnpm
			? path.resolve(root, typeof store === 'string' ? store : 'node_modules/.pnpm')
			: undefined
	};
}

// Only widen a directory to **/* if it contains no nested packages or node_modules.
// Otherwise a parent library could end up mapping its entire demo app, dependencies included.
function sourceGlobs(directory: string, root = true): { globs: string[]; canGlob: boolean } {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(directory, { withFileTypes: true });
	} catch {
		// Don't widen a glob across a directory we couldn't inspect.
		return { globs: [], canGlob: false };
	}
	if (!root && entries.some((entry) => entry.name === 'package.json')) {
		return { globs: [], canGlob: false };
	}

	const globs: string[] = [];
	let canGlob = !root;
	for (const entry of entries) {
		const name = entry.name;
		if (name.startsWith('.') || (root && (name === 'dist' || name === 'build'))) continue;
		if (name === 'node_modules') {
			canGlob = false;
			continue;
		}
		const file = path.join(directory, name);
		if (entry.isDirectory()) {
			const child = sourceGlobs(file, false);
			globs.push(...child.globs);
			if (!child.canGlob) canGlob = false;
		} else if (/\.svelte(?:\.[jt]s)?$/.test(name)) {
			globs.push(file);
		}
	}
	if (canGlob && globs.length) return { globs: [path.join(directory, '**/*')], canGlob };
	return { globs, canGlob };
}

export function workspaceSourceGlobs(cwd: string): string[] {
	const app = readPackage(cwd);
	if (!app) return [];

	const { packages, inject, store } = readWorkspace(app);
	const dependencies = new Map([[app.directory, app]]);
	const copiesBySource = new Map<string, Set<string>>();
	// Map iteration visits newly added dependencies, once per directory even through aliases or cycles.
	for (const parent of dependencies.values()) {
		const { pkg } = parent;
		const specs = { ...pkg.devDependencies, ...pkg.dependencies, ...pkg.optionalDependencies };
		for (const [name, spec] of Object.entries(specs)) {
			if (typeof spec !== 'string') continue;
			const dependency = resolveDependency(parent, name, spec, packages);
			if (!dependency || dependency.directory === app.directory) continue;
			const installed = installedCopy(parent, name);
			dependencies.set(installed ?? dependency.directory, { ...dependency, installed });

			const copies = copiesBySource.get(dependency.directory) ?? new Set<string>();
			copiesBySource.set(dependency.directory, copies);
			if (installed) {
				copies.add(installed.replace(pnpmFile, '@file+*'));
			} else if (
				store &&
				(spec.startsWith('file:') || inject || pkg.dependenciesMeta?.[name]?.injected)
			) {
				// On a clean checkout mirror the source globs under the expected virtual-store path.
				const target = dependency.pkg.name || name;
				copies.add(path.join(store, `${target.replace('/', '+')}@file+*`, 'node_modules', target));
			}
		}
	}

	const globs = new Set<string>();
	// Inspect each source once. Installed copies can be stale until the post-migration install.
	for (const [directory, copies] of copiesBySource) {
		for (const glob of sourceGlobs(directory).globs) {
			globs.add(glob);
			for (const copy of copies) globs.add(path.join(copy, path.relative(directory, glob)));
		}
	}
	return [...globs].sort();
}
