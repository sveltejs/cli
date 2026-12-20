import { posix } from 'node:path';
import { isVersionUnsupportedBelow, transforms, type Package } from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';

type Target = string | null | Target[] | { [condition: string]: Target };
export type Library = Package & {
	peerDependencies?: Record<string, string>;
	exports?: Target;
	types?: string;
	svelte?: string;
	main?: string;
	module?: string;
};

export default defineMigrationTask({
	id: 'package-json',
	description: 'Update dependencies and entry points for @sveltejs/package 4',
	run: ({ sv }) => {
		sv.file(
			'package.json',
			transforms.json<Library>(({ data }) => {
				for (const [name, range] of Object.entries({
					'@sveltejs/package': '^4.0.0',
					typescript: '^7.1.0'
				})) {
					const deps = data.dependencies?.[name]
						? data.dependencies
						: (data.devDependencies ??= {});
					if (!deps[name] || isVersionUnsupportedBelow(deps[name], range)) deps[name] = range;
				}

				const outputs = getOutputDirectories(data.scripts);
				const runtime = data.svelte ?? data.module ?? data.main ?? data.exports;
				if (data.types) data.types = movePath(data.types, outputs, true, isRuneModule(runtime));
				for (const field of ['svelte', 'main', 'module'] as const) {
					if (data[field]) data[field] = movePath(data[field], outputs);
				}
				if (data.exports) data.exports = migrateExports(data.exports, outputs);
			})
		);
	}
});

function getOutputDirectories(scripts: Package['scripts']): string[] {
	const outputs = new Set<string>();
	for (const script of Object.values(scripts ?? {})) {
		// Only consider flags on svelte-package itself, not other commands in the script.
		for (const command of script.split(/[;&|\n]/)) {
			const args = /(?:^|[\s/])svelte-package(?=\s|$)(.*)/.exec(command)?.[1];
			if (args === undefined) continue;

			const match = /\s(?:--output(?:\s+|=)|-o\s*)(?:"([^"]+)"|'([^']+)'|([^\s"']+))/.exec(args);
			const output = match?.[1] ?? match?.[2] ?? match?.[3] ?? 'dist';
			outputs.add(posix.normalize(`${output}/`));
		}
	}

	// Prefer the most specific output when a library builds both dist/ and e.g. dist/extra/.
	return outputs.size ? [...outputs].sort((a, b) => b.length - a.length) : ['dist/'];
}

// Components and rune modules both used .svelte.d.ts in v3. Only components change names.
function isRuneModule(target: Target | undefined): boolean {
	if (typeof target === 'string') return target.endsWith('.svelte.js');
	if (!target) return false;
	return Object.entries(target).some(
		([key, value]) => !key.startsWith('./') && isRuneModule(value)
	);
}

function migrateExports(
	target: Target,
	outputs: string[],
	types = false,
	runeModule = isRuneModule(target)
): Target {
	if (typeof target === 'string') return movePath(target, outputs, types, runeModule);
	if (target === null) return null;
	if (Array.isArray(target))
		return target.map((entry) => migrateExports(entry, outputs, types, runeModule));

	for (const [key, value] of Object.entries(target)) {
		// Each subpath has its own set of runtime and type conditions.
		target[key] = key.startsWith('.')
			? migrateExports(value, outputs)
			: migrateExports(value, outputs, types || key === 'types', runeModule);
	}
	return target;
}

function movePath(path: string, outputs: string[], types = false, runeModule = false): string {
	const offset = path.startsWith('./') ? 2 : 0;
	const output = outputs.find((dir) => path.startsWith(dir, offset));
	if (!output) return path;
	const prefix = path.slice(0, offset + output.length);

	const declaration = types || /\.d(?:\.[^./]+)?\.[cm]?ts$/.test(path);
	const directory = declaration ? 'types/' : 'src/';
	let file = path.slice(prefix.length);
	if (!file.startsWith(directory)) file = directory + file;
	if (!runeModule) file = file.replace(/\.svelte\.d\.ts$/, '.d.svelte.ts');
	return prefix + file;
}
