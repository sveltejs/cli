import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import * as p from '@clack/prompts';
import { commandExists, pm, type AgentName } from '@sveltejs/sv-utils';
import * as walk from 'empathic/walk';
import { exec, execSync } from 'tinyexec';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditDependencies, installDependencies } from '../package-manager.ts';

vi.mock('tinyexec', () => ({ exec: vi.fn(), execSync: vi.fn() }));
/** Returned paths don't exist on disk, so the npm root lookup falls back to the cwd. */
vi.mock('empathic/walk', () => ({ up: vi.fn(() => ['/project']) }));
vi.mock('@sveltejs/sv-utils', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@sveltejs/sv-utils')>();
	return {
		...actual,
		commandExists: vi.fn(),
		pm: { ...actual.pm, version: vi.fn() }
	};
});
vi.mock('@clack/prompts', () => ({
	taskLog: vi.fn(),
	log: { warn: vi.fn() },
	cancel: vi.fn()
}));

function syncResult(exitCode: number, stdout = '', stderr = '') {
	return { exitCode, stdout, stderr } as unknown as ReturnType<typeof execSync>;
}

function auditResult(exitCode: number, stdout = '', stderr = '') {
	vi.mocked(execSync).mockReturnValue(syncResult(exitCode, stdout, stderr));
}

/** The display-only npm invocation lowers the failure threshold; pnpm exits non-zero on any finding. */
function auditArgs(agent: AgentName): string[] {
	return agent === 'npm' ? ['audit', '--audit-level=info'] : ['audit'];
}

/** The audit-opt-out query and the audit run both go through `execSync`; route by args. */
function routeExec(config: ReturnType<typeof syncResult>, audit: ReturnType<typeof syncResult>) {
	vi.mocked(execSync).mockImplementation(((command: string, args: string[]) =>
		args.includes('config') ? config : audit) as unknown as typeof execSync);
}

function packageManagerVersion(major: number, minor = 0, patch = 0) {
	vi.mocked(pm.version).mockReturnValue({
		major,
		minor,
		patch,
		version: `${major}.${minor}.${patch}`
	});
}

