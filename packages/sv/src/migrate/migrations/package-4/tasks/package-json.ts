import { globSync } from 'node:fs';
import { posix, relative, resolve, sep } from 'node:path';
import * as p from '@clack/prompts';
import {
	fileExists,
	isVersionUnsupportedBelow,
	js,
	minVersion,
	svelteConfig,
	transforms,
	type Package
} from '@sveltejs/sv-utils';
import { defineMigrationTask, type TaskRunOptions } from '../../../index.ts';

type Target = string | null | Target[] | { [condition: string]: Target };
type Library = Package & {
	sideEffects?: boolean | string[];
	exports?: Target;
	files?: string[];
	typesVersions?: unknown;
	types?: string;
	typings?: string;
	svelte?: string;
	main?: string;
	module?: string;
};

type Build = {
	input: string;
	output: string;
	preserve: boolean;
	watch: boolean;
	files?: string[];
	types: boolean;
};

type Layout = { builds: Build[]; extensions: string[]; upgrading: boolean };

export default defineMigrationTask({
	deferWrites: true,
	id: 'package-json',
	description: 'Update dependencies and entry points for @sveltejs/package 4',
	run: (options) => {
		const { sv, cwd, directory, dependencyVersion } = options;
		sv.file(
			'package.json',
			transforms.json<Library>(({ data }) => {
				const layout = {
					builds: getBuilds(data.scripts, cwd, directory.lib),
					extensions: getExtensions(cwd),
					upgrading: upgrade(options, data, '@sveltejs/package', '^4.0.0')
				};
				upgrade(options, data, 'typescript', '^7.1.0');

				// typescript-7 registers a mapper for the project's source directory. The packager
				// reuses its include patterns, even when --input points somewhere else.
				const src = resolve(cwd, directory.src);
				for (const { input, types } of layout.builds) {
					if (
						types &&
						input !== src &&
						!input.startsWith(src + sep) &&
						dependencyVersion('@sveltejs/ts-content-mapper')
					) {
						p.log.warn(
							`Make sure the Svelte content mapper's include patterns cover ${relative(cwd, input) || '.'} or pass a separate --tsconfig to svelte-package to generate component declarations.`
						);
					}
				}

				const files = data.files?.map((pattern) => posix.normalize(`${pattern}/`));
				if (
					files &&
					layout.builds.some(({ output }) => !files.some((dir) => output.startsWith(dir)))
				) {
					p.log.warn(
						'Review "files" in package.json: include the new src/ and types/ output directories. Verify the published files with npm pack --dry-run.'
					);
				}

				const runtime = data.svelte ?? data.module ?? data.main ?? data.exports;
				for (const field of ['types', 'typings'] as const) {
					if (data[field]) data[field] = movePath(data[field], layout, true, isRuneModule(runtime));
				}
				if (data.main && !data.types && !data.typings) {
					const types = implicitTypes(data.main, layout, 'main');
					if (types) data.types = movePath(types, layout, true, isRuneModule(data.main));
				}
				for (const field of ['svelte', 'main', 'module'] as const) {
					if (data[field]) data[field] = movePath(data[field], layout);
				}
				if (Array.isArray(data.sideEffects)) {
					data.sideEffects = data.sideEffects.map((path) => {
						if (!/[*!?{[]/.test(path)) return movePath(path, layout);
						if (matchOutput(path.replace(/^!/, ''), layout)) {
							p.log.warn(
								`Review the sideEffects pattern "${path}" in package.json. Runtime files now live under src/ in the output directory.`
							);
						}
						return path;
					});
				}
				if (data.exports) data.exports = migrateEntry(data.exports, layout);
				delete data.typesVersions;
			})
		);
	}
});

function upgrade(
	{ sv, dependencyVersion }: TaskRunOptions,
	pkg: Package,
	name: string,
	range: string
): boolean {
	const current = dependencyVersion(name);
	if (current) {
		try {
			if (!isVersionUnsupportedBelow(minVersion(current), range)) return false;
		} catch {
			// Tags, paths and links aren't necessarily semver ranges.
			p.log.warn(
				`Cannot determine the version of ${name} from ${current}. Ensure it satisfies ${range}.`
			);
			return false;
		}
	}
	if ((pkg.dependencies?.[name] ?? pkg.devDependencies?.[name])?.startsWith('workspace:')) {
		throw new Error(`Update the workspace: dependency for ${name} manually to satisfy ${range}.`);
	}
	if (pkg.dependencies?.[name]) sv.dependency(name, range);
	else sv.devDependency(name, range);
	return true;
}

// svelte-package also emits files with custom component extensions as .svelte.
function getExtensions(cwd: string): string[] {
	try {
		const config = svelteConfig.read(cwd)?.config;
		const extensions = config && js.object.findProperty(config, { name: 'extensions' })?.value;
		if (extensions?.type === 'ArrayExpression') {
			return extensions.elements.flatMap((item) =>
				item?.type === 'Literal' && typeof item.value === 'string' ? [item.value] : []
			);
		}
	} catch {
		// Don't execute dynamic configs.
	}
	return [];
}

function getBuilds(scripts: Package['scripts'], cwd: string, lib: string): Build[] {
	const builds: Build[] = [];
	for (const script of Object.values(scripts ?? {})) {
		// Only consider flags on svelte-package itself, not other commands in the script.
		for (const command of script.split(/[;&|\n]/)) {
			const args = /(?:^|[\s/])svelte-package(?=\s|$)(.*)/.exec(command)?.[1];
			if (args === undefined) continue;

			const input = /\s(?:--input(?:\s+|=)|-i\s*)(?:"([^"]+)"|'([^']+)'|([^\s"']+))/.exec(args);
			const output = /\s(?:--output(?:\s+|=)|-o\s*)(?:"([^"]+)"|'([^']+)'|([^\s"']+))/.exec(args);
			builds.push({
				input: resolve(cwd, input?.[1] ?? input?.[2] ?? input?.[3] ?? lib),
				output: posix.normalize(`${output?.[1] ?? output?.[2] ?? output?.[3] ?? 'dist'}/`),
				watch: /\s(?:--watch|-w)(?=\s|$)/.test(args),
				preserve: /\s(?:--preserve-output|-p)(?=\s|$)/.test(args),
				types: !/\s--no-types(?=\s|$)/.test(args)
			});
		}
	}

	if (!builds.length)
		builds.push({
			input: resolve(cwd, lib),
			output: 'dist/',
			preserve: false,
			watch: false,
			types: true
		});
	// Prefer the most specific output, then the one-shot build over a watcher
	// that may skip types for speed.
	return builds.sort(
		(a, b) => b.output.length - a.output.length || Number(a.watch) - Number(b.watch)
	);
}

