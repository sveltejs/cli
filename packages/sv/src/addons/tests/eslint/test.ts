import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'tinyexec';
import eslint from '../../eslint.ts';
import { setupTest } from '../_setup/suite.ts';

const { test, testCases } = setupTest(
	{ eslint },
	{ kinds: [{ type: 'default', options: { eslint: {} } }], browser: false, install: true }
);

test.concurrent.for(testCases)('eslint $variant', (testCase, { expect, ...ctx }) => {
	const cwd = ctx.cwd(testCase);

	const unlintedFile = 'let foo = "";\nif (Boolean(foo)) {\n//\n}';
	fs.writeFileSync(path.resolve(cwd, 'src/lib/foo.js'), unlintedFile, 'utf8');

	const beforeFix = execSync('pnpm', ['lint'], { nodeOptions: { cwd } });
	expect(
		beforeFix.exitCode,
		`lint should fail on unlinted file.\nstdout:\n${beforeFix.stdout}\nstderr:\n${beforeFix.stderr}`
	).not.toBe(0);

	expect(
		execSync('pnpm', ['eslint', '--fix', '.'], { nodeOptions: { cwd } }).exitCode,
		'eslint --fix should succeed'
	).toBe(0);

	const afterFix = execSync('pnpm', ['lint'], { nodeOptions: { cwd } });
	expect(
		afterFix.exitCode,
		`lint should pass after fix.\nstdout:\n${afterFix.stdout}\nstderr:\n${afterFix.stderr}\nfixed file:\n${fs.readFileSync(path.resolve(cwd, 'src/lib/foo.js'), 'utf8')}`
	).toBe(0);
});