/** A streaming install child: lines are consumed through the async iterator, then the exit code is read. */
function installResult(lines: string[], exitCode: number | undefined) {
	let index = 0;
	return {
		exitCode,
		[Symbol.asyncIterator]() {
			return {
				next: () =>
					Promise.resolve(
						index < lines.length
							? { done: false as const, value: lines[index++] }
							: { done: true as const }
					)
			};
		}
	} as unknown as ReturnType<typeof exec>;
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
	])('uses the builtin for Yarn %s.%s', (major, minor, args) => {
		packageManagerVersion(major, minor);
		auditResult(0);

		expect(auditDependencies('yarn', '/project')).toBeUndefined();

		expect(pm.version).toHaveBeenCalledWith({ cwd: '/project', packageManager: 'yarn' });
		expect(execSync).toHaveBeenCalledExactlyOnceWith('yarn', args, {
			nodeOptions: { cwd: '/project' },
			nodePath: false,
			throwOnError: false
		});
	});

	it.each([
		[0, 27],
		[1, 11],
		[2, 0],
		[2, 3],
		[5, 0]
	])('skips Yarn %s.%s without a known audit builtin', (major, minor) => {
		packageManagerVersion(major, minor);

		expect(auditDependencies('yarn', '/project')).toBeUndefined();

		expect(execSync).not.toHaveBeenCalled();
	});

	it('skips Yarn when version detection fails', () => {
		vi.mocked(pm.version).mockReturnValue(undefined);

		expect(auditDependencies('yarn', '/project')).toBeUndefined();

		expect(execSync).not.toHaveBeenCalled();
	});

	it.each([
		[1, 2, 15],
		[1, 2, 16],
		[1, 3, 0]
	])('uses the builtin for Bun %s.%s.%s', (major, minor, patch) => {
		packageManagerVersion(major, minor, patch);
		auditResult(1, 'vulnerability report');

		expect(auditDependencies('bun', '/project')).toBe('vulnerability report');

		expect(pm.version).toHaveBeenCalledWith({ cwd: '/project', packageManager: 'bun' });
		expect(execSync).toHaveBeenCalledExactlyOnceWith('bun', ['audit'], {
			nodeOptions: { cwd: '/project' },
			nodePath: false,
			throwOnError: false
		});
	});

	it.each([
		[0, 8, 0],
		[1, 0, 0],
		[1, 1, 99],
		[1, 2, 14],
		[2, 0, 0]
	])('skips Bun %s.%s.%s without a known audit builtin', (major, minor, patch) => {
		packageManagerVersion(major, minor, patch);

		expect(auditDependencies('bun', '/project')).toBeUndefined();

		expect(execSync).not.toHaveBeenCalled();
	});

	it('skips Bun when version detection fails', () => {
		vi.mocked(pm.version).mockReturnValue(undefined);

		expect(auditDependencies('bun', '/project')).toBeUndefined();

		expect(execSync).not.toHaveBeenCalled();
	});

	it('preserves deno audits and their reports', () => {
		auditResult(1, 'vulnerability report');

		expect(auditDependencies('deno', '/project')).toBe('vulnerability report');

		expect(pm.version).not.toHaveBeenCalled();
		expect(execSync).toHaveBeenCalledExactlyOnceWith('deno', ['audit'], {
			nodeOptions: { cwd: '/project' },
			nodePath: false,
			throwOnError: false
		});
	});

	it.each<AgentName>(['npm', 'pnpm'])(
		'skips the %s audit when auditing is disabled in its config',
		(agent) => {
			routeExec(syncResult(0, 'false\n'), syncResult(1, 'vulnerability report'));

			expect(auditDependencies(agent, '/project')).toBeUndefined();

			// exactly once: a second call would mean the audit ran despite the opt-out
			expect(execSync).toHaveBeenCalledExactlyOnceWith(agent, ['config', 'get', 'audit'], {
				nodeOptions: { cwd: '/project' },
				nodePath: false,
				throwOnError: false
			});
		}
	);

	it.each<AgentName>(['npm', 'pnpm'])(
		'audits %s when its config setting is not an explicit false',
		(agent) => {
			routeExec(syncResult(0, 'true\n'), syncResult(1, 'vulnerability report'));

			expect(auditDependencies(agent, '/project')).toBe('vulnerability report');

			expect(execSync).toHaveBeenNthCalledWith(1, agent, ['config', 'get', 'audit'], {
				nodeOptions: { cwd: '/project' },
				nodePath: false,
				throwOnError: false
			});
			expect(execSync).toHaveBeenNthCalledWith(2, agent, auditArgs(agent), {
				nodeOptions: { cwd: '/project' },
				nodePath: false,
				throwOnError: false
			});
		}
	);

	it.each<AgentName>(['npm', 'pnpm'])('audits %s when its config setting is unset', (agent) => {
		routeExec(syncResult(0, ''), syncResult(1, 'vulnerability report'));

		expect(auditDependencies(agent, '/project')).toBe('vulnerability report');

		expect(execSync).toHaveBeenCalledTimes(2);
		expect(execSync).toHaveBeenLastCalledWith(agent, auditArgs(agent), {
			nodeOptions: { cwd: '/project' },
			nodePath: false,
			throwOnError: false
		});
	});

	it.each<AgentName>(['npm', 'pnpm'])(
		'audits %s when the config query prints garbage (fail open)',
		(agent) => {
			routeExec(syncResult(0, 'not-a-bool'), syncResult(1, 'vulnerability report'));

			expect(auditDependencies(agent, '/project')).toBe('vulnerability report');

			expect(execSync).toHaveBeenNthCalledWith(2, agent, auditArgs(agent), {
				nodeOptions: { cwd: '/project' },
				nodePath: false,
				throwOnError: false
			});
		}
	);

	it('shows npm advisories below the configured failure threshold', () => {
		const report = '# npm audit report\n\n1 moderate severity vulnerability';
		routeExec(syncResult(0, 'true\n'), syncResult(1, report));

		expect(auditDependencies('npm', '/project')).toBe(report);

		expect(execSync).toHaveBeenLastCalledWith('npm', ['audit', '--audit-level=info'], {
			nodeOptions: { cwd: '/project' },
			nodePath: false,
			throwOnError: false
		});
	});

	it('audits pnpm when the config query fails (fail open)', () => {
		routeExec(syncResult(1, 'pnpm error'), syncResult(1, 'vulnerability report'));

		expect(auditDependencies('pnpm', '/project')).toBe('vulnerability report');

		expect(execSync).toHaveBeenCalledTimes(2);
	});

	it('skips the npm audit when the config query fails (fail closed)', () => {
		routeExec(syncResult(1, 'npm error ENOWORKSPACES'), syncResult(1, 'vulnerability report'));

		expect(auditDependencies('npm', '/project')).toBeUndefined();

		// exactly once: a second call would mean the audit ran despite the unreadable opt-out
		expect(execSync).toHaveBeenCalledExactlyOnceWith('npm', ['config', 'get', 'audit'], {
			nodeOptions: { cwd: '/project' },
			nodePath: false,
			throwOnError: false
		});
	});

	it('queries the npm audit opt-out at the workspace root, not the member', () => {
		// real directories so the root lookup reads the actual filesystem
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-npm-workspace-'));
		const member = path.join(root, 'apps', 'web');
		fs.mkdirSync(member, { recursive: true });
		fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ workspaces: ['apps/*'] }));
		vi.mocked(walk.up).mockReturnValue([member, root]);

		routeExec(syncResult(0, 'false\n'), syncResult(1, 'vulnerability report'));

		expect(auditDependencies('npm', member)).toBeUndefined();

		// from a member the query would exit with ENOWORKSPACES: the root opt-out governs
		expect(execSync).toHaveBeenCalledExactlyOnceWith('npm', ['config', 'get', 'audit'], {
			nodeOptions: { cwd: root },
			nodePath: false,
			throwOnError: false
		});

		fs.rmSync(root, { recursive: true, force: true });
	});

	it('reports Berry audit failures without falling back to yarn audit', () => {
		packageManagerVersion(4);
		auditResult(1, 'audit unavailable');

		expect(auditDependencies('yarn', '/project')).toBe('audit unavailable');

		expect(execSync).toHaveBeenCalledExactlyOnceWith('yarn', ['npm', 'audit'], {
			nodeOptions: { cwd: '/project' },
			nodePath: false,
			throwOnError: false
		});
	});
});

