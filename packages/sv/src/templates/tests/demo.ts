import fs from 'node:fs';
import path from 'node:path';
import * as find from 'empathic/find';
import { exec } from 'tinyexec';
import { beforeAll, describe, expect, test } from 'vitest';
import { createProject } from '../../cli/create.ts';
import { silenceOutput } from '../testing.ts';
import { type LanguageType, type TemplateType } from '../types.ts';

const template: TemplateType = 'demo';
const ROOT = path.dirname(find.up('pnpm-workspace.yaml', { cwd: import.meta.dirname })!);
const TEST_DIR = path.resolve(ROOT, 'packages', 'sv', '.test-output', 'create', template);

// prepare test pnpm workspace
fs.rmSync(TEST_DIR, { recursive: true, force: true });
fs.mkdirSync(TEST_DIR, { recursive: true });

fs.writeFileSync(path.join(TEST_DIR, 'pnpm-workspace.yaml'), 'packages:\n  - ./*\n');

beforeAll(async () => {
	const install = await exec('pnpm', ['install', '--no-frozen-lockfile'], {
		nodeOptions: { cwd: TEST_DIR }
	});
	if (install.exitCode !== 0) {
		throw new Error(
			`pnpm install failed in ${TEST_DIR}\n  stdout: ${install.stdout}\n  stderr: ${install.stderr}`
		);
	}
}, 60000);

/**
 * Each project (template + language) gets its own directory, tests for
 * different projects can run concurrently for a nice speedup locally, but tests
 * within a project must be run sequentially.
 */
const project_test_map = new Map<string, Array<[string, () => Promise<void>]>>();

for (const types of ['checkjs', 'typescript', 'none'] as LanguageType[]) {
	const project = `${template}-${types}`;
	const cwd = path.join(TEST_DIR, project);
	fs.rmSync(cwd, { recursive: true, force: true });

	if (template === 'demo' && types === 'typescript') {
		const ignoredArtifact = path.join(cwd, 'static', 'ignored.json');
		fs.mkdirSync(path.dirname(ignoredArtifact), { recursive: true });
		fs.writeFileSync(ignoredArtifact, '{"ignored":true}');

		await silenceOutput(() =>
			createProject(cwd, {
				types,
				addOns: true,
				add: ['prettier', 'eslint'],
				install: true,
				packageManager: 'pnpm',
				template,
				fromPlayground: undefined,
				dirCheck: false,
				downloadCheck: false
			})
		);

		describe('prettier ignore', () => {
			test(`${template}-${types}`, () => {
				expect(fs.readFileSync(ignoredArtifact, 'utf-8')).toBe('{"ignored":true}');
			});
		});
	} else {
		await silenceOutput(() =>
			createProject(cwd, {
				types,
				addOns: true,
				add: ['eslint'],
				install: false,
				template,
				fromPlayground: undefined,
				dirCheck: false,
				downloadCheck: false
			})
		);
	}

	const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf-8'));

	// run provided scripts that are non-blocking. All of them should exit with 0
	// package script requires lib dir
	const scripts_to_test = ['lint', 'format', 'check', 'build', 'package'].filter(
		(s) => s in pkg.scripts
	);

	for (const script of scripts_to_test) {
		const tests = project_test_map.get(project) ?? [];
		tests.push([
			script,
			async () => {
				const result = await exec('pnpm', [script], { nodeOptions: { cwd } });
				if (result.exitCode !== 0) {
					throw new Error(
						`pnpm ${script} failed in ${cwd}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`
					);
				}
			}
		]);
		project_test_map.set(project, tests);
	}

	describe('enhanced-img rewrites the welcome image', () => {
		test(`${template}-${types}`, () => {
			const page = fs.readFileSync(path.join(cwd, 'src/routes/+page.svelte'), 'utf-8');
			expect(page).not.toContain("svelte-welcome.png';");
			expect(page).toContain('<enhanced:img');
			expect(page).toContain('src="#lib/images/svelte-welcome.png"');
		});
	});

	describe(`local import with extensions`, () => {
		test(`${template}-${types}`, () => {
			const ending = types === 'typescript' ? 'ts' : 'js';
			const gameFile = path.join(cwd, `src/routes/sverdle/game.${ending}`);
			const gameFileContent = fs.readFileSync(gameFile, 'utf-8');
			expect(gameFileContent).toContain(`./words.server.${ending}`);
		});
	});
}

describe.concurrent('create scripts', { timeout: 61_000 }, () => {
	for (const [project, tests] of project_test_map) {
		describe(project, () => {
			for (const [script, task] of tests) {
				test(script, { concurrent: false }, task);
			}
		});
	}
});
