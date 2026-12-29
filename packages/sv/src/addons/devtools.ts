import { color, transforms } from '@sveltejs/sv-utils';
import { type Addon, defineAddon, defineAddonOptions } from '../core/config.ts';
import type { AddonOptions } from '../core/options.ts';
import { ADDON_IDS } from './ids.ts';

type PluginId = 'vite-devtools-svelte' | 'rolldown' | 'vite' | 'vitest' | 'oxc';
type Plugin = {
	id: PluginId;
	preselected: boolean;
	package: string;
	hint?: string;
	version: string;
	disabled?: boolean;
};
export const plugins: Plugin[] = [
	{
		id: 'vite-devtools-svelte',
		preselected: true,
		package: '@sveltejs/vite-devtools-svelte',
		hint: 'Always installed',
		version: '^0.11.1',
		disabled: true
	},
	{ id: 'rolldown', preselected: true, package: '@vitejs/devtools-rolldown', version: '^0.9.2' },
	{ id: 'vite', preselected: true, package: '@vitejs/devtools-vite', version: '^0.9.2' },
	{ id: 'vitest', preselected: true, package: '@vitejs/devtools-vitest', version: '^0.9.2' },
	{ id: 'oxc', preselected: false, package: '@vitejs/devtools-oxc', version: '^0.9.2' }
];

export type DevtoolsOptions = { plugins: PluginId[] };

const options = defineAddonOptions<DevtoolsOptions>()
	.add('plugins', {
		type: 'multiselect',
		question: 'Which DevTool plugins would you like to add?',
		options: plugins.map((plugin) => ({
			value: plugin.id,
			label: plugin.id,
			hint: `${plugin.package}${plugin.hint ? ` (${plugin.hint})` : ''}`,
			disabled: plugin.disabled
		})),
		default: plugins.filter((plugin) => plugin.preselected).map((plugin) => plugin.id),
		required: false
	})
	.build();

const addon: Addon<AddonOptions<DevtoolsOptions>, 'devtools'> = defineAddon({
	id: ADDON_IDS.devtools,
	name: 'DevTools',
	shortDescription: 'Vite and Svelte development tools',
	homepage: 'https://github.com/sveltejs/vite-devtools-svelte',
	options,
	setup: ({ runsAfter }) => {
		runsAfter(ADDON_IDS.vitest);
	},
	run: ({ sv, file, options, dependencyVersion }) => {
		// requirements: https://github.com/sveltejs/vite-devtools-svelte#requirements
		sv.devDependency('vite', '^8.4.5');
		sv.devDependency('svelte', '^5.63.0');
		if (dependencyVersion('@sveltejs/kit')) {
			sv.devDependency('@sveltejs/kit', '^3.5.3');
		}

		sv.devDependency('@vitejs/devtools', '^0.9.2');
		for (const plugin of plugins.filter((plugin) => options.plugins.includes(plugin.id))) {
			sv.devDependency(plugin.package, plugin.version);
		}

		sv.file(
			file.viteConfig,
			transforms.script(({ ast, js }) => {
				js.object.overrideProperties(js.vite.getConfig(ast), {
					devtools: {
						apply: 'serve',
						clientAuth: true
					}
				});
				js.imports.addNamed(ast, {
					imports: ['svelteDevtools'],
					from: '@sveltejs/vite-devtools-svelte'
				});

				// The Svelte instrumentation must run before the Svelte plugin.
				js.vite.addPlugin(ast, { code: 'svelteDevtools()', mode: 'prepend' });
			})
		);
	},
	nextSteps: () => [
		`Start the development server and open the ${color.command('Vite DevTools')} dock`,
		`Docs: ${color.website('https://devtools.vite.dev')} and ${color.website(
			'https://github.com/sveltejs/vite-devtools-svelte'
		)}`
	]
});

export default addon;
