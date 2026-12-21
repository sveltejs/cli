import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import * as p from '@clack/prompts';
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { getAddonDetails } from '../../addons/index.ts';
import { fetchCommunityAddons } from '../../core/community-addons.ts';
import {
	createLoadedAddon,
	defineAddon,
	defineAddonOptions,
	type Addon,
	type AddonDefinition,
	type SetupResult
} from '../../core/config.ts';
import { applyAddons, setupAddons } from '../../core/engine.ts';
import { createWorkspace } from '../../core/workspace.ts';
import { getNextSteps, promptAddonQuestions, resolvePreferredOptions } from '../add.ts';

// ESM namespace exports can't be spied on
vi.mock('@clack/prompts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@clack/prompts')>();
	return {
		...actual,
		select: vi.fn(),
		autocomplete: vi.fn(),
		multiselect: vi.fn(),
		autocompleteMultiselect: vi.fn(),
		spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
		log: {
			...actual.log,
			message: vi.fn(),
			info: vi.fn(),
			success: vi.fn(),
			step: vi.fn(),
			warn: vi.fn(),
			error: vi.fn()
		}
	};
});

const select = vi.mocked(p.select);
// a fixture, so a stale registry response can't break these tests
vi.mock('../../core/community-addons.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../core/community-addons.ts')>()),
	fetchCommunityAddons: vi.fn(() => [{ name: 'x', description: 'X', downloads: 1 }])
}));

// prompts are mocked above, but the non-interactive stdin guard runs before
// them: pretend the test process has an interactive terminal
const originalIsTTY = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
beforeAll(() => {
	Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
});
afterAll(() => {
	if (originalIsTTY) {
		Object.defineProperty(process.stdin, 'isTTY', originalIsTTY);
	} else {
		Object.defineProperty(process.stdin, 'isTTY', { value: undefined, configurable: true });
	}
});

const autocomplete = vi.mocked(p.autocomplete);
const multiselect = vi.mocked(p.multiselect);
const autocompleteMultiselect = vi.mocked(p.autocompleteMultiselect);
afterEach(() => {
	select.mockReset();
	autocomplete.mockReset();
	multiselect.mockReset();
	autocompleteMultiselect.mockReset();
});

const POSTGRES = { database: 'postgresql', postgresql: 'postgres.js', docker: false } as const;

function dashboardAddon(
	id = 'test-dashboard',
	drizzlePreferred: Record<string, unknown> = POSTGRES
) {
	return defineAddon({
		id,
		options: defineAddonOptions<{ template: 'base' | 'dashboard' }>()
			.add('template', {
				question: 'Template',
				type: 'select',
				default: 'base',
				options: [
					{ value: 'base', label: 'Base' },
					{ value: 'dashboard', label: 'Dashboard' }
				]
			})
			.build(),
		setup: ({ draftOptions, dependsOn }) => {
			if (draftOptions.template !== 'dashboard') return;
			dependsOn('drizzle', drizzlePreferred as never);
			dependsOn('better-auth', { demo: [] });
		},
		run: () => {}
	});
}

async function prompt(addons: Array<Addon<any, any>>, cliOptions: Record<string, string[]>) {
	const workspace = await createWorkspace({
		cwd: process.cwd(),
		packageManager: 'npm',
		override: { isKit: true, dependencies: {} }
	});
	return promptAddonQuestions({
		options: {
			cwd: process.cwd(),
			install: false,
			gitCheck: false,
			downloadCheck: false,
			addons: cliOptions
		},
		loadedAddons: addons.map((addon) => createLoadedAddon(addon)),
		workspace,
		command: 'add'
	});
}

const ids = (loaded: Array<{ addon: AddonDefinition }>) => loaded.map(({ addon }) => addon.id);

