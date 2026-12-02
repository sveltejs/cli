import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { commandExists } from '@sveltejs/sv-utils';
import { execSync } from 'tinyexec';
import { beforeAll, expect } from 'vitest';
import drizzle from '../../drizzle.ts';
import { setupTest } from '../_setup/suite.ts';
import { pageServer, pageComp } from './fixtures.ts';

// only linux is supported for running docker containers in github runners
const MUST_HAVE_DOCKER = process.env.CI && process.platform === 'linux';
let dockerInstalled = false;

const { test, testCases, prepareServer } = setupTest(
	{ drizzle },
	{
		kinds: [
			{
				type: 'better-sqlite3',
				options: { drizzle: { database: 'sqlite', sqlite: 'better-sqlite3' } }
			},
			{
				type: 'libsql',
				options: { drizzle: { database: 'sqlite', sqlite: 'libsql' } }
			},
			{
				type: 'mysql2',
				options: { drizzle: { database: 'mysql', mysql: 'mysql2', docker: true } }
			},
			{
				type: 'postgres.js',
				options: { drizzle: { database: 'postgresql', postgresql: 'postgres.js', docker: true } }
			}
		],
		filter: (testCase) => testCase.variant.includes('kit'),
		install: true
	}
);

beforeAll(() => {
	if (!MUST_HAVE_DOCKER) return;
	const cwd = import.meta.dirname;
	dockerInstalled = commandExists('docker');

	if (dockerInstalled) {
		execSync('docker', ['compose', 'up', '--detach'], {
			nodeOptions: { cwd },
			throwOnError: true
		});
	}

	// cleans up the containers on interrupts (ctrl+c)
	process.addListener('SIGINT', () => {
		if (dockerInstalled)
			execSync('docker', ['compose', 'down', '--volumes'], { nodeOptions: { cwd } });
	});

	return () => {
		if (dockerInstalled)
			execSync('docker', ['compose', 'down', '--volumes'], { nodeOptions: { cwd } });
	};
});

test.concurrent.for(testCases)(
	'drizzle $kind.type $variant',
	async (testCase, { page, ...ctx }) => {
		const cwd = ctx.cwd(testCase);

		const ts = testCase.variant.endsWith('ts');
		const drizzleConfig = path.resolve(cwd, `drizzle.config.${ts ? 'ts' : 'js'}`);
		const content = fs.readFileSync(drizzleConfig, 'utf8');

		expect(content.length, 'drizzle config should have content').toBeGreaterThan(0);

		if (MUST_HAVE_DOCKER) expect(dockerInstalled, 'docker must be installed').toBe(true);

		if (testCase.kind.options.drizzle.docker) {
			const dockerCompose = path.resolve(cwd, 'compose.yaml');
			expect(fs.existsSync(dockerCompose), 'file should exist').toBe(true);
		}

		const db_can_be_tested =
			!testCase.kind.options.drizzle.docker ||
			(testCase.kind.options.drizzle.docker && dockerInstalled);

		if (db_can_be_tested) {
			fs.writeFileSync(drizzleConfig, content.replace(/strict: true[,\s]/, ''), 'utf8');

			const routes = path.resolve(cwd, 'src', 'routes');
			const pagePath = path.resolve(routes, '+page.svelte');
			fs.writeFileSync(pagePath, pageComp, 'utf8');

			const pageServerPath = path.resolve(routes, `+page.server.${ts ? 'ts' : 'js'}`);
			fs.writeFileSync(pageServerPath, pageServer(ts ? 'ts' : 'js'), 'utf8');

			const dbPush = execSync('npm', ['run', 'db:push'], { nodeOptions: { cwd } });
			if (dbPush.exitCode !== 0) {
				throw new Error(
					`db:push failed in ${cwd}\nstdout:\n${dbPush.stdout}\nstderr:\n${dbPush.stderr}`
				);
			}

			const { close } = await prepareServer({ cwd, page });
			// kill server process when we're done
			ctx.onTestFinished(async () => await close());

			expect(page.locator('[data-testid="task"]')).toBeTruthy();
		}
	}
);
