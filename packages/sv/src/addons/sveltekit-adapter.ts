import fs from 'node:fs';
import path from 'node:path';
import {
	color,
	fileExists,
	transforms,
	resolveCommandArray,
	pm,
	svelteConfig
} from '@sveltejs/sv-utils';
import { type Addon, defineAddon, defineAddonOptions } from '../core/config.ts';
import type { AddonOptions } from '../core/options.ts';
import type { File } from '../create/index.ts';
import { dist_dir } from '../create/utils.ts';
import { addToTypeConfigInclude, addToTypeConfigType, getNodeTypesVersion } from './common.ts';
import { ADDON_IDS } from './ids.ts';

const adapters = [
	{ id: 'auto', package: '@sveltejs/adapter-auto', version: '^8.0.1' },
	{ id: 'node', package: '@sveltejs/adapter-node', version: '^6.0.2' },
	{ id: 'bun', package: '@sveltejs/adapter-bun', version: '^1.0.1' },
	{ id: 'static', package: '@sveltejs/adapter-static', version: '^4.0.1' },
	{ id: 'vercel', package: '@sveltejs/adapter-vercel', version: '^7.0.3' },
	{ id: 'cloudflare', package: '@sveltejs/adapter-cloudflare', version: '^10.0.0' },
	{ id: 'netlify', package: '@sveltejs/adapter-netlify', version: '^7.0.1' }
] as const;
type AdapterId = (typeof adapters)[number]['id'];

/** The README blockquote pointing at the adapters docs, only relevant while on `adapter-auto`. */
const ADAPTER_HINT_REGEX =
	/(?:\r?\n)*^> [^\r\n]*\(https:\/\/svelte\.dev\/docs\/kit\/adapters\)[^\r\n]*$/m;

export type SveltekitAdapterOptions = {
	adapter: AdapterId;
};

const options = defineAddonOptions<SveltekitAdapterOptions>()
	.add('adapter', {
		type: 'select',
		question: 'Which SvelteKit adapter would you like to use?',
		default: 'auto',
		options: adapters.map((p) => ({ value: p.id, label: p.id, hint: p.package }))
	})
	.build();

