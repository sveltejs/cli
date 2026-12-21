import {
	coerceVersion,
	color,
	createPrinter,
	dedent,
	resolveCommandArray,
	transforms
} from '@sveltejs/sv-utils';
import { type Addon, defineAddon, defineAddonOptions } from '../core/config.ts';
import type { AddonOptions } from '../core/options.ts';

export type VitestOptions = { usages: Array<'unit' | 'component'> };
import { ADDON_IDS } from './ids.ts';

const options = defineAddonOptions<VitestOptions>()
	.add('usages', {
		question: 'What do you want to use vitest for?',
		type: 'multiselect',
		default: ['unit', 'component'],
		options: [
			{ value: 'unit', label: 'unit testing' },
			{ value: 'component', label: 'component testing' }
		],
		required: true
	})
	.build();

// Manage only version before current
let vitestV3Installed = false;

const addon: Addon<AddonOptions<VitestOptions>, 'vitest'> = defineAddon({
	id: ADDON_IDS.vitest,
	shortDescription: 'unit testing',
	homepage: 'https://vitest.dev',
	options,

	run: ({ sv, file, language, directory, options, dependencyVersion, packageManager }) => {
		const unitTesting = options.usages.includes('unit');
		const componentTesting = options.usages.includes('component');

		const vitestVersion = dependencyVersion('vitest');
		if (vitestVersion) {
			vitestV3Installed = coerceVersion(vitestVersion).major === 3;
		}

		sv.devDependency('vitest', '^5.1.2');

		if (componentTesting) {
			sv.devDependency('@vitest/browser-playwright', '^5.1.2');
			sv.devDependency('vitest-browser-svelte', '^3.1.0');
			sv.devDependency('playwright', '^1.66.1');
		}

		sv.file(
			file.package,
			transforms.json(({ data, json }) => {
				json.packageScriptsUpsert(data, 'test:unit', 'vitest');
				// we use `--run` so that vitest doesn't run in watch mode when running `test`
				// `resolveCommandArray` adds the `--` separator only for agents that need it (e.g. npm)
				json.packageScriptsUpsert(
					data,
					'test',
					resolveCommandArray(packageManager, 'run', ['test:unit', '--run']).join(' '),
					{ mode: 'prepend' }
				);
			})
		);

		const examplesDir = `${directory.lib}/vitest-examples`;
		const [ts, jsdocs] = createPrinter(
			language === 'ts',
			!!file.typeConfig?.endsWith('jsconfig.json')
		);

		if (unitTesting || componentTesting) {
			sv.file(
				`${examplesDir}/greet.${language}`,
				transforms.text(({ content }) => {
					if (content) return false;

					return dedent`${jsdocs('/** @param {string} name */\n')}
						export function greet(name${ts(': string')})${ts(': string')} {
							return 'Hello, ' + name + '!';
						}
					`;
				})
			);
		}

		if (unitTesting) {
			sv.file(
				`${examplesDir}/greet.spec.${language}`,
				transforms.text(({ content }) => {
					if (content) return false;

					return dedent`
						import { describe, it, expect } from 'vitest';
						import { greet } from './greet';

						describe('greet', () => {
							it('returns a greeting', () => {
								expect(greet('Svelte')).toBe('Hello, Svelte!');
							});
						});
					`;
				})
			);
		}

		if (componentTesting) {
			sv.file(
				`${examplesDir}/Welcome.svelte`,
				transforms.text(({ content }) => {
					if (content) return false;

					return dedent`
						<script${ts(' lang="ts"')}>
							import { greet } from './greet';

							let { host = 'SvelteKit', guest = 'Vitest' }${ts(': { host: string; guest: string }')} = $props();
						</script>

						<h1>{greet(host)}</h1>
						<p>{greet(guest)}</p>
					`;
				})
			);

			sv.file(
				`${examplesDir}/Welcome.svelte.spec.${language}`,
				transforms.text(({ content }) => {
					if (content) return false;

					return dedent`
						import { page } from 'vitest/browser';
						import { describe, expect, it } from 'vitest';
						import { render } from 'vitest-browser-svelte';
						import Welcome from './Welcome.svelte';

						describe('Welcome.svelte', () => {
							it('renders greetings for host and guest', async () => {
								render(Welcome, { host: 'SvelteKit', guest: 'Vitest' });

								await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Hello, SvelteKit!');
								await expect.element(page.getByText('Hello, Vitest!')).toBeInTheDocument();
							});
						});
					`;
				})
			);
		}

		sv.file(
			file.viteConfig,
			transforms.script(({ ast, js }) => {
				const clientObjectExpression = js.object.create({
					extends: `./${file.viteConfig}`,
					test: {
						name: 'client',
						browser: {
							enabled: true,
							provider: js.functions.createCall({ name: 'playwright', args: [] }),
							instances: [{ browser: 'chromium', headless: true }]
						},
						include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
						exclude: ['src/lib/server/**']
					}
				});

				const serverObjectExpression = js.object.create({
					extends: `./${file.viteConfig}`,
					test: {
						name: 'server',
						environment: 'node',
						include: ['src/**/*.{test,spec}.{js,ts}'],
						exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
					}
				});

				const viteConfig = js.vite.getConfig(ast);

				const testObject = js.object.property(viteConfig, {
					name: 'test',
					fallback: js.object.create({
						expect: {
							requireAssertions: true
						}
					})
				});

				const workspaceArray = js.object.property(testObject, {
					name: 'projects',
					fallback: js.array.create()
				});

				if (componentTesting) js.array.append(workspaceArray, clientObjectExpression);
				if (unitTesting) js.array.append(workspaceArray, serverObjectExpression);

				// Manage imports
				if (componentTesting)
					js.imports.addNamed(ast, { imports: ['playwright'], from: '@vitest/browser-playwright' });
				const importName = 'defineConfig';
				const { statement, alias } = js.imports.find(ast, { name: importName, from: 'vite' });
				if (statement) {
					// Switch the import from 'vite' to 'vitest/config' (keeping the alias)
					js.imports.addNamed(ast, { imports: { defineConfig: alias }, from: 'vitest/config' });

					// Remove the old import
					js.imports.remove(ast, { name: importName, from: 'vite', statement });
				}
			})
		);
	},

	nextSteps: ({ language, options }) => {
		const toReturn: string[] = [];

		if (vitestV3Installed) {
			const componentTesting = options.usages.includes('component');
			if (componentTesting) {
				toReturn.push(`Uninstall ${color.command('@vitest/browser')} package`);
				toReturn.push(
					`Update usage from ${color.command("'@vitest/browser...'")} to ${color.command("'vitest/browser'")}`
				);
			}
			toReturn.push(
				`${color.optional('Optional')} Check ${color.path('./vite.config.ts')} and remove duplicate project definitions`
			);
			toReturn.push(
				`${color.optional('Optional')} Remove ${color.path(`./vitest-setup-client.${language}`)} file`
			);
		}

		return toReturn;
	}
});

export default addon;
