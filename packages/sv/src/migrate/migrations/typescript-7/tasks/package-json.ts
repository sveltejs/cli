import fs from 'node:fs';
import path from 'node:path';
import {
	isRangeWithin,
	isVersionUnsupportedBelow,
	js,
	parse,
	transforms,
	Walker,
	type AstTypes,
	type Package,
	type SvelteAst
} from '@sveltejs/sv-utils';
import { createCatalogResolver } from '../../../catalogs.ts';
import { defineMigrationTask } from '../../../index.ts';

const CONTENT_MAPPER_PACKAGE = '@sveltejs/ts-content-mapper';
const CONTENT_MAPPER_MIN_VERSION = '^0.2.0';
const TYPESCRIPT_MIN_VERSION = '^7.1.0';
const NATIVE_TS_PACKAGES = ['@typescript/native-preview', '@typescript/native'] as const;

// Only bumped when already installed, never added.
const OPTIONAL_MIN_VERSIONS = {
	'@sveltejs/kit': '^3.5.0',
	svelte: '^5.60.0',
	'svelte-check': '^4.8.0'
} as const;

export const minimumVersions: Record<string, string> = {
	[CONTENT_MAPPER_PACKAGE]: CONTENT_MAPPER_MIN_VERSION,
	typescript: TYPESCRIPT_MIN_VERSION,
	...OPTIONAL_MIN_VERSIONS
};

const SOURCE_FILE_GLOB = '**/*.{js,ts,mjs,mts,cjs,cts,jsx,tsx,svelte}';
const SOURCE_FILE_EXCLUDES = [
	'node_modules/**',
	'**/node_modules/**',
	'.!(storybook)/**',
	'**/.!(storybook)/**',
	'build/**',
	'dist/**',
	'**/*.snapshot.*',
	'**/*.actual.*'
];

export default defineMigrationTask({
	id: 'package-json',
	description: 'Update package.json dependencies for TypeScript 7',
	run: ({ sv, cwd, dependencyVersion: declaredVersion }) => {
		sv.file(
			'package.json',
			transforms.json<Package>(({ content, data }) => {
				if (!content) return false;

				let changed = false;
				const resolve = createCatalogResolver(cwd);
				const dependencyVersion = (name: string) => resolve(name, declaredVersion(name));

				const setDependency = (name: string, range: string) => {
					const section = data.dependencies?.[name] ? 'dependencies' : 'devDependencies';
					data[section] ??= {};
					const declared = data[section][name];
					// Catalog ranges are updated in the workspace, never inlined here.
					if (declared?.startsWith('catalog:') || (declared && isRangeWithin(declared, range)))
						return;
					data[section][name] = range;
					changed = true;
				};

				// `@sveltejs/ts-content-mapper` is always required for TypeScript 7.1+
				const contentMapperVersion = dependencyVersion(CONTENT_MAPPER_PACKAGE);
				if (
					!contentMapperVersion ||
					isVersionUnsupportedBelow(contentMapperVersion, CONTENT_MAPPER_MIN_VERSION)
				) {
					setDependency(CONTENT_MAPPER_PACKAGE, CONTENT_MAPPER_MIN_VERSION);
				}

				// Remove `@typescript/native-preview` / `@typescript/native` if only in package.json (not imported in code),
				// and drop obsolete `--tsgo` / `--tsgo-experimental-api` flags from `svelte-check` scripts.
				let removedNativePackage = false;
				for (const nativePkg of NATIVE_TS_PACKAGES) {
					const hasNativePkgInPkg = Boolean(
						data.devDependencies?.[nativePkg] || data.dependencies?.[nativePkg]
					);
					if (hasNativePkgInPkg && !isPackageImportedInProject(cwd, nativePkg)) {
						if (data.devDependencies?.[nativePkg]) {
							delete data.devDependencies[nativePkg];
							changed = true;
							removedNativePackage = true;
						}
						if (data.dependencies?.[nativePkg]) {
							delete data.dependencies[nativePkg];
							changed = true;
							removedNativePackage = true;
						}
					}
				}

				if (removedNativePackage && data.scripts) {
					for (const [scriptName, scriptCommand] of Object.entries(data.scripts)) {
						if (typeof scriptCommand !== 'string') continue;
						const updated = stripTsgoFlagsFromSvelteCheck(scriptCommand);
						if (updated !== scriptCommand) {
							data.scripts[scriptName] = updated;
							changed = true;
						}
					}
				}

				// Bump `typescript` to 7.1+, or install it when neither `tsrs` nor a kept `@typescript/native` is used
				const hasKeptNativeAlias = Boolean(
					data.devDependencies?.['@typescript/native'] || data.dependencies?.['@typescript/native']
				);
				const tsVersion = dependencyVersion('typescript');
				if (tsVersion) {
					if (isVersionUnsupportedBelow(tsVersion, TYPESCRIPT_MIN_VERSION)) {
						setDependency('typescript', TYPESCRIPT_MIN_VERSION);
					}
				} else if (!dependencyVersion('tsrs') && !hasKeptNativeAlias) {
					setDependency('typescript', TYPESCRIPT_MIN_VERSION);
				}

				// Bump Svelte, SvelteKit, and svelte-check when installed
				for (const [name, minRange] of Object.entries(OPTIONAL_MIN_VERSIONS)) {
					if (!data.dependencies?.[name] && !data.devDependencies?.[name]) continue;
					const current = dependencyVersion(name);
					if (current && isVersionUnsupportedBelow(current, minRange)) {
						setDependency(name, minRange);
					}
				}

				if (!changed) return false;

				if (data.dependencies) data.dependencies = alphabetizeRecord(data.dependencies);
				if (data.devDependencies) data.devDependencies = alphabetizeRecord(data.devDependencies);
			})
		);
	}
});

