import fs from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import paraglide from '../../paraglide.ts';
import { setupTest } from '../_setup/suite.ts';

const langs = ['en', 'fr', 'hu', 'en'];

const { test, testCases, prepareServer } = setupTest(
	{ paraglide },
	{
		kinds: [
			{ type: 'default', options: { paraglide: { demo: true, languageTags: langs.join(',') } } }
		],
		filter: (addonTestCase) => addonTestCase.variant.includes('kit'),
		install: true
	}
);

test.concurrent.for(testCases)('paraglide $variant', async (testCase, { page, ...ctx }) => {
	const cwd = ctx.cwd(testCase);

	const { url, close } = await prepareServer({ cwd, page });
	// kill server process when we're done
	ctx.onTestFinished(async () => await close());

	const messagesPath = path.resolve(cwd, 'src/lib/paraglide/messages.js');
	const messages = fs.readFileSync(messagesPath, 'utf8');
	expect(messages).toContain('virtual:paraglide/');

	const settingsPath = path.resolve(cwd, 'project.inlang/settings.json');
	const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
	expect(settings.locales).toEqual(['en', 'fr', 'hu']);

	const declarationsPath = path.resolve(cwd, 'src/lib/paraglide/messages.virtual.d.ts');
	const declarations = fs.readFileSync(declarationsPath, 'utf8');
	expect(declarations).toContain('hello_world');

	// localized URLs resolve to their locale
	await page.goto(`${url}fr/demo/paraglide`);
	await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	await expect(page.locator('h1')).toContainText('from fr');
});
