import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import * as p from '@clack/prompts';
import {
	AGENTS,
	type AgentName,
	commandExists,
	color,
	coerceVersion,
	detect,
	isRangeWithin,
	isVersionUnsupportedBelow,
	pm,
	resolveCommand,
	transforms,
	type TransformFn
} from '@sveltejs/sv-utils';
import { Option } from 'commander';
import * as find from 'empathic/find';
import { exec, execSync } from 'tinyexec';
import { errorAndExit } from './common.ts';

export const AGENT_NAMES: AgentName[] = AGENTS.filter(
	(agent): agent is AgentName => !agent.includes('@')
);

export const installOption: Option = new Option(
	'--install <package-manager>',
	'installs dependencies with a specified package manager'
).choices(AGENT_NAMES);

export const packageManagerOption: Option = new Option(
	'--package-manager <package-manager>',
	'package manager to use (combine with --no-install to skip installing)'
).choices(AGENT_NAMES);

export function hasInstallConflict(argv: string[]): boolean {
	return (
		argv.some((arg) => arg === '--install' || arg.startsWith('--install=')) &&
		argv.includes('--no-install')
	);
}

/** `--install <pm>` is shorthand for `--package-manager <pm>` with install on. */
export function normalizeInstallFlags<
	T extends { install: boolean | AgentName; packageManager?: AgentName }
>({
	install,
	packageManager,
	...rest
}: T): Omit<T, 'install' | 'packageManager'> & { install: boolean; packageManager?: AgentName } {
	if (typeof install === 'boolean') return { ...rest, install, packageManager };
	if (packageManager && packageManager !== install) {
		errorAndExit(
			`The ${color.command(`--install ${install}`)} and ${color.command(
				`--package-manager ${packageManager}`
			)} options cannot be used together.`
		);
	}
	return { ...rest, install: true, packageManager: install };
}

export function exitOnInstallConflict(argv: string[]): void {
	if (hasInstallConflict(argv)) {
		errorAndExit(
			`The ${color.command('--install')} and ${color.command('--no-install')} options cannot be used together.`
		);
	}
}

export async function packageManagerPrompt(cwd: string): Promise<AgentName | undefined> {
	const detected = await detect({ cwd });
	const agent = detected?.name ?? getUserAgent();

	// If we are in a non interactive environment just go with the detected package manager.
	// There is no need to prompt in that case.
	if (!process.stdin.isTTY || !process.stdout.isTTY) return agent;

	const agentOptions = [
		{ label: 'None', value: undefined },
		...AGENT_NAMES.filter(isInstalled).map((agent) => ({ value: agent }))
	];

	const pm = await p.select({
		message: 'Detected package managers. Which one should we use to install dependencies?',
		options: agentOptions,
		initialValue: agent
	});

	if (p.isCancel(pm)) {
		p.cancel('Operation cancelled.');
		process.exit(1);
	}

	return pm;
}

/** Returns `false` when the package manager isn't installed and the install was skipped. */
export async function installDependencies(
	agent: AgentName,
	cwd: string,
	flags: string[] = []
): Promise<boolean> {
	if (!isInstalled(agent)) {
		p.log.warn(`${color.command(agent)} is not installed, skipping dependency installation.`);
		return false;
	}

	const task = p.taskLog({
		title: `Installing dependencies with ${color.command(agent)}...`,
		limit: Math.ceil(process.stdout.rows / 2),
		spacing: 0,
		retainLog: true
	});

	const { command, args } = resolveCommand(agent, 'install', flags)!;

	const proc = exec(command, args, { nodeOptions: { cwd }, throwOnError: false });

	const output: string[] = [];
	try {
		for await (const line of proc) {
			// line will be from stderr/stdout in the order you'd see it in a term
			output.push(line);
			task.message(line);
		}
	} catch {
		// fall through to exit-code handling below
	}

	const exitCode = proc.exitCode;
	const succeeded = exitCode === 0;
	const ignoredBuilds =
		exitCode !== undefined &&
		!succeeded &&
		agent === 'pnpm' &&
		output.join('\n').includes('ERR_PNPM_IGNORED_BUILDS');

	if (!succeeded && !ignoredBuilds) {
		task.error('Failed to install dependencies');
		p.cancel('Operation failed.');
		process.exit(2);
	}

	const report = auditDependencies(agent, cwd);
	task.success(`Successfully installed dependencies with ${color.command(agent)}`);
	if (ignoredBuilds) {
		p.log.warn(
			`Some build scripts were skipped. Run ${color.command(`${agent} approve-builds`)} to approve them.`
		);
	}
	if (report) p.log.warn(report);
	return true;
}

