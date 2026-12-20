import { isVersionUnsupportedBelow, type Package } from '@sveltejs/sv-utils';
import type { TaskRunOptions } from './index.ts';

// Even optional peers like TypeScript must be compatible when the workspace provides them.
const peers = new Set(['vite', '@sveltejs/vite-plugin-svelte', 'svelte', 'typescript']);
const commands: Record<string, string> = {
	'@sveltejs/kit': 'svelte-kit',
	'@sveltejs/package': 'svelte-package',
	'svelte-check': 'svelte-check'
};

/** A member may run a workspace-provided CLI without declaring it locally. */
export function usesDependency(pkg: Package, name: string): boolean {
	if (pkg.dependencies?.[name] || pkg.devDependencies?.[name]) return true;
	const command = commands[name];
	if (!command) return false;
	return Object.values(pkg.scripts ?? {}).some(
		(script) => typeof script === 'string' && script.split(/[\s;&|'"]+/).includes(command)
	);
}

/** Upgrade existing dependencies locally, without pulling in unrelated workspace tools. */
export function upgradeDependencies(
	{ sv, dependencyVersion }: TaskRunOptions,
	pkg: Package,
	minimumVersions: Record<string, string>
) {
	for (const [name, range] of Object.entries(minimumVersions)) {
		if (!peers.has(name) && !usesDependency(pkg, name)) continue;
		const current = dependencyVersion(name);
		if (!current || !isVersionUnsupportedBelow(current, range)) continue;
		if (pkg.dependencies?.[name]) sv.dependency(name, range);
		else sv.devDependency(name, range);
	}
}
