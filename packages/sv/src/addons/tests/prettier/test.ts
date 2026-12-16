import fs from 'node:fs';
import path from 'node:path';
import { log } from '@clack/prompts';
import { execSync } from 'tinyexec';
import { vi } from 'vitest';
import { ESLINT_VERSION } from '../../common.ts';
import prettier from '../../prettier.ts';
import { setupTest } from '../_setup/suite.ts';

const origLogWarn = log.warn;
vi.spyOn(log, 'warn').mockImplementation((msg, opts) => {
	// Suppress expected warnings about unsupported ESLint versions
	if (msg.includes('unsupported major version')) return;

	return origLogWarn(msg, opts);
});

const { test, testCases } = setupTest(
	{ prettier },
	{
		kinds: [
			{ type: 'default', options: { prettier: {} } },
			{ type: 'supported-eslint', options: { prettier: {} } },
			{ type: 'unsupported-eslint', options: { prettier: {} } },
			{ type: 'mdsvex', options: { prettier: {} } }
		],
		browser: false,
		filter: (addonTestCase) =>
			// Make '*-eslint' kinds only run once, on the 'vite-js' variant
			(!addonTestCase.kind.type.endsWith('-eslint') && addonTestCase.kind.type !== 'mdsvex') ||
			addonTestCase.variant === 'vite-js',
		preAdd: ({ addonTestCase, cwd }) => {
			const packageJsonPath = path.resolve(cwd, 'package.json');
			const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
			packageJson.devDependencies ??= {};

			if (addonTestCase.kind.type.endsWith('-eslint')) {
				// Add (un)supported eslint version to devDependencies
				packageJson.devDependencies.eslint =
					addonTestCase.kind.type === 'supported-eslint' ? ESLINT_VERSION : '^8.0.0';
			} else if (addonTestCase.kind.type === 'mdsvex') {
				packageJson.devDependencies.mdsvex = '^1.0.0';
			} else {
				return;
			}

			fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson), 'utf8');
		}
	}
);

test.concurrent.for(testCases)('prettier $kind.type $variant', (testCase, { expect, ...ctx }) => {
	const cwd = ctx.cwd(testCase);

	if (testCase.kind.type === 'default') {
		const unformattedFile = 'const foo = "bar"';
		fs.writeFileSync(path.resolve(cwd, 'src/lib/foo.js'), unformattedFile, 'utf8');

		const beforeFormat = execSync('pnpm', ['lint'], { nodeOptions: { cwd } });
		expect(
			beforeFormat.exitCode,
			`lint should fail on unformatted file.\nstdout:\n${beforeFormat.stdout}\nstderr:\n${beforeFormat.stderr}`
		).not.toBe(0);

		const format = execSync('pnpm', ['format'], { nodeOptions: { cwd } });
		expect(
			format.exitCode,
			`format should succeed.\nstdout:\n${format.stdout}\nstderr:\n${format.stderr}`
		).toBe(0);

		const afterFormat = execSync('pnpm', ['lint'], { nodeOptions: { cwd } });
		expect(
			afterFormat.exitCode,
			`lint should pass after format.\nstdout:\n${afterFormat.stdout}\nstderr:\n${afterFormat.stderr}`
		).toBe(0);
	} else if (testCase.kind.type === 'supported-eslint') {
		expect(fs.existsSync(path.resolve(cwd, 'eslint.config.js'))).toBe(true);

		const packageJson = JSON.parse(fs.readFileSync(path.resolve(cwd, 'package.json'), 'utf8'));
		expect(packageJson.devDependencies?.['eslint-config-prettier']).toBeDefined();
	} else if (testCase.kind.type === 'unsupported-eslint') {
		expect(fs.existsSync(path.resolve(cwd, 'eslint.config.js'))).toBe(false);

		const packageJson = JSON.parse(fs.readFileSync(path.resolve(cwd, 'package.json'), 'utf8'));
		expect(packageJson.devDependencies?.['eslint-config-prettier']).toBeUndefined();
	} else if (testCase.kind.type === 'mdsvex') {
		const packageJson = fs.readFileSync(path.resolve(cwd, 'package.json'), 'utf8');
		const prettierConfig = fs.readFileSync(path.resolve(cwd, 'prettier.config.js'), 'utf8');
		expect(JSON.parse(packageJson).devDependencies?.['@mdsvex/prettier-plugin']).toBe('^0.1.0');
		expect(prettierConfig).toContain(
			"plugins: ['prettier-plugin-svelte', '@mdsvex/prettier-plugin']"
		);
	}
});
