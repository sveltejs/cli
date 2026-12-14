import { pm, type AgentName } from '@sveltejs/sv-utils';
import { exec } from 'tinyexec';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditDependencies } from '../package-manager.ts';

vi.mock('tinyexec', () => ({ exec: vi.fn() }));
vi.mock('@sveltejs/sv-utils', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@sveltejs/sv-utils')>();
	return { ...actual, pm: { ...actual.pm, version: vi.fn() } };
});

function auditResult(exitCode: number, lines: string[] = []) {
	vi.mocked(exec).mockReturnValue({
		exitCode,
		async *[Symbol.asyncIterator]() {
			yield* await Promise.resolve(lines);
		}
	} as unknown as ReturnType<typeof exec>);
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

	it.each<AgentName>(['npm', 'pnpm', 'deno'])(
		'preserves %s audits and their reports',
		async (agent) => {
			auditResult(1, ['vulnerability report']);

			await expect(auditDependencies(agent, '/project')).resolves.toBe('vulnerability report');

			expect(pm.version).not.toHaveBeenCalled();
			expect(exec).toHaveBeenCalledExactlyOnceWith(agent, ['audit'], {
				nodeOptions: { cwd: '/project' },
				throwOnError: false
			});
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