describe('searchable select', () => {
	const addon = defineAddon({
		id: 'example',
		options: defineAddonOptions()
			.add('template', {
				question: 'Which template?',
				type: 'select',
				searchable: true,
				default: 'base',
				options: [{ value: 'demo', label: 'Demo', hint: 'With examples' }, { value: 'base' }]
			})
			.build(),
		run: () => {}
	});

	it('uses autocomplete with the configured default and options', async () => {
		autocomplete.mockResolvedValueOnce('demo');
		const { answers } = await prompt([addon], { example: [] });

		expect(autocomplete).toHaveBeenCalledWith({
			message: 'Which template?',
			initialValue: 'base',
			options: addon.options.template.options
		});
		expect(select).not.toHaveBeenCalled();
		expect(answers.example.template).toBe('demo');
	});

	it('skips the prompt when the CLI supplies the answer', async () => {
		const { answers } = await prompt([addon], { example: ['template:demo'] });

		expect(autocomplete).not.toHaveBeenCalled();
		expect(answers.example.template).toBe('demo');
	});
});

describe('preferred options', () => {
	it('adds dependencies with preferred options from a CLI-selected template', async () => {
		const { answers, loadedAddons } = await prompt([dashboardAddon()], {
			'test-dashboard': ['template:dashboard']
		});

		expect(ids(loadedAddons)).toEqual(['test-dashboard', 'drizzle', 'better-auth']);
		expect(answers.drizzle).toEqual(POSTGRES);
		expect(answers['better-auth']).toEqual({ demo: [] });
	});

	it.each([
		['dashboard', ['test-dashboard', 'drizzle', 'better-auth']],
		['base', ['test-dashboard']]
	] as const)('asks the template before setup: %s', async (template, expected) => {
		select.mockResolvedValueOnce(template);

		const { answers, loadedAddons } = await prompt([dashboardAddon()], { 'test-dashboard': [] });

		expect(answers['test-dashboard'].template).toBe(template);
		expect(ids(loadedAddons)).toEqual(expected);
	});

	it('runs dependency setup with the preferred options of its parent', async () => {
		const drizzle = getAddonDetails('drizzle');
		const originalSetup = drizzle.setup;
		let seen: unknown;
		drizzle.setup = (workspace) => {
			seen = workspace.draftOptions.database;
			return originalSetup?.(workspace);
		};
		try {
			await prompt([dashboardAddon()], { 'test-dashboard': ['template:dashboard'] });
		} finally {
			drizzle.setup = originalSetup;
		}

		expect(seen).toBe('postgresql');
	});

	it('keeps CLI options of an explicitly selected dependency', async () => {
		const { answers } = await prompt([dashboardAddon(), getAddonDetails('drizzle')], {
			'test-dashboard': ['template:dashboard'],
			drizzle: ['database:sqlite', 'sqlite:libsql']
		});

		expect(answers.drizzle).toEqual({ database: 'sqlite', sqlite: 'libsql' });
	});

	it('drops preferred options made stale by a conflicting answer', async () => {
		select.mockResolvedValueOnce('sqlite').mockResolvedValueOnce('libsql');

		const { answers } = await prompt(
			[dashboardAddon('a'), dashboardAddon('b', { database: 'sqlite' })],
			{ a: ['template:dashboard'], b: ['template:dashboard'] }
		);

		expect(answers.drizzle).toEqual({ database: 'sqlite', sqlite: 'libsql' });
	});

	it.each([
		[{ database: 'oracle' }, /Invalid 'drizzle' preferred option from 'test-dashboard'/],
		[{ nope: true }, /Invalid 'drizzle' preferred option from 'test-dashboard'/],
		[{ database: 'sqlite', postgresql: 'neon' }, /Incompatible 'drizzle' option/]
	])('rejects invalid preferred options: %j', async (preferred, error) => {
		await expect(
			prompt([dashboardAddon('test-dashboard', preferred)], {
				'test-dashboard': ['template:dashboard']
			})
		).rejects.toThrow(error);
	});
});

