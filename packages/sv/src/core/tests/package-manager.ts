import { pm, type AgentName } from '@sveltejs/sv-utils';
import { exec, execSync } from 'tinyexec';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditDependencies } from '../package-manager.ts';

vi.mock('tinyexec', () => ({ exec: vi.fn(), execSync: vi.fn() }));
vi.mock('@sveltejs/sv-utils', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@sveltejs/sv-utils')>();
	return { ...actual, pm: { ...actual.pm, version: vi.fn() } };
});

function execResult(exitCode: number, lines: string[] = []) {
	return {
		exitCode,
		async *[Symbol.asyncIterator]() {
			yield* await Promise.resolve(lines);
		}
	} as unknown as ReturnType<typeof exec>;
}

function configResult(exitCode: number, stdout: string) {
	return { exitCode, stdout } as unknown as ReturnType<typeof execSync>;
}

function auditResult(exitCode: number, lines: string[] = []) {
	vi.mocked(exec).mockReturnValue(execResult(exitCode, lines));
}

/** The audit-opt-out query goes through `execSync`, the audit itself through `exec`. */
function routeExec(config: ReturnType<typeof configResult>, audit: ReturnType<typeof execResult>) {
	vi.mocked(execSync).mockReturnValue(config);
	vi.mocked(exec).mockReturnValue(audit);
}

function packageManagerVersion(major: number, minor = 0, patch = 0) {
	vi.mocked(pm.version).mockReturnValue({
		major,
		minor,
		patch,
		version: `${major}.${minor}.${patch}`
	});
}

beforeEach(() => auditResult(0));
afterEach(() => vi.resetAllMocks());

describe('auditDependencies', () => {
	it.each([
		[1, 12, ['audit']],
		[1, 22, ['audit']],
		[2, 4, ['npm', 'audit']],
		[3, 0, ['npm', 'audit']],
		[4, 0, ['npm', 'audit']]
	])('uses the builtin for Yarn %s.%s', async (major, minor, args) => {
		packageManagerVersion(major, minor);
		auditResult(0);

		await expect(auditDependencies('yarn', '/project')).resolves.toBeUndefined();

		expect(pm.version).toHaveBeenCalledWith({ cwd: '/project', packageManager: 'yarn' });
		expect(exec).toHaveBeenCalledExactlyOnceWith('yarn', args, {
			nodeOptions: { cwd: '/project' },
			throwOnError: false
		});
	});

	it.each([
		[0, 27],
		[1, 11],
		[2, 0],
		[2, 3],
		[5, 0]
	])('skips Yarn %s.%s without a known audit builtin', async (major, minor) => {
		packageManagerVersion(major, minor);

		await expect(auditDependencies('yarn', '/project')).resolves.toBeUndefined();

		expect(exec).not.toHaveBeenCalled();
	});

	it('skips Yarn when version detection fails', async () => {
		vi.mocked(pm.version).mockReturnValue(undefined);

		await expect(auditDependencies('yarn', '/project')).resolves.toBeUndefined();

		expect(exec).not.toHaveBeenCalled();
	});

	it.each([
		[1, 2, 15],
		[1, 2, 16],
		[1, 3, 0]
	])('uses the builtin for Bun %s.%s.%s', async (major, minor, patch) => {
		packageManagerVersion(major, minor, patch);
		auditResult(1, ['vulnerability report']);

		await expect(auditDependencies('bun', '/project')).resolves.toBe('vulnerability report');

		expect(pm.version).toHaveBeenCalledWith({ cwd: '/project', packageManager: 'bun' });
		expect(exec).toHaveBeenCalledExactlyOnceWith('bun', ['audit'], {
			nodeOptions: { cwd: '/project' },
			throwOnError: false
		});
	});

	it.each([
		[0, 8, 0],
		[1, 0, 0],
		[1, 1, 99],
		[1, 2, 14],
		[2, 0, 0]
	])('skips Bun %s.%s.%s without a known audit builtin', async (major, minor, patch) => {
		packageManagerVersion(major, minor, patch);

		await expect(auditDependencies('bun', '/project')).resolves.toBeUndefined();

		expect(exec).not.toHaveBeenCalled();
	});

	it('skips Bun when version detection fails', async () => {
		vi.mocked(pm.version).mockReturnValue(undefined);

		await expect(auditDependencies('bun', '/project')).resolves.toBeUndefined();

		expect(exec).not.toHaveBeenCalled();
	});

	it('preserves deno audits and their reports', async () => {
		auditResult(1, ['vulnerability report']);

		await expect(auditDependencies('deno', '/project')).resolves.toBe('vulnerability report');

		expect(pm.version).not.toHaveBeenCalled();
		expect(exec).toHaveBeenCalledExactlyOnceWith('deno', ['audit'], {
			nodeOptions: { cwd: '/project' },
			throwOnError: false
		});
	});

	it.each<AgentName>(['npm', 'pnpm'])(
		'skips the %s audit when auditing is disabled in its config',
		async (agent) => {
			routeExec(configResult(0, 'false\n'), execResult(1, ['vulnerability report']));

			await expect(auditDependencies(agent, '/project')).resolves.toBeUndefined();

			expect(execSync).toHaveBeenCalledExactlyOnceWith(agent, ['config', 'get', 'audit'], {
				nodeOptions: { cwd: '/project' },
				throwOnError: false
			});
			expect(exec).not.toHaveBeenCalled();
		}
	);

	it.each<AgentName>(['npm', 'pnpm'])(
		'audits %s when its config setting is not an explicit false',
		async (agent) => {
			routeExec(configResult(0, 'true\n'), execResult(1, ['vulnerability report']));

			await expect(auditDependencies(agent, '/project')).resolves.toBe('vulnerability report');

			expect(execSync).toHaveBeenCalledExactlyOnceWith(agent, ['config', 'get', 'audit'], {
				nodeOptions: { cwd: '/project' },
				throwOnError: false
			});
			expect(exec).toHaveBeenCalledExactlyOnceWith(agent, ['audit'], {
				nodeOptions: { cwd: '/project' },
				throwOnError: false
			});
		}
	);

	it.each<AgentName>(['npm', 'pnpm'])(
		'audits %s when its config setting is unset',
		async (agent) => {
			routeExec(configResult(0, ''), execResult(1, ['vulnerability report']));

			await expect(auditDependencies(agent, '/project')).resolves.toBe('vulnerability report');

			expect(exec).toHaveBeenCalledTimes(1);
		}
	);

	it.each<AgentName>(['npm', 'pnpm'])(
		'audits %s when the config query fails or prints garbage (fail open)',
		async (agent) => {
			for (const config of [configResult(1, 'npm error'), configResult(0, 'not-a-bool')]) {
				routeExec(config, execResult(1, ['vulnerability report']));
				vi.mocked(exec).mockClear();

				await expect(auditDependencies(agent, '/project')).resolves.toBe('vulnerability report');

				expect(exec).toHaveBeenCalledTimes(1);
			}
		}
	);

	it('reports Berry audit failures without falling back to yarn audit', async () => {
		packageManagerVersion(4);
		auditResult(1, ['audit unavailable']);

		await expect(auditDependencies('yarn', '/project')).resolves.toBe('audit unavailable');

		expect(exec).toHaveBeenCalledExactlyOnceWith('yarn', ['npm', 'audit'], {
			nodeOptions: { cwd: '/project' },
			throwOnError: false
		});
	});
});
