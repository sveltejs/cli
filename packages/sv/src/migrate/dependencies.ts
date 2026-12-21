import {
	isVersionUnsupportedBelow,
	loadFile,
	svelteConfig,
	type Package
} from '@sveltejs/sv-utils';
import type { TaskRunOptions } from './index.ts';

/** An inherited Kit dependency alone doesn't make every workspace member a Kit app. */
export function isKitProject(cwd: string, pkg: Package): boolean {
	if (pkg.dependencies?.['@sveltejs/kit'] || pkg.devDependencies?.['@sveltejs/kit']) return true;
	// Only look for the Kit plugin: a plain svelte.config.js can coexist with vite.config.js.
	const location = svelteConfig.find((file) =>
		file.startsWith('vite.config.') ? loadFile(cwd, file) : null
	);
	return location !== null && !location.standalone;
}

/** Override outdated inherited versions locally, leaving the workspace root alone. */
export function upgradeDependencies(
	{ sv, cwd, dependencyVersion }: TaskRunOptions,
	pkg: Package,
	minimumVersions: Record<string, string>
) {
	for (const [name, range] of Object.entries(minimumVersions)) {
		// Adding Kit to a non-Kit member would change task selection on the next run.
		if (name === '@sveltejs/kit' && !isKitProject(cwd, pkg)) continue;
		const current = dependencyVersion(name);
		if (!current || !isVersionUnsupportedBelow(current, range)) continue;
		if (pkg.dependencies?.[name]) sv.dependency(name, range);
		else sv.devDependency(name, range);
	}
}
