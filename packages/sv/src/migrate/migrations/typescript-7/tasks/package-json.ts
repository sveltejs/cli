import fs from 'node:fs';
import path from 'node:path';
import {
	isVersionUnsupportedBelow,
	js,
	loadPackageJson,
	parse,
	transforms,
	Walker,
	type AstTypes,
	type Package,
	type SvelteAst
} from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';

const CONTENT_MAPPER_PACKAGE = '@sveltejs/ts-content-mapper';
const CONTENT_MAPPER_MIN_VERSION = '^0.2.0';
const TYPESCRIPT_MIN_VERSION = '^7.1.0';
export const NATIVE_TS_PACKAGES = ['@typescript/native-preview', '@typescript/native'] as const;

// Only bumped when already installed, never added.
const OPTIONAL_MIN_VERSIONS = {
	'@sveltejs/kit': '^3.5.0',
	svelte: '^5.60.0',
	'svelte-check': '^4.8.0'
} as const;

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

// Keep the import scan local to this migration run. Only remove unused native packages
// after the dependency updates have been finalized successfully.
export function createPackageJsonTasks() {
	let unusedNativePackages: string[] = [];

	const packageJson = defineMigrationTask({
		id: 'package-json',
		description: 'Update package.json dependencies for TypeScript 7',
		run: ({ sv, cwd, dependencyVersion }) => {
			const { data: pkg } = loadPackageJson(cwd);
			const setDependency = (name: string, range: string) => {
				if (pkg.dependencies?.[name]) sv.dependency(name, range);
				else sv.devDependency(name, range);
			};

			// tsconfig also needs to know about tsrs, even when TypeScript is already installed.
			const tsrs = dependencyVersion('tsrs');
			const typescript = dependencyVersion('typescript');
			const mapper = dependencyVersion(CONTENT_MAPPER_PACKAGE);
			if (!mapper || isVersionUnsupportedBelow(mapper, CONTENT_MAPPER_MIN_VERSION)) {
				setDependency(CONTENT_MAPPER_PACKAGE, CONTENT_MAPPER_MIN_VERSION);
			}

			for (const [name, range] of Object.entries(OPTIONAL_MIN_VERSIONS)) {
				if (!pkg.dependencies?.[name] && !pkg.devDependencies?.[name]) continue;
				const current = dependencyVersion(name);
				if (current && isVersionUnsupportedBelow(current, range)) setDependency(name, range);
			}

			const nativePackages = NATIVE_TS_PACKAGES.filter(
				(name) => pkg.devDependencies?.[name] || pkg.dependencies?.[name]
			);
			unusedNativePackages = findUnusedNativePackages(cwd, nativePackages);
			const keepsNativeAlias =
				nativePackages.includes('@typescript/native') &&
				!unusedNativePackages.includes('@typescript/native');
			if (
				typescript
					? isVersionUnsupportedBelow(typescript, TYPESCRIPT_MIN_VERSION)
					: !tsrs && !keepsNativeAlias
			) {
				setDependency('typescript', TYPESCRIPT_MIN_VERSION);
			}
		}
	});

	const removeNative = defineMigrationTask({
		id: 'remove-native',
		description: 'Remove unused native TypeScript packages and obsolete svelte-check flags',
		run: ({ sv }) => {
			if (!unusedNativePackages.length) return;
			sv.file(
				'package.json',
				transforms.json<Package>(({ data }) => {
					for (const name of unusedNativePackages) {
						delete data.devDependencies?.[name];
						delete data.dependencies?.[name];
					}
					if (data.scripts) {
						for (const [name, command] of Object.entries(data.scripts)) {
							if (typeof command === 'string') {
								data.scripts[name] = stripTsgoFlagsFromSvelteCheck(command);
							}
						}
					}
				})
			);
		}
	});

	return { packageJson, removeNative };
}

export default createPackageJsonTasks().packageJson;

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

function findUnusedNativePackages(cwd: string, packages: string[]): string[] {
	if (!packages.length) return [];
	const unused = new Set(packages);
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

		for (const name of unused) {
			if (content.includes(name) && fileImportsPackage(content, relativeFile, name)) {
				unused.delete(name);
			}
		}
		if (!unused.size) break;
	}

	return [...unused];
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