function alphabetizeRecord(obj: Record<string, string>): Record<string, string> {
	const ordered: Record<string, string> = {};
	for (const [key, value] of Object.entries(obj).sort(([a], [b]) => a.localeCompare(b))) {
		ordered[key] = value;
	}
	return ordered;
}

/**
 * Strips `--tsgo` and `--tsgo-experimental-api` flags from `svelte-check` invocations
 * within a package.json script command, leaving unrelated chained commands untouched.
 */
export function stripTsgoFlagsFromSvelteCheck(command: string): string {
	// Split preserving shell command separators (`&&`, `||`, `;`, `|`)
	const parts = command.split(/(\s*(?:&&|\|\||[;|])\s*)/);
	let changed = false;

	for (let i = 0; i < parts.length; i += 2) {
		const segment = parts[i];
		if (!/\bsvelte-check\b/.test(segment)) continue;

		const cleaned = segment
			.replace(/(?:^|\s)--tsgo(?:-experimental-api)?(?=$|\s)/g, '')
			.replace(/[ \t]{2,}/g, ' ')
			.trim();
		if (cleaned !== segment.trim()) {
			// Preserve leading/trailing single space only if it existed around a separator
			const leadingSpace = /^[ \t]+/.exec(segment)?.[0] ?? '';
			const trailingSpace = /[ \t]+$/.exec(segment)?.[0] ?? '';
			parts[i] = `${leadingSpace}${cleaned}${trailingSpace}`;
			changed = true;
		}
	}

	return changed ? parts.join('').trim() : command;
}

function isPackageImportedInProject(cwd: string, packageName: string): boolean {
	const files = fs.globSync(SOURCE_FILE_GLOB, {
		cwd,
		exclude: SOURCE_FILE_EXCLUDES
	});

	for (const relativeFile of files) {
		const fullPath = path.join(cwd, relativeFile);
		let content: string;
		try {
			if (!fs.statSync(fullPath).isFile()) continue;
			content = fs.readFileSync(fullPath, 'utf8');
		} catch {
			continue;
		}

		if (!content.includes(packageName)) continue;

		if (fileImportsPackage(content, relativeFile, packageName)) {
			return true;
		}
	}

	return false;
}

function matchesPackageSpecifier(specifier: string, packageName: string): boolean {
	return specifier === packageName || specifier.startsWith(`${packageName}/`);
}

function fileImportsPackage(content: string, filePath: string, packageName: string): boolean {
	try {
		if (filePath.endsWith('.svelte')) {
			const { ast } = parse.svelte(content);
			if (ast.module && programImportsPackage(ast.module.content, packageName)) return true;
			if (ast.instance && programImportsPackage(ast.instance.content, packageName)) return true;
			if (commentsImportPackage(ast.comments, packageName)) return true;
			return false;
		}

		const { ast, comments } = parse.script(content);
		return (
			programImportsPackage(ast, packageName) || commentsImportPackage(comments.list(), packageName)
		);
	} catch {
		// Conservative fallback when a file cannot be parsed: look for import/require/export-from syntax
		const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		return new RegExp(
			`(?:\\b(?:import|export)\\b[^;\\n]*\\bfrom\\s*|\\b(?:import|require)\\s*\\(\\s*)['"]${escaped}(?:/[^'"]*)?['"]`
		).test(content);
	}
}

function programImportsPackage(ast: AstTypes.Program, packageName: string): boolean {
	const foundImports = js.imports.findAll(ast);
	if (foundImports.some((item) => matchesPackageSpecifier(item.source, packageName))) {
		return true;
	}

	let imported = false;
	Walker.walk(ast as AstTypes.Node, null, {
		ExportNamedDeclaration(node, { next, stop }) {
			if (
				typeof node.source?.value === 'string' &&
				matchesPackageSpecifier(node.source.value, packageName)
			) {
				imported = true;
				stop();
				return;
			}
			next();
		},
		ExportAllDeclaration(node, { stop }) {
			if (
				typeof node.source?.value === 'string' &&
				matchesPackageSpecifier(node.source.value, packageName)
			) {
				imported = true;
				stop();
			}
		},
		CallExpression(node, { next, stop }) {
			const [arg] = node.arguments;
			if (
				node.callee.type === 'Identifier' &&
				node.callee.name === 'require' &&
				arg?.type === 'Literal' &&
				typeof arg.value === 'string' &&
				matchesPackageSpecifier(arg.value, packageName)
			) {
				imported = true;
				stop();
				return;
			}
			next();
		}
	});

	if (imported) return true;

	return hasTsImportType(ast, packageName);
}

function hasTsImportType(node: unknown, packageName: string): boolean {
	if (!node || typeof node !== 'object') return false;
	if (Array.isArray(node)) return node.some((child) => hasTsImportType(child, packageName));

	const record = node as Record<string, unknown>;
	if (record.type === 'TSImportType') {
		const argument = record.argument as { value?: unknown } | undefined;
		if (
			typeof argument?.value === 'string' &&
			matchesPackageSpecifier(argument.value, packageName)
		) {
			return true;
		}
	}

	for (const value of Object.values(record)) {
		if (hasTsImportType(value, packageName)) return true;
	}
	return false;
}

function commentsImportPackage(
	comments: readonly SvelteAst.JSComment[],
	packageName: string
): boolean {
	const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const pattern = new RegExp(
		`(?:import\\s*\\(\\s*|@import\\b[^\\n]*\\bfrom\\s*)['"]${escaped}(?:/[^'"]*)?['"]`
	);
	return comments.some((comment) => pattern.test(comment.value));
}
