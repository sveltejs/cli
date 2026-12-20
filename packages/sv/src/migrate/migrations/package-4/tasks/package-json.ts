import { posix, resolve } from 'node:path';
import * as p from '@clack/prompts';
import {
	fileExists,
	isVersionUnsupportedBelow,
	minVersion,
	transforms,
	type Package
} from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';

type Target = string | null | Target[] | { [condition: string]: Target };
export type Library = Package & {
	peerDependencies?: Record<string, string>;
	exports?: Target;
	files?: string[];
	typesVersions?: Record<string, Record<string, string[]>>;
	types?: string;
	svelte?: string;
	main?: string;
	module?: string;
};

type Build = {
	input: string;
	output: string;
	preserve: boolean;
	types: boolean;
};

type Layout = { builds: Build[]; upgrading: boolean };

export default defineMigrationTask({
	id: 'package-json',
	description: 'Update dependencies and entry points for @sveltejs/package 4',
	run: ({ sv, cwd, directory }) => {
		sv.file(
			'package.json',
			transforms.json<Library>(({ data }) => {
				const layout = {
					builds: getBuilds(data.scripts, cwd, directory.lib),
					upgrading: upgrade(data, '@sveltejs/package', '^4.0.0')
				};
				upgrade(data, 'typescript', '^7.1.0');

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
				if (data.types) data.types = movePath(data.types, layout, true, isRuneModule(runtime));
				for (const field of ['svelte', 'main', 'module'] as const) {
					if (data[field]) data[field] = movePath(data[field], layout);
				}
				if (data.exports) data.exports = migrateEntry(data.exports, layout);
				const exports = data.exports;
				for (const mappings of Object.values(data.typesVersions ?? {})) {
					for (const [key, paths] of Object.entries(mappings)) {
						const entry =
							exports && typeof exports === 'object' && !Array.isArray(exports)
								? exports[`./${key}`]
								: undefined;
						mappings[key] = paths.map((path) => movePath(path, layout, true, isRuneModule(entry)));
					}
				}
			})
		);
	}
});

function upgrade(data: Library, name: string, range: string): boolean {
	const deps = data.dependencies?.[name] ? data.dependencies : (data.devDependencies ??= {});
	if (deps[name]) {
		try {
			if (!isVersionUnsupportedBelow(minVersion(deps[name]), range)) return false;
		} catch {
			// Don't overwrite e.g. a workspace catalog reference.
			p.log.warn(
				`Cannot determine the version of ${name} from ${deps[name]}. Ensure it satisfies ${range}.`
			);
			return false;
		}
	}
	deps[name] = range;
	return true;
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
				preserve: /\s(?:--preserve-output|-p)(?=\s|$)/.test(args),
				types: !/\s--no-types(?=\s|$)/.test(args)
			});
		}
	}

	// Prefer the most specific output when a library builds both dist/ and e.g. dist/extra/.
	if (!builds.length)
		builds.push({ input: resolve(cwd, lib), output: 'dist/', preserve: false, types: true });
	return builds.sort((a, b) => b.output.length - a.output.length);
}

// Components and rune modules both used .svelte.d.ts in v3. Only components change names.
function isRuneModule(target: Target | undefined): boolean {
	if (typeof target === 'string') return target.endsWith('.svelte.js');
	if (!target) return false;
	return Object.entries(target).some(
		([key, value]) => !key.startsWith('./') && isRuneModule(value)
	);
}

// A bare JS export used to resolve its adjacent declaration implicitly.
function migrateEntry(target: Target, layout: Layout): Target {
	if (typeof target !== 'string' || !target.endsWith('.js')) return migrateExports(target, layout);
	const runtime = movePath(target, layout);
	if (runtime === target) return target;
	const match = matchOutput(target, layout);
	// --no-types disables emit, but handwritten declarations are still copied.
	if (
		!match ||
		(!match.build.types && !fileExists(match.build.input, match.file.replace(/\.js$/, '.d.ts')))
	) {
		return runtime;
	}
	if (!hasSource(match.build.input, match.file)) {
		p.log.warn(
			`If ${runtime} has declarations, add an explicit "types" condition before "default" in package.json exports.`
		);
		return runtime;
	}
	return {
		types: movePath(target.replace(/\.js$/, '.d.ts'), layout, true, isRuneModule(target)),
		default: runtime
	};
}

function migrateExports(
	target: Target,
	layout: Layout,
	types = false,
	runeModule = isRuneModule(target)
): Target {
	if (typeof target === 'string') return movePath(target, layout, types, runeModule);
	if (target === null) return null;
	if (Array.isArray(target))
		return target.map((entry) => migrateExports(entry, layout, types, runeModule));

	for (const [key, value] of Object.entries(target)) {
		// Each subpath has its own set of runtime and type conditions.
		target[key] = key.startsWith('.')
			? migrateEntry(value, layout)
			: migrateExports(value, layout, types || key === 'types', runeModule);
	}
	return target;
}

function hasSource(input: string, file: string) {
	if (fileExists(input, file)) return true;
	if (file.endsWith('.js')) return fileExists(input, file.slice(0, -3) + '.ts');
	if (file.endsWith('.d.ts')) {
		const base = file.slice(0, -5);
		return (
			fileExists(input, `${base}.ts`) || fileExists(input, `${base}.js`) || fileExists(input, base)
		);
	}
	return false;
}

function matchOutput(path: string, layout: Layout) {
	const offset = path.startsWith('./') ? 2 : 0;
	const output = layout.builds.find((build) => path.startsWith(build.output, offset))?.output;
	if (!output) return;
	const prefix = path.slice(0, offset + output.length);
	const file = path.slice(prefix.length);
	// Multiple inputs may share an output. Prefer the one that owns the file,
	// and leave unrelated assets alone when the output is preserved.
	const candidates = layout.builds.filter((build) => build.output === output);
	const build =
		candidates.find((build) => hasSource(build.input, file)) ??
		candidates.find((build) => !build.preserve || file.includes('*'));
	if (build) return { build, prefix, file };
}

function movePath(path: string, layout: Layout, types = false, runeModule = false): string {
	const match = matchOutput(path, layout);
	if (!match) return path;
	const { build, prefix } = match;
	let { file } = match;
	const declaration = types || /\.d(?:\.[^./]+)?\.[cm]?ts$/.test(path);
	const directory = declaration ? 'types/' : 'src/';
	// In v3 these may be real subdirectories of the package input.
	if (!layout.upgrading && file.startsWith(directory)) return path;

	// Handwritten declarations are copied as-is, not emitted by TypeScript.
	if (file.endsWith('.svelte.d.ts') && !runeModule && !fileExists(build.input, file)) {
		file = file.replace(/\.svelte\.d\.ts$/, '.d.svelte.ts');
	}
	return prefix + directory + file;
}