/**
 * `package-manager-detector` has no audit command, so agents with a supported equivalent are resolved here.
 */
type AuditRule = { args: string[]; range?: string; configCheck?: string[] };

const AUDIT_RULES: Partial<Record<AgentName, AuditRule[]>> = {
	npm: [
		{
			args: [
				'audit',
				// audit with the lowest level so all advisories are surfaced
				'--audit-level=info'
			],
			configCheck: ['config', 'get', 'audit']
		}
	],
	pnpm: [{ args: ['audit'], configCheck: ['config', 'get', 'audit'] }],
	deno: [{ args: ['audit'] }],
	yarn: [
		{ args: ['audit'], range: '>=1.12.0 <2.0.0' },
		{ args: ['npm', 'audit'], range: '>=2.4.0 <5.0.0' }
	],
	bun: [{ args: ['audit'], range: '>=1.2.15 <2.0.0' }]
};

function isAuditDisabled(agent: AgentName, check: string[], cwd: string): boolean {
	const root = agent === 'npm' ? npmProjectRoot(cwd) : cwd;
	// without a resolvable project the opt-out can't be honored: skip the audit (fail closed)
	if (!root) return true;

	try {
		const { exitCode, stdout } = execSync(agent, check, {
			nodeOptions: { cwd: root },
			// resolves via `PATH` instead of `<cwd>/node_modules/.bin`
			nodePath: false,
			throwOnError: false
		});
		if (agent === 'npm' && exitCode !== 0) return true;
		return exitCode === 0 && stdout.trim() === 'false';
	} catch {
		// npm doesn't audit when the query fails; other agents do
		return agent === 'npm';
	}
}

/**
 * npm applies config from the project it targets, so the opt-out must be read from the root npm
 * itself resolves. A descendant with its own package.json (e.g. a standalone example beside a
 * workspace) is not governed by an ancestor's `workspaces` field, so walking manifests for one
 * selects the wrong root and misses the member's own `audit=false`. An unresolvable root is
 * reported as absent: the caller fails closed rather than auditing under an unverified opt-out.
 */
function npmProjectRoot(cwd: string): string | undefined {
	try {
		const { exitCode, stdout } = execSync('npm', ['prefix'], {
			nodeOptions: { cwd },
			// resolves via `PATH` instead of `<cwd>/node_modules/.bin`
			nodePath: false,
			throwOnError: false
		});
		const root = stdout.trim();
		return exitCode === 0 && root ? root : undefined;
	} catch {
		return;
	}
}

function resolveAudit(agent: AgentName, cwd: string): { args: string[] } | undefined {
	const rules = AUDIT_RULES[agent];
	if (!rules) return;

	const needsVersion = rules.some((rule) => rule.range);
	const version = needsVersion ? pm.version({ cwd, packageManager: agent }) : undefined;
	if (needsVersion && !version) return;

	for (const rule of rules) {
		if (rule.range && !(version && isRangeWithin(version.version, rule.range))) continue;
		if (rule.configCheck && isAuditDisabled(agent, rule.configCheck, cwd)) return;
		if (agent === 'pnpm' && isPnpmOffline(cwd)) return;
		return { args: rule.args };
	}
}

/**
 * pnpm's explicit offline mode serves the install entirely from the local store, so a following
 * registry-bound audit only sends the dependency inventory to the registry (or fails with a fetch
 * stack trace when the registry is unreachable). `preferOffline` is a separate setting that
 * permits requests, so only `offline: true` suppresses the audit. An unreadable setting fails
 * open: the audit runs as it would otherwise.
 */
function isPnpmOffline(cwd: string): boolean {
	try {
		const { exitCode, stdout } = execSync('pnpm', ['config', 'get', 'offline'], {
			nodeOptions: { cwd },
			// resolves via `PATH` instead of `<cwd>/node_modules/.bin`
			nodePath: false,
			throwOnError: false
		});
		return exitCode === 0 && stdout.trim() === 'true';
	} catch {
		return false;
	}
}

/**
 * Runs the package manager's audit command and returns its report. Install logs are hidden
 * once the task log completes, which would otherwise swallow the audit report, so the caller
 * is responsible for logging it. A clean audit (and any failure, e.g. being offline) yields
 * `undefined`: the audit is best-effort and never affects the install result.
 */
