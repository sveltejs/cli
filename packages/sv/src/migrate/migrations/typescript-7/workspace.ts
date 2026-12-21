import fs from 'node:fs';
import path from 'node:path';
import { loadPackageJson, parse, type AgentName, type Package } from '@sveltejs/sv-utils';
import * as walk from 'empathic/walk';
import { findWorkspaceRoot } from '../../../core/workspace.ts';

type LocalPackage = {
	directory: string;
	// Relative file: specs in an installed copy still refer to its source directory.
	source?: string;
	pkg: Package & {
		optionalDependencies?: Record<string, string>;
		peerDependencies?: Record<string, string>;
	};
};

function readPackage(directory: string, allowInstalled = false): LocalPackage | undefined {
	try {
		directory = fs.realpathSync(directory);
		if (!allowInstalled && directory.split(path.sep).includes('node_modules')) return;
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
	const localPath = target.replace(/^(file|link|portal):/, '');
	if (localPath !== target || /^\.{1,2}[/\\]/.test(localPath)) {
		return readPackage(path.resolve(parent.source ?? parent.directory, localPath));
	}

	// pnpm aliases, e.g. "ui": "workspace:@org/components@*".
	const separator = target.lastIndexOf('@');
	if (workspace && separator > 0) name = target.slice(0, separator);

	// npm and Bun can link ordinary semver ranges. Match by name regardless of the
	// declared version so this also works with unresolved catalog references.
	return packages.get(name);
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

function readWorkspace(root: string) {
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

	return packages;
}

// A package's exports can re-export components outside the entry point's directory.
// Never widen a glob across a package boundary or a declaration-backed component.
// TypeScript prefers mapped implementations over their public declarations.
function sourceGlobs(directory: string, root = true): { globs: string[]; canGlob: boolean } {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(directory, { withFileTypes: true });
	} catch {
		// Don't widen a glob across a directory we couldn't inspect.
		return { globs: [], canGlob: false };
	}
	const names = new Set(entries.map((entry) => entry.name));
	if (!root && names.has('package.json')) {
		// Build tools sometimes emit a manifest just to set the module format.
		const nested = readPackage(directory, true)?.pkg;
		if (!nested || !('type' in nested) || Object.keys(nested).length !== 1) {
			return { globs: [], canGlob: false };
		}
	}

	const globs: string[] = [];
	let canGlob = !root;
	for (const entry of entries) {
		const name = entry.name;
		if (name.startsWith('.')) {
			if (entry.isDirectory() || name.endsWith('.svelte')) canGlob = false;
			continue;
		}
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
			if (
				name.endsWith('.d.svelte.ts') ||
				names.has(`${name}.d.ts`) ||
				(name.endsWith('.svelte') && names.has(name.replace(/\.svelte$/, '.d.svelte.ts')))
			) {
				canGlob = false;
			} else {
				globs.push(file);
			}
		}
	}
	if (canGlob && globs.length) return { globs: [path.join(directory, '**/*')], canGlob };
	return { globs, canGlob };
}

// A file: dependency may be copied instead of linked. Only include an observed,
// project-local copy, never a global store path or every installed version by name.
function installedCopy(root: string, parent: string, name: string) {
	if (parent !== root && !parent.startsWith(root + path.sep)) return;
	for (const directory of walk.up(parent, { last: root })) {
		const local = path.join(directory, 'node_modules', name);
		if (!fs.existsSync(local)) continue;
		const copy = readPackage(local, true);
		if (!copy || !copy.directory.startsWith(root + path.sep)) return;
		if (copy.directory.split(path.sep).includes('node_modules')) return copy;
		return;
	}
}

export function workspaceSourceGlobs(cwd: string, packageManager: AgentName): string[] {
	const app = readPackage(cwd);
	if (!app) return [];

	cwd = app.directory;
	const root = findWorkspaceRoot(cwd, packageManager);
	const packages = readWorkspace(root);
	const dependencies = new Map<string, LocalPackage>();

	function collect(parent: LocalPackage, seen?: Set<string>) {
		const { pkg } = parent;
		const specs = {
			...pkg.peerDependencies,
			...pkg.devDependencies,
			...pkg.dependencies,
			...pkg.optionalDependencies
		};
		for (const [name, spec] of Object.entries(specs)) {
			if (typeof spec !== 'string' || seen?.has(name)) continue;
			seen?.add(name);
			const dependency = resolveDependency(parent, name, spec, packages);
			if (!dependency || dependency.directory === cwd) continue;
			dependencies.set(dependency.directory, dependency);
			if (!spec.startsWith('file:')) continue;
			const copy = installedCopy(root, parent.directory, name);
			if (copy) dependencies.set(copy.directory, { ...copy, source: dependency.directory });
		}
	}

	// As in createWorkspace, nearer manifests take precedence. Keep the declaring
	// directory for relative paths, but don't scan an ancestor as a dependency.
	const seen = new Set<string>();
	for (const directory of walk.up(cwd, { last: root })) {
		const parent = directory === cwd ? app : readPackage(directory);
		if (parent) collect(parent, seen);
	}

	// Map iteration visits newly added dependencies once, even through aliases or cycles.
	const globs = new Set<string>();
	for (const dependency of dependencies.values()) {
		collect(dependency);
		for (const glob of sourceGlobs(dependency.directory).globs) {
			// The migration can upgrade several pnpm peers. Keep the file: source
			// and peer names, but don't pin their pre-migration versions.
			globs.add(
				dependency.source
					? glob.replace(/@file\+[^/\\]+(?=[/\\]node_modules[/\\])/g, (segment) =>
							segment.replace(/(_@?[^@]+@)\d+\.\d+\.\d+[^_]*/g, '$1*')
						)
					: glob
			);
		}
	}
	return [...globs].sort();
}
