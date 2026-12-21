import { log } from '@clack/prompts';
import { color, dedent, defineDemoPage, resolveCommandArray, transforms } from '@sveltejs/sv-utils';
import { type Addon, defineAddon, defineAddonOptions } from '../core/config.ts';
import type { AddonOptions } from '../core/options.ts';
import { addToTypeConfigInclude } from './common.ts';
import { ADDON_IDS } from './ids.ts';

export type PlaywrightOptions = { demo: boolean };

const options = defineAddonOptions<PlaywrightOptions>()
	.add('demo', {
		type: 'boolean',
		default: true,
		question: 'Do you want to include a demo?'
	})
	.build();

const addon: Addon<AddonOptions<PlaywrightOptions>, 'playwright'> = defineAddon({
	id: ADDON_IDS.playwright,
	shortDescription: 'browser testing',
	homepage: 'https://playwright.dev',
	options,
	run: ({
		sv,
		options,
		language,
		file,
		isKit,
		directory,
		cwd,
		dependencyVersion,
		packageManager
	}) => {
		const runScript = (script: string, args: string[] = []) =>
			resolveCommandArray(packageManager, 'run', [script, ...args]).join(' ');

		sv.devDependency('@playwright/test', '^1.66.1');

		sv.file(
			file.package,
			transforms.json(({ data, json }) => {
				json.packageScriptsUpsert(data, 'test:e2e', 'playwright test');
				json.packageScriptsUpsert(data, 'test:e2e', 'playwright install', { mode: 'prepend' });
				json.packageScriptsUpsert(data, 'test', runScript('test:e2e'));
			})
		);

		sv.file(
			file.gitignore,
			transforms.text(({ content, text }) => {
				if (!content) return false;
				return text.add(content, 'test-results', { comment: 'Playwright' });
			})
		);

		const withDemo = isKit && options.demo;
		const demo = defineDemoPage('playwright', language, directory.kitRoutes);
		const testDir = withDemo ? demo.addonPath : isKit ? directory.kitRoutes : directory.src;
		const testRoute = withDemo ? '/demo/playwright' : '/';

		if (withDemo) {
			sv.file(...demo.links);
			sv.file(...demo.layout);

			sv.file(
				`${testDir}/+page.svelte`,
				transforms.text(({ content }) => {
					if (content) return false;

					return dedent`
						<h1>Playwright e2e test demo</h1>
					`;
				})
			);
		}

		sv.file(
			`${testDir}/${isKit ? 'page' : 'app'}.svelte.e2e.${language}`,
			transforms.text(({ content }) => {
				if (content) return false;

				return dedent`
					import { expect, test } from '@playwright/test';

					test('has expected h1', async ({ page }) => {
						await page.goto('${testRoute}');
						await expect(page.locator('h1')).toBeVisible();
					});
				`;
			})
		);

		sv.file(
			`playwright.config.${language}`,
			transforms.script(({ ast, js }) => {
				const defineConfig = js.common.parseExpression('defineConfig({})');
				const { value: defaultExport } = js.exports.createDefault(ast, { fallback: defineConfig });

				const config = {
					webServer: {
						command: `${runScript('build')} && ${runScript('preview')}`,
						port: 4173
					},
					testMatch: '**/*.e2e.{ts,js}'
				};

				if (
					defaultExport.type === 'CallExpression' &&
					defaultExport.arguments[0]?.type === 'ObjectExpression'
				) {
					js.imports.addNamed(ast, { imports: ['defineConfig'], from: '@playwright/test' });
					js.object.overrideProperties(defaultExport.arguments[0], config);
				} else if (defaultExport.type === 'ObjectExpression') {
					js.object.overrideProperties(defaultExport, config);
				} else {
					log.warn('Unexpected playwright config for playwright add-on. Could not update.');
				}
			})
		);

		addToTypeConfigInclude({
			sv,
			cwd,
			language,
			kitVersion: dependencyVersion('@sveltejs/kit'),
			entry: `playwright.config.${language}`
		});
	},

	nextSteps: ({ isKit, options, packageManager }) => {
		const steps: string[] = [];

		steps.push(
			`Run ${color.command(resolveCommandArray(packageManager, 'execute-local', ['playwright', 'install']))} to download browsers`
		);

		if (isKit && options.demo) {
			steps.push(`Visit ${color.route('/demo/playwright')} to see the demo page`);
		}

		steps.push(
			`Run ${color.command(resolveCommandArray(packageManager, 'run', ['test:e2e']))} to execute the example tests`
		);

		return steps;
	}
});

export default addon;