const addon: Addon<AddonOptions<SveltekitAdapterOptions>, 'sveltekit-adapter'> = defineAddon({
	id: ADDON_IDS.sveltekitAdapter,
	alias: 'adapter',
	name: 'SvelteKit adapter',
	shortDescription: 'deployment',
	homepage: 'https://svelte.dev/docs/kit/adapters',
	options,
	setup: ({ isKit, unsupported }) => {
		if (!isKit) unsupported('Requires SvelteKit');
	},
	run: ({ sv, options, packageManager, file, cwd, language, directory, dependencyVersion }) => {
		const adapter = adapters.find((a) => a.id === options.adapter)!;

		sv.devDependency(adapter.package, adapter.version);

		if (options.adapter === 'node') {
			sv.devDependency('@types/node', getNodeTypesVersion());
			addToTypeConfigType({ sv, cwd, language, entry: 'node' });
		}

		let previousAdapter: string | undefined;

		// update adapter in kit config
		svelteConfig.edit({ sv, cwd }, ({ ast, override, js }) => {
			// finds any existing adapter's import declaration
			const imports = ast.body.filter((node) => node.type === 'ImportDeclaration');
			const adapterImports = imports.find(
				(importDecl) =>
					typeof importDecl.source.value === 'string' &&
					importDecl.source.value.startsWith('@sveltejs/adapter-') &&
					importDecl.importKind === 'value'
			);

			let adapterName = 'adapter';
			if (adapterImports) {
				const foundPackage = adapterImports.source.value;
				if (typeof foundPackage === 'string' && foundPackage !== adapter.package) {
					previousAdapter = foundPackage;
				}
				// replaces the import's source with the new adapter
				adapterImports.source.value = adapter.package;
				// reset raw value, so that the string is re-generated
				adapterImports.source.raw = undefined;

				const defaultSpecifier = adapterImports.specifiers?.find(
					(s) => s.type === 'ImportDefaultSpecifier'
				);
				adapterName = defaultSpecifier!.local.name;
			} else {
				js.imports.addDefault(ast, { from: adapter.package, as: adapterName });
			}

			// for non-auto adapters, drop the adapter-auto explanatory comment
			override(
				{ adapter: js.functions.createCall({ name: adapterName, args: [], useIdentifiers: true }) },
				adapter.package === '@sveltejs/adapter-auto'
					? undefined
					: { dropLeadingComments: ['adapter'] }
			);
		});

		if (options.adapter === 'static') {
			const layoutFile =
				['+layout.ts', '+layout.js']
					.map((name) => `${directory.kitRoutes}/${name}`)
					.find((file) => fileExists(cwd, file)) ?? `${directory.kitRoutes}/+layout.${language}`;

			sv.file(
				layoutFile,
				transforms.script(({ ast, js }) => {
					js.exports.createNamed(ast, {
						name: 'prerender',
						fallback: js.variables.declaration(ast, {
							kind: 'const',
							name: 'prerender',
							value: { type: 'Literal', value: true }
						})
					});
				})
			);

			// form actions cannot be prerendered so an untouched sverdle is swapped for a browser only one
			const sverdle = `${directory.kitRoutes}/sverdle`;
			const overlay = staticSverdle(cwd, sverdle, language);
			if (overlay) {
				for (const { name, contents } of overlay) {
					sv.file(name.replace(KIT_ROUTES, directory.kitRoutes), () => contents);
				}

				sv.file(
					`${sverdle}/+page.svelte`,
					transforms.text(({ content }) =>
						content.replace(ENHANCE_IMPORT, `import { enhance } from './actions.${language}';`)
					)
				);
				sv.removeFile(`${sverdle}/+page.server.${language}`);

				// client code cannot import server only modules
				const words = fs.readFileSync(
					path.resolve(cwd, `${sverdle}/words.server.${language}`),
					'utf8'
				);
				sv.file(`${sverdle}/words.${language}`, () => words);
				sv.removeFile(`${sverdle}/words.server.${language}`);

				sv.file(
					`${sverdle}/game.${language}`,
					transforms.text(({ content }) =>
						content
							.replace('./words.server.', './words.')
							.replace("from the player's cookie", "from the player's saved game")
							.replace('so it can be set as a cookie', 'so it can be saved in the browser')
					)
				);

				// both pages describe the server rendered game
				const reword = (file: string, pattern: RegExp, replacement: string) => {
					if (!fileExists(cwd, file)) return;
					sv.file(
						file,
						transforms.text(({ content }) =>
							pattern.test(content) ? content.replace(pattern, replacement) : false
						)
					);
				};
				reword(
					`${sverdle}/how-to-play/+page.svelte`,
					/Unlike the original Wordle, Sverdle runs on the server[^]*?JavaScript disabled!/,
					[
						'Like the original Wordle, this version of Sverdle runs in the browser instead of on a server,',
						'so it can be hosted anywhere as static files. It saves your game to <code>localStorage</code>,',
						'meaning you can close the tab and pick up where you left off. It also means the answer is in',
						'the page for anyone determined enough to look!'
					].join('\n\t\t')
				);
				reword(
					`${directory.kitRoutes}/about/+page.svelte`,
					/page illustrates SvelteKit's data loading and form\s+handling\.\s+Try using it with JavaScript disabled!/,
					[
						'page illustrates how a SvelteKit page can load its data and',
						'handle its form in the browser, with no server involved.'
					].join('\n\t\t')
				);
			}
		}

		// removes the previously installed adapter
		sv.file(
			file.package,
			transforms.json(({ data }) => {
				if (previousAdapter) {
					delete data['devDependencies']?.[previousAdapter];
					delete data['dependencies']?.[previousAdapter];
				}
			})
		);

		if (adapter.package !== '@sveltejs/adapter-auto') {
			sv.file(
				'README.md',
				transforms.text(({ content }) => content.replace(ADAPTER_HINT_REGEX, ''))
			);
		}

		if (adapter.package === '@sveltejs/adapter-cloudflare') {
			pm.allowBuilds({ sv, file, cwd, packageManager, packages: ['workerd'] });

			// the cloudflare vite plugin generates worker types here
			const kitVersion = dependencyVersion('@sveltejs/kit');
			addToTypeConfigInclude({
				sv,
				cwd,
				language,
				kitVersion,
				entry: '.cloudflare/types'
			});
		}
	},
	nextSteps({ options, packageManager, cwd, directory, language }) {
		const steps: string[] = [];
		if (options.adapter === 'cloudflare') {
			steps.push(
				`Run ${color.command(resolveCommandArray(packageManager, 'run', ['gen']))} to update ${color.addon('cloudflare')} types`
			);
		}
		if (
			options.adapter === 'static' &&
			fileExists(cwd, `${directory.kitRoutes}/sverdle/+page.server.${language}`)
		) {
			steps.push(
				`The ${color.route('/sverdle')} demo uses server-side form actions and won't work with the static adapter — remove the route or make it client-side only`
			);
		}
		return steps;
	}
});

export default addon;

const KIT_ROUTES = 'src/routes';

const ENHANCE_IMPORT = "import { enhance } from '$app/forms';";

/** The browser only Sverdle files, or `undefined` unless the project's route still works like the original */
function staticSverdle(cwd: string, sverdle: string, language: 'ts' | 'js'): File[] | undefined {
	const files = ['+page.svelte', `+page.server.${language}`, `words.server.${language}`];
	if (!files.every((file) => fileExists(cwd, `${sverdle}/${file}`))) return;

	const page = fs.readFileSync(path.resolve(cwd, `${sverdle}/+page.svelte`), 'utf8');
	const markers = [ENHANCE_IMPORT, 'action="?/enter"', 'formaction="?/restart"', 'name="guess"'];
	if (!markers.every((marker) => page.includes(marker))) return;

	const types = language === 'ts' ? 'typescript' : page.includes('@type') ? 'checkjs' : 'none';
	return templateFiles(types);
}

function templateFiles(types: string): File[] {
	const file = path.join(dist_dir, 'templates', 'demo', `adapter-static.types=${types}.json`);
	const files: File[] = JSON.parse(fs.readFileSync(file, 'utf8'));
	return files.map((file) => ({ ...file, name: file.name.replaceAll('\\', '/') }));
}
