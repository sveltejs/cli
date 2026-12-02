import { expect } from '@playwright/test';
import tailwindcss from '../../tailwindcss.ts';
import { setupTest } from '../_setup/suite.ts';
import { addFixture } from './fixtures.ts';

const { test, prepareServer, testCases } = setupTest(
	{ tailwindcss },
	{
		kinds: [
			{ type: 'none', options: { tailwindcss: { plugins: [] } } },
			{ type: 'typography', options: { tailwindcss: { plugins: ['typography'] } } }
		],
		install: true
	}
);

test.concurrent.for(testCases)(
	'tailwindcss $kind.type $variant',
	async (testCase, { page, expect: vExpect, ...ctx }) => {
		const cwd = ctx.cwd(testCase);

		// ...add test files
		addFixture(cwd, testCase.variant);

		// we'll pass in vitest's `expect` instance to satisfy our `requireAssertion: true` requirement (it would otherwise _occasionally_ fail without it)
		const { close } = await prepareServer({ cwd, page, expect: vExpect });
		// kill server process when we're done
		ctx.onTestFinished(async () => await close());

		if (testCase.kind.type === 'none') {
			const el = page.getByTestId('base');
			await expect(el).toHaveCSS('background-color', 'oklch(0.446 0.043 257.281)');
			await expect(el).toHaveCSS('border-color', 'oklch(0.985 0.002 247.839)');
			await expect(el).toHaveCSS('border-width', '4px');
			await expect(el).toHaveCSS('margin-top', '4px');
		} else if (testCase.kind.type === 'typography') {
			const el = page.getByTestId('typography');
			await expect(el).toHaveCSS('font-size', '18px');
			await expect(el).toHaveCSS('line-height', '28px');
			await expect(el).toHaveCSS('text-align', 'right');
			await expect(el).toHaveCSS('text-decoration-line', 'line-through');
		}
	}
);
