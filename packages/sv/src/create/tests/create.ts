import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { isRangeWithin } from '@sveltejs/sv-utils';
import * as find from 'empathic/find';
import { exec } from 'tinyexec';
import { beforeAll, describe, expect, test } from 'vitest';
import { createProject } from '../../cli/create.ts';
import { type LanguageType, type TemplateType } from '../index.ts';

/**
 * The CLI prints through clack, which writes directly to `process.stdout`.
 * Vitest's `--silent` only intercepts `console.*`, so in-process invocations
 * would otherwise leak CLI output (prompt trees, spinners, ANSI cursor codes)
 * into the test logs. Silence it while the invocation runs and only surface
 * the captured output if it fails.
 */
async function silenceOutput<T>(fn: () => Promise<T>): Promise<T> {
	const originalStdout = process.stdout.write;
	const originalStderr = process.stderr.write;
	const captured: string[] = [];
	const stub = (chunk: Uint8Array | string): boolean => {
		captured.push(chunk.toString());
		return true;
	};
	process.stdout.write = stub;
	process.stderr.write = stub;
	try {
		return await fn();
	} catch (error) {
		const output = captured.join('');
		if (output.length > 0) {
			(error as Error).message += `\n\n--- captured CLI output ---\n${output}`;
		}
		throw error;
	} finally {
		process.stdout.write = originalStdout;
		process.stderr.write = originalStderr;
	}
}

const ROOT = path.dirname(find.up('pnpm-workspace.yaml', { cwd: import.meta.dirname })!);
const TEMPLATES_DIR = path.resolve(ROOT, 'packages', 'sv', 'src', 'create', 'templates');
const TEST_DIR = path.resolve(ROOT, 'packages', 'sv', '.test-output', 'create');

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

const templates = fs.readdirSync(TEMPLATES_DIR) as TemplateType[];

for (const template of templates.filter((t) => t !== 'addon')) {
	if (template[0] === '.') continue;

	for (const types of ['checkjs', 'typescript', 'none'] as LanguageType[]) {
		const project = `${template}-${types}`;
		const plainTypescript = template === 'minimal' && types === 'typescript';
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
					addOns: !plainTypescript,
					add: plainTypescript ? [] : ['eslint'],
					install: false,
					template,
					fromPlayground: undefined,
					dirCheck: false,
					downloadCheck: false
				})
			);
		}

		const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf-8'));

		if (plainTypescript) {
			test('minimal template uses TypeScript 7 directly without ESLint', () => {
				const deps = pkg.devDependencies;
				expect(isRangeWithin(deps.typescript, '^7.1.0')).toBe(true);
				expect(deps['@typescript/native']).toBeUndefined();
				expect(isRangeWithin(deps['svelte-check'], '>=4.8.1')).toBe(true);
				expect(pkg.scripts.check).toContain('svelte-check --tsconfig ./tsconfig.json');
				expect(isRangeWithin(deps['@sveltejs/ts-content-mapper'], '>=0.2.0')).toBe(true);
				const config = JSON.parse(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8'));
				expect(config.contentMappers).toEqual([
					{ package: '@sveltejs/ts-content-mapper', include: ['src/**/*'] }
				]);
			});
		}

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

		if (template === 'demo') {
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
	}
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