describe('installDependencies', () => {
	function mockInstall(lines: string[], exitCode: number | undefined) {
		vi.mocked(commandExists).mockReturnValue(true);
		vi.mocked(p.taskLog).mockReturnValue({
			message: vi.fn(),
			success: vi.fn(),
			error: vi.fn()
		} as never);
		vi.mocked(exec).mockReturnValue(installResult(lines, exitCode));
	}

	it('fails an install terminated by a signal instead of auditing it', async () => {
		// no exit code means the child was killed: even a recognized pnpm result must not count
		mockInstall(['ERR_PNPM_IGNORED_BUILDS... skip the build scripts'], undefined);
		const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
			throw 'process.exit';
		});

		await expect(installDependencies('pnpm', '/project')).rejects.toBe('process.exit');
		expect(exit).toHaveBeenCalledWith(2);
		expect(exit.mockRestore()).toBeUndefined();

		// neither the audit opt-out query nor the audit itself may run
		expect(execSync).not.toHaveBeenCalled();
	});

	it('still recognizes pnpm ignored-builds on a real non-zero exit', async () => {
		mockInstall(['ERR_PNPM_IGNORED_BUILDS... skip the build scripts'], 1);
		const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
			throw 'process.exit';
		});

		await expect(installDependencies('pnpm', '/project')).resolves.toBe(true);
		expect(exit).not.toHaveBeenCalled();
		exit.mockRestore();

		// the successful install proceeds to the audit
		expect(execSync).toHaveBeenCalledTimes(2);
	});
});