// Components and rune modules both used .svelte.d.ts in v3. Only components change names.
function isRuneModule(target: Target | undefined): boolean {
	if (typeof target === 'string') return target.endsWith('.svelte.js');
	if (!target) return false;
	return Object.entries(target).some(
		([key, value]) => !key.startsWith('./') && isRuneModule(value)
	);
}

// JS entries in main and exports used to resolve their adjacent declarations implicitly.
function implicitTypes(path: string, layout: Layout, field: 'main' | 'exports') {
	const match = matchOutput(path, layout);
	if (!match) return;
	const { build, candidates, file } = match;
	const extension = /\.([cm]?)js$/;
	if (!extension.test(file) && !file.endsWith('*')) return;

	// Handwritten declarations are copied even with --no-types or when a separate
	// build step provides the JavaScript that used to sit alongside them.
	if (!build?.types) {
		const declaration = file.replace(extension, '.d.$1ts');
		if (!candidates.some((other) => hasInput(other, declaration, 'declaration'))) return;
	} else if (!file.includes('*') && !hasSource(build, file)) {
		const hint = field === 'main' ? 'field' : 'condition before the runtime conditions in exports';
		p.log.warn(`If ${path} has declarations, add an explicit "types" ${hint} in package.json.`);
		return;
	}

	// For a pass-through wildcard TypeScript substitutes the extension itself.
	return path.replace(extension, '.d.$1ts');
}

// When "*" captures "Button.svelte", "*.d.ts" can no longer describe both
// components and ordinary modules. Keep the generic rule and specialize components.
function splitComponentWildcard(
	entries: Record<string, Target>,
	key: string,
	value: Target,
	layout: Layout
) {
	if (!key.endsWith('*') || !value || typeof value !== 'object' || Array.isArray(value)) return;
	const { types, ...runtime } = value;
	if (typeof types !== 'string' || !types.endsWith('*.d.ts')) return;
	const path = types.slice(0, -5);
	const paths = Object.values(runtime);
	if (!paths.includes(path) || !matchOutput(`${path}.svelte`, layout)?.build?.types) return;
	const component = `${key}.svelte`;
	if (component in entries) return;
	if (!paths.every((target) => target === path)) {
		p.log.warn(
			`Add a separate ${component} export for components using *.d.svelte.ts declarations.`
		);
		return;
	}
	for (const condition of Object.keys(runtime)) runtime[condition] = `${path}.svelte`;
	entries[component] = migrateEntry({ types: `${path}.svelte.d.ts`, ...runtime }, layout);
}

