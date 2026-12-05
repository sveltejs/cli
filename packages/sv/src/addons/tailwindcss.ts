import { transforms } from '@sveltejs/sv-utils';
import { type Addon, defineAddon, defineAddonOptions } from '../core/config.ts';
import type { AddonOptions } from '../core/options.ts';
import {
	addOxfmtTailwind,
	addPrettierTailwind,
	oxfmtConfigPath,
	prettierConfigPath
} from './common.ts';
import { ADDON_IDS } from './ids.ts';

const plugins = [
	{
		id: 'typography',
		package: '@tailwindcss/typography',
		version: '^0.5.20'
	},
	{
		id: 'forms',
		package: '@tailwindcss/forms',
		version: '^0.5.11'
	}
] as const;

export type TailwindcssOptions = { plugins: Array<'typography' | 'forms'> };

const options = defineAddonOptions<TailwindcssOptions>()
	.add('plugins', {
		type: 'multiselect',
		question: 'Which plugins would you like to add?',
		options: plugins.map((p) => ({ value: p.id, label: p.id, hint: p.package })),
		default: [] as Array<(typeof plugins)[number]['id']>,
		required: false
	})
	.build();

const addon: Addon<AddonOptions<TailwindcssOptions>, 'tailwindcss'> = defineAddon({
	id: ADDON_IDS.tailwindcss,
	alias: 'tailwind',
	shortDescription: 'css framework',
	homepage: 'https://tailwindcss.com',
	options,
	run: ({ sv, options, file, isKit, directory, dependencyVersion, language }) => {
		const prettierInstalled = Boolean(dependencyVersion('prettier'));
		const oxfmtInstalled = Boolean(dependencyVersion('oxfmt'));

		sv.devDependency('tailwindcss', '^4.3.5');
		sv.devDependency('@tailwindcss/vite', '^4.3.5');

		if (prettierInstalled) sv.devDependency('prettier-plugin-tailwindcss', '^0.8.1');

		for (const plugin of plugins) {
			if (!options.plugins.includes(plugin.id)) continue;

			sv.devDependency(plugin.package, plugin.version);
		}

		// add the vite plugin
		sv.file(
			file.viteConfig,
			transforms.script(({ ast, js }) => {
				const vitePluginName = 'tailwindcss';
				js.imports.addDefault(ast, { as: vitePluginName, from: '@tailwindcss/vite' });
				js.vite.addPlugin(ast, { code: `${vitePluginName}()`, mode: 'prepend' });
			})
		);

		sv.file(
			file.stylesheet,
			transforms.css(({ ast, css }) => {
				// since we are prepending all the `AtRule` let's add them in reverse order,
				// so they appear in the expected order in the final file

				for (const plugin of plugins) {
					if (!options.plugins.includes(plugin.id)) continue;

					css.addAtRule(ast, {
						name: 'plugin',
						params: `'${plugin.package}'`,
						append: false
					});
				}

				css.addAtRule(ast, {
					name: 'import',
					params: `'tailwindcss'`,
					append: false
				});
			})
		);

		if (isKit) {
			const layoutSvelte = `${directory.kitRoutes}/+layout.svelte`;
			const stylesheetRelative = file.getRelative({ from: layoutSvelte, to: file.stylesheet });
			sv.file(
				layoutSvelte,
				transforms.svelteScript({ language }, ({ ast, svelte, js }) => {
					js.imports.addEmpty(ast.instance.content, { from: stylesheetRelative });

					if (ast.fragment.nodes.length === 0) {
						const svelteVersion = dependencyVersion('svelte');
						if (!svelteVersion) throw new Error('Failed to determine svelte version');
						svelte.addSlot(ast, { svelteVersion });
					}
				})
			);
		} else {
			const appSvelte = `${directory.src}/App.svelte`;
			const stylesheetRelative = file.getRelative({ from: appSvelte, to: file.stylesheet });
			sv.file(
				appSvelte,
				transforms.svelteScript({ language }, ({ ast, js }) => {
					js.imports.addEmpty(ast.instance.content, { from: stylesheetRelative });
				})
			);
		}

		sv.file(
			'.vscode/settings.json',
			transforms.json(({ data }) => {
				data['files.associations'] ??= {};
				data['files.associations']['*.css'] = 'tailwindcss';
			})
		);

		sv.file(
			'.vscode/extensions.json',
			transforms.json(({ data, json }) => {
				json.arrayUpsert(data, 'recommendations', 'bradlc.vscode-tailwindcss');
			})
		);

		if (prettierInstalled) {
			sv.file(
				prettierConfigPath(),
				addPrettierTailwind({ stylesheet: file.getRelative({ to: file.stylesheet }) })
			);
		}

		if (oxfmtInstalled) {
			sv.file(
				oxfmtConfigPath(),
				addOxfmtTailwind({ stylesheet: file.getRelative({ to: file.stylesheet }) })
			);
		}
	}
});

export default addon;
