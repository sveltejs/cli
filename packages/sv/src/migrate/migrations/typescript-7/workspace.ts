import fs from 'node:fs';
import path from 'node:path';
import { loadPackageJson, parse, type Package } from '@sveltejs/sv-utils';
import { findWorkspaceRoot } from '../../../core/workspace.ts';

type LocalPackage = { directory: string; pkg: Package };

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
	directory: string,
	name: string,
	spec: string,
	packages: Map<string, LocalPackage>
): LocalPackage | undefined {
	const workspace = spec.startsWith('workspace:');
	const target = workspace ? spec.slice('workspace:'.length) : spec;
	const localPath = target.replace(/^(file|link):/, '');
	if (localPath !== target || /^\.{1,2}[/\\]/.test(localPath)) {
		return readPackage(path.resolve(directory, localPath));
	}

	// pnpm aliases, e.g. "ui": "workspace:@org/components@*".
	const separator = target.lastIndexOf('@');
	if (workspace && separator > 0) name = target.slice(0, separator);

	// npm and Bun can link ordinary semver ranges. Match by name regardless of the
	// declared version so this also works with unresolved catalog references.
	return packages.get(name);
}

function workspacePatterns(root: string): string[] {
	const yaml = path.join(root, 'pnpm-workspace.yaml');
	if (fs.existsSync(yaml)) {
		const { data } = parse.yaml(fs.readFileSync(yaml, 'utf8'));
		const packages = data.get('packages') as { items?: Array<{ value: string }> } | undefined;
		if (Array.isArray(packages?.items)) return packages.items.map((item) => item.value);
	}

	if (!fs.existsSync(path.join(root, 'package.json'))) return [];
	const workspaces = loadPackageJson(root).data.workspaces as
		| string[]
		| { packages?: string[] }
		| undefined;
	const packages = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
	return Array.isArray(packages) ? packages : [];
}

function workspacePackages(root: string): Map<string, LocalPackage> {
	const packages = new Map<string, LocalPackage>();
	const include: string[] = [];
	const exclude = ['**/node_modules/**'];
	for (const pattern of workspacePatterns(root)) {
		if (typeof pattern !== 'string') continue;
		if (pattern.startsWith('!')) exclude.push(path.posix.join(pattern.slice(1), 'package.json'));
		else include.push(path.posix.join(pattern, 'package.json'));
	}
	if (!include.length) return packages;

	for (const file of fs.globSync(include, { cwd: root, exclude })) {
		const member = readPackage(path.resolve(root, path.dirname(file)));
		if (member?.pkg.name) packages.set(member.pkg.name, member);
	}
	return packages;
}

export function workspaceSourceGlobs(cwd: string): string[] {
	const app = readPackage(cwd);
	if (!app) return [];

	const packages = workspacePackages(findWorkspaceRoot(cwd));
	const dependencies = new Map([[app.directory, app.pkg]]);
	// Map iteration visits newly added dependencies, once per directory even through aliases or cycles.
	for (const [directory, pkg] of dependencies) {
		for (const [name, spec] of Object.entries({ ...pkg.devDependencies, ...pkg.dependencies })) {
			if (typeof spec !== 'string') continue;
			const dependency = resolveDependency(directory, name, spec, packages);
			if (dependency) dependencies.set(dependency.directory, dependency.pkg);
		}
	}

	const globs = new Set<string>();
	for (const directory of dependencies.keys()) {
		if (directory === app.directory) continue;
		// Never glob the entire package: that would also map files in its node_modules.
		const files = fs.globSync('**/*.svelte{,.js,.ts}', {
			cwd: directory,
			exclude: ['**/node_modules/**', 'dist/**', 'build/**']
		});
		for (const file of files) {
			const [first, child] = file.split(path.sep);
			globs.add(path.join(directory, first, child ? '**/*' : ''));
		}
	}
	return [...globs].sort();
}