export const auditDependencies = (agent: AgentName, cwd: string): string | undefined => {
	const command = resolveAudit(agent, cwd);
	if (!command) return;

	try {
		const { exitCode, stdout, stderr } = execSync(agent, command.args, {
			nodeOptions: { cwd },
			// resolves via `PATH` instead of `<cwd>/node_modules/.bin`
			nodePath: false,
			throwOnError: false
		});
		const report = `${stdout}\n${stderr}`.trim();

		// a clean audit is silent, anything the audit prints on a non-zero exit is reported as-is
		return exitCode !== 0 && report ? report : undefined;
	} catch {
		// a spawn failure stays silent: the audit is best-effort and never affects the install result
		return;
	}
};

export async function detectPackageManager(cwd: string): Promise<AgentName> {
	const detected = await detect({ cwd });
	return detected?.name ?? getUserAgent() ?? 'npm';
}

function getUserAgent(): AgentName | undefined {
	const userAgent = process.env.npm_config_user_agent;
	if (!userAgent) return undefined;

	const pmSpec = userAgent.split(' ')[0]!;
	const separatorPos = pmSpec.lastIndexOf('/');
	const name = pmSpec.substring(0, separatorPos) as AgentName;
	return AGENTS.includes(name) ? name : undefined;
}

const installedCache = new Map<AgentName, boolean>();
function isInstalled(agent: AgentName): boolean {
	const cached = installedCache.get(agent);
	if (cached !== undefined) return cached;
	const installed = commandExists(agent);
	installedCache.set(agent, installed);
	return installed;
}

/** The CLI runs outside the add-on pipeline, so it hands `pm.allowBuilds` a direct-to-disk `sv`. */
export function addAllowBuilds(options: ProjectOptions & { packages: string[] }): void {
	const { cwd, packageManager, packages } = options;
	if (!packageManager) return;

	pm.allowBuilds({
		sv: { file: (filePath, edit) => transformFile(path.resolve(cwd, filePath), edit) },
		file: { findUp: (name) => find.up(name, { cwd }) ?? path.join(cwd, name) },
		cwd,
		packageManager,
		packages
	});
}

type ProjectOptions = {
	cwd: string;
	packageManager: AgentName | null | undefined;
};

/** Before 10.5, `pnpm-workspace.yaml` must list `packages`, so a settings-only one breaks `pnpm install`. */
function pnpmReadsWorkspaceSettings(cwd: string): boolean {
	const detected = pm.version({ cwd, packageManager: 'pnpm' });
	return !detected || !isVersionUnsupportedBelow(detected.version, '10.5.0');
}

/** pnpm >= 10.5 reads its settings from `pnpm-workspace.yaml`, others from `.npmrc`. */
export function addEngineStrict(options: ProjectOptions): void {
	if (options.packageManager === 'pnpm' && pnpmReadsWorkspaceSettings(options.cwd)) {
		transformFile(
			path.join(options.cwd, 'pnpm-workspace.yaml'),
			transforms.yaml(({ data }) => data.set('engineStrict', true))
		);
	} else {
		transformFile(
			path.join(options.cwd, '.npmrc'),
			transforms.text(({ content, text }) =>
				text.upsert(content, 'engine-strict', { value: 'true' })
			)
		);
	}
}

const fallbackNodeVersion = /* update-deps: node@26 */ '^26.15.1';
const fallbackPnpmVersion = /* update-deps: pnpm */ '^12.30.1';

/**
 * When `pnpm` is selected, pin the project's `devEngines` to the pnpm and node
 * actually in play, so the project reproduces its toolchain anywhere.
 */
export function addDevEngines(options: ProjectOptions): void {
	if (options.packageManager !== 'pnpm') return;

	const detected = pm.version({ cwd: options.cwd, packageManager: 'pnpm' });
	const pmVersion = detected ? `^${detected.version}` : fallbackPnpmVersion;
	const nodeVersion = coerceVersion(process.versions.node ?? '').version;
	const runtimeVersion = nodeVersion ? `^${nodeVersion}` : fallbackNodeVersion;

	transformFile(
		path.join(options.cwd, 'package.json'),
		transforms.json((file) => {
			file.data.devEngines ??= {
				packageManager: { name: 'pnpm', version: pmVersion, onFail: 'download' },
				runtime: { name: 'node', version: runtimeVersion, onFail: 'download' }
			};
		})
	);
}

/** Missing file is treated as empty, so the transform can create it. */
function transformFile(filePath: string, transform: TransformFn): void {
	const content = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
	const newContent = transform(content);
	if (newContent && newContent !== content) fs.writeFileSync(filePath, newContent, 'utf-8');
}
