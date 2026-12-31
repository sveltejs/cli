import { log } from '@clack/prompts';
import {
	color,
	isVersionUnsupportedBelow,
	js,
	loadFile,
	minVersion,
	svelteConfig
} from '@sveltejs/sv-utils';
import { findTypeConfig } from '../../../core/workspace.ts';
import { isKitProject } from '../../dependencies.ts';
import { defineMigration } from '../../index.ts';
import { getSvelteVersion } from '../svelte.ts';
import { KIT_MIN_VERSION } from '../typescript-7/tasks/package-json.ts';
import { configsNeedingMapper } from '../typescript-7/tasks/tsconfig.ts';
import packageJson from './tasks/package-json.ts';

function usesSvelte5(range: string): boolean {
	try {
		return minVersion(range).startsWith('5.');
	} catch {
		// Tags and unresolved workspace versions don't guarantee Svelte 5.
		return false;
	}
}

function warnAboutUnsupportedOptions(cwd: string) {
	// A standalone Vite plugin can supply options alongside a svelte.config file.
	for (const prefix of ['vite.config.', 'svelte.config.']) {
		let config;
		try {
			config = svelteConfig.read((file) => (file.startsWith(prefix) ? loadFile(cwd, file) : null));
		} catch {
			// Don't execute dynamic configs to determine which options are enabled.
			continue;
		}
		if (!config) continue;

		const { config: options, location } = config;
		const preprocess = js.object.findProperty(options, { name: 'preprocess' })?.value;
		if (
			preprocess &&
			!(preprocess.type === 'Literal' && !preprocess.value) &&
			!(preprocess.type === 'Identifier' && preprocess.name === 'undefined') &&
			!(preprocess.type === 'ArrayExpression' && !preprocess.elements.length)
		) {
			log.warn(
				`${location.path} configures preprocessing, but @sveltejs/package 4 no longer runs preprocessors. ` +
					'If your library components need preprocessing, create a two-step process where you output preprocessed files into a tmp folder first, then run packaging on that folder.'
			);
		}

		const extensions = js.object.findProperty(options, { name: 'extensions' })?.value;
		if (
			extensions?.type === 'ArrayExpression' &&
			extensions.elements.some((item) => item?.type === 'Literal' && item.value !== '.svelte')
		) {
			log.warn(
				`${location.path} uses custom component extensions, which @sveltejs/package 4 no longer supports. ` +
					'Convert library components to .svelte files and check their exports in package.json.'
			);
		}
	}
}

export default defineMigration({
	id: 'package-4',
	changelog: 'https://svelte.dev/docs/kit/packaging#Migrating-from-version-3-to-4',
	description: 'Migrate a library to @sveltejs/package 4',
	setup: async (options) => {
		const { cwd, pkg, dependencyVersion, requires } = options;
		const deps = { ...pkg.devDependencies, ...pkg.dependencies };
		if (!deps['@sveltejs/package']) {
			throw new Error(
				`${color.command('@sveltejs/package')} is not a dependency in package.json. ` +
					`Point to a library with ${color.command('--cwd <path>')}.`
			);
		}

		const svelte = await getSvelteVersion(options);
		if (!svelte || !usesSvelte5(svelte)) {
			throw new Error(
				`@sveltejs/package 4 requires Svelte 5. Upgrade to Svelte 5 first with ${color.command('sv migrate svelte-5')}.`
			);
		}

		warnAboutUnsupportedOptions(cwd);

		// Even the --no-types library template runs svelte-kit sync before packaging.
		const kit = isKitProject(cwd, pkg) && dependencyVersion('@sveltejs/kit');
		// A shared TypeScript upgrade doesn't configure the mapper for this library's svelte-check.
		const checks =
			deps['svelte-check'] ||
			Object.values(pkg.scripts ?? {}).some((script) =>
				/\b(?:svelte-check|sv\s+check)\b/.test(script)
			);
		const needsMapper =
			checks &&
			(!dependencyVersion('@sveltejs/ts-content-mapper') ||
				configsNeedingMapper(findTypeConfig(cwd)).length > 0);
		if ((kit && isVersionUnsupportedBelow(kit, KIT_MIN_VERSION)) || needsMapper) {
			if (!deps.svelte && !kit) {
				throw new Error(
					`Add Svelte 5 as a devDependency and run ${color.command('sv migrate typescript-7')} to configure svelte-check first.`
				);
			}
			requires('typescript-7');
		}
	},
	collect: ({ tasks }) => {
		tasks.add(packageJson, { prerequisite: true });
	}
});