// Infer types only where no parent condition already supplies them.
type Mode = 'infer' | 'runtime' | 'types' | 'rune-types';
function migrateEntry(target: Target, layout: Layout, mode: Mode = 'infer'): Target {
	if (target === null) return null;
	if (typeof target === 'string') {
		const moved = movePath(
			target,
			layout,
			mode === 'types' || mode === 'rune-types',
			mode === 'rune-types'
		);
		const declaration = mode === 'infer' && implicitTypes(target, layout, 'exports');
		return declaration
			? { types: movePath(declaration, layout, true, isRuneModule(target)), default: moved }
			: moved;
	}
	if (Array.isArray(target)) return target.map((entry) => migrateEntry(entry, layout, mode));

	// A shared declaration is safe only if every condition uses the same default.
	// Otherwise infer types inside each branch, preserving import/require restrictions.
	if (mode === 'infer') {
		const path = target.default;
		if ('types' in target) mode = 'runtime';
		else if (typeof path === 'string' && Object.values(target).every((value) => value === path)) {
			const declaration = implicitTypes(path, layout, 'exports');
			if (declaration) target = { types: declaration, ...target };
			mode = 'runtime';
		}
	}
	const types = target.types;
	for (const [key, value] of Object.entries(target)) {
		if (key.startsWith('.')) splitComponentWildcard(target, key, value, layout);
		let childMode = mode;
		if (key === 'types') childMode = isRuneModule(target) ? 'rune-types' : 'types';
		// For a capture like foo.js, *.d.ts means foo.js.d.ts. TypeScript used to
		// fall through to the runtime condition and find the adjacent foo.d.ts.
		else if (typeof value === 'string' && value.endsWith('*') && types === `${value}.d.ts`)
			childMode = 'infer';
		target[key] = migrateEntry(value, layout, childMode);
	}
	return target;
}

const declarationFile = /\.d(?:\.[^./]+)?\.[cm]?ts$/;

// Unlike filesystem globs, a package export's * can capture nested paths.
// Only enumerate inputs for wildcard exports, and share the scan across entries.
function hasInput(build: Build, file: string, kind?: 'runtime' | 'declaration'): boolean {
	if (!file.includes('*')) return fileExists(build.input, file);
	build.files ??= globSync('**/*', {
		cwd: build.input,
		withFileTypes: true,
		exclude: ['**/node_modules/**']
	})
		.filter((entry) => !entry.isDirectory())
		.map((entry) =>
			relative(build.input, resolve(entry.parentPath, entry.name)).split(sep).join('/')
		);
	const [prefix, suffix] = file.split('*');
	return build.files.some((name) => {
		if (!name.startsWith(prefix) || !name.endsWith(suffix)) return false;
		// A handwritten *.d.ts matches *.ts but does not produce a runtime *.js.
		return !kind || declarationFile.test(name) === (kind === 'declaration');
	});
}

function hasSource(build: Build, file: string, extensions: string[] = [], types = false): boolean {
	if (hasInput(build, file, types ? undefined : 'runtime')) return true;
	if (file.endsWith('.svelte'))
		return extensions.some((ext) => hasInput(build, file.slice(0, -7) + ext));
	if (file.endsWith('.js')) return hasInput(build, file.slice(0, -3) + '.ts', 'runtime');
	if (file.endsWith('.d.ts')) {
		const base = file.slice(0, -5);
		return (
			hasSource(build, `${base}.js`) ||
			((base.endsWith('.svelte') || base.endsWith('*')) && hasInput(build, base))
		);
	}
	if (/\.d\.[cm]ts$/.test(file)) return hasInput(build, file.replace(/\.d\.([cm])ts$/, '.$1js'));
	return false;
}

function matchOutput(path: string, layout: Layout, types = false) {
	const offset = path.startsWith('./') ? 2 : 0;
	const output = layout.builds.find((build) => path.startsWith(build.output, offset))?.output;
	if (!output) return;
	const prefix = path.slice(0, offset + output.length);
	const file = path.slice(prefix.length);
	const declaration = types || declarationFile.test(path);
	const directory = declaration ? 'types/' : 'src/';
	const candidates = layout.builds.filter((build) => build.output === output);
	const source = candidates.find((build) => hasSource(build, file, layout.extensions, declaration));

	// A sibling may have upgraded a shared catalog without touching this manifest.
	// Only double a prefix if it uniquely identifies a real v3 input subdirectory.
	if (!layout.upgrading && file.startsWith(directory)) {
		if (!source) return;
		const stripped = file.slice(directory.length);
		if (candidates.some((build) => hasSource(build, stripped, layout.extensions, declaration))) {
			p.log.warn(
				`Left ${path} unchanged because both ${file} and ${stripped} match package inputs. Check the output path manually.`
			);
			return;
		}
	}

	// Leave unmatched assets alone: other build steps can add them even to a clean output.
	const build =
		source ??
		candidates.find(
			(build) => !build.preserve && !file.includes('*') && !fileExists(build.input, '.')
		);
	return { build, candidates, prefix, file, directory };
}

function movePath(path: string, layout: Layout, types = false, runeModule = false): string {
	const match = matchOutput(path, layout, types);
	if (!match) return path;
	const { build, prefix, directory } = match;
	let { file } = match;
	if (!build) {
		p.log.warn(
			`Left ${path} unchanged because no matching package input was found. Update it manually if it points to svelte-package output.`
		);
		return path;
	}

	if (build.types && !runeModule && file.endsWith('.svelte.d.ts')) {
		const base = file.slice(0, -5);
		// A type-only export may have no runtime condition to identify a rune module.
		if (hasInput(build, base) || (!hasInput(build, file) && !hasSource(build, `${base}.js`))) {
			file = file.replace(/\.svelte\.d\.ts$/, '.d.svelte.ts');
		}
	}
	return prefix + directory + file;
}
