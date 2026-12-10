import { downloadJson } from '@sveltejs/sv-utils';

const BLOCKLIST_URL =
	'https://raw.githubusercontent.com/sveltejs/cli/refs/heads/main/packages/sv/blocklist.json';

export type PackageBlocklist = { npm_names: string[] };

let blocklistPromise: Promise<PackageBlocklist> | undefined;
/** fetched at runtime, so a blocked add-on can be removed without an `sv` release */
export function getBlocklist(): Promise<PackageBlocklist> {
	return (blocklistPromise ??= downloadJson(BLOCKLIST_URL));
}

export function isBlocklisted(blocklist: PackageBlocklist, name: string): boolean {
	return blocklist.npm_names.includes(name);
}

/* these names reach a command line, so a leading `-` (read as a flag) is not allowed */
export const REGEX_NPM_NAME = /^(?:@[a-z0-9~][a-z0-9-._~]*\/)?[a-z0-9~][a-z0-9-._~]*$/;

export type NpmSpecifier = { packageName: string; tag: string };

/**
 * Parses an npm specifier into a package name and tag.
 * Scoped shorthand is expanded: `@scope` becomes `@scope/sv`.
 * Missing tags default to `latest`: `name`, `name@1.2.3`, `@scope/name` or `@scope/name@1.2.3`.
 */
export function parseNpmSpecifier(specifier: string): NpmSpecifier {
	const normalized =
		specifier.startsWith('@') && !specifier.includes('/') ? specifier + '/sv' : specifier;

	if (normalized.startsWith('@')) {
		// Scoped: @scope/name or @scope/name@version
		const slashIndex = normalized.indexOf('/');
		const afterSlash = normalized.slice(slashIndex + 1);
		const [name, tag = 'latest'] = afterSlash.split('@');
		return { packageName: normalized.slice(0, slashIndex + 1) + name, tag };
	}

	// Unscoped: name or name@version
	const [name, tag = 'latest'] = normalized.split('@');
	return { packageName: name, tag };
}

/**
 * Parses an import path into a package name and version, discarding the subpath.
 * Handles `name`, `name/subpath`, `name@1.2.3/subpath`, `@scope/name`, `@scope/name/subpath`
 * and `@scope/name@1.2.3/subpath`. Missing versions default to `latest`.
 */
export function parseImportPath(importPath: string): NpmSpecifier {
	// the name portion is the first two segments for scoped packages, otherwise the first one
	const nameEnd = importPath.startsWith('@') ? 2 : 1;
	return parseNpmSpecifier(importPath.split('/').slice(0, nameEnd).join('/'));
}

export function npmPackageUrl(packageName: string): string {
	return `https://www.npmjs.com/package/${packageName}`;
}

export function registryPackageUrl(packageName: string, tag: string): string {
	return `https://registry.npmjs.org/${packageName}/${tag}`;
}