describe('resolvePreferredOptions', () => {
	const drizzle = getAddonDetails('drizzle');
	const parent = (id: string, preferred: Record<string, unknown>) => ({
		id,
		setupResult: {
			dependsOn: ['drizzle'],
			preferredOptions: { drizzle: preferred },
			unsupported: [],
			runsAfter: ['drizzle'],
			additionalOptions: {}
		} satisfies SetupResult
	});

	it('leaves conflicting sibling values unanswered', () => {
		expect(
			resolvePreferredOptions(drizzle, [
				parent('a', { database: 'postgresql', docker: false }),
				parent('b', { database: 'sqlite' })
			])
		).toEqual({ docker: false });
	});

	it('does not revive a value after a conflict', () => {
		expect(
			resolvePreferredOptions(drizzle, [
				parent('a', { database: 'postgresql' }),
				parent('b', { database: 'sqlite' }),
				parent('c', { database: 'postgresql' })
			])
		).toEqual({});
	});
});

describe('CLI options', () => {
	it('keeps colons in string values', async () => {
		const addon = defineAddon({
			id: 'test-url',
			options: defineAddonOptions()
				.add('url', { question: 'URL', type: 'string', default: '' })
				.build(),
			run: () => {}
		});

		const { answers } = await prompt([addon], { 'test-url': ['url:https://example.com:8080'] });

		expect(answers['test-url'].url).toBe('https://example.com:8080');
	});
});

describe('next steps', () => {
	it('sees dependencies added by other add-ons in the same run', async () => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-next-steps-'));
		fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: {} }));
		const workspace = await createWorkspace({ cwd, packageManager: 'npm' });

		const depAdder = defineAddon({
			id: 'test-dep-adder',
			options: defineAddonOptions().build(),
			run: ({ sv }) => sv.devDependency('@sveltejs/adapter-cloudflare', '^8.0.2')
		});
		const consumer = defineAddon({
			id: 'test-consumer',
			options: defineAddonOptions().build(),
			run: () => {},
			nextSteps: ({ dependencyVersion }) => [
				dependencyVersion('@sveltejs/adapter-cloudflare') ? 'dep is visible' : 'dep is missing'
			]
		});

		const loadedAddons = [createLoadedAddon(depAdder), createLoadedAddon(consumer)];
		const setupResults = await setupAddons(loadedAddons, workspace, {});
		const { finalWorkspace } = await applyAddons({
			loadedAddons,
			workspace,
			options: {},
			setupResults
		});

		const steps = getNextSteps(loadedAddons, finalWorkspace, {}, setupResults);
		try {
			expect(steps.join('\n')).toContain('test-consumer:\n  - dep is visible');
		} finally {
			fs.rmSync(cwd, { recursive: true, force: true });
		}
	});
});

describe('add-on picker', () => {
	it('adds [community] as the last option', async () => {
		multiselect.mockResolvedValue([]);
		await prompt([], {});
		const options = multiselect.mock.calls[0][0].options;
		expect(options.at(-1)).toEqual({
			value: 'community',
			label: '[community]',
			hint: 'not reviewed by Svelte maintainers'
		});
	});

	it('skips the community picker when the list could not be fetched', async () => {
		vi.mocked(fetchCommunityAddons).mockRejectedValueOnce(new Error('offline'));
		multiselect.mockResolvedValue(['community']);
		const { loadedAddons } = await prompt([], {});
		expect(ids(loadedAddons)).toEqual([]);
		expect(autocompleteMultiselect).not.toHaveBeenCalled();
		expect(vi.mocked(p.log.info)).toHaveBeenCalledWith(expect.stringContaining('offline'));
	});

	it('continues with official picks when [community] selects nothing', async () => {
		multiselect.mockResolvedValue(['prettier', 'community']);
		autocompleteMultiselect.mockResolvedValue([]);
		const { loadedAddons } = await prompt([], {});
		expect(ids(loadedAddons)).toEqual(['prettier']);
		expect(autocompleteMultiselect).toHaveBeenCalledOnce();
	});
});
