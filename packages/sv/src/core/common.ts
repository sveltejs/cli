import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import * as p from '@clack/prompts';
import {
	color,
	isVersionUnsupportedBelow,
	type AgentName,
	resolveCommandArray
} from '@sveltejs/sv-utils';
import { Option, type Argument, type Command, type Help, type HelpConfiguration } from 'commander';
import * as v from 'valibot';
import pkg from '../../package.json' with { type: 'json' };
import type { LoadedAddon, Verification } from './config.ts';
import { UnsupportedError } from './errors.ts';

const StringRecordSchema = v.record(v.string(), v.string());
export const PackageJSONSchema = v.looseObject({
	name: v.string(),
	version: v.string(),
	peerDependencies: v.optional(StringRecordSchema),
	dependencies: v.optional(StringRecordSchema),
	devDependencies: v.optional(StringRecordSchema),
	repository: v.optional(v.union([v.string(), v.looseObject({ url: v.optional(v.string()) })])),
	dist: v.optional(v.looseObject({ tarball: v.optional(v.string()) })),
	exports: v.optional(v.union([v.string(), v.array(v.string()), v.record(v.string(), v.any())])),
	scripts: v.optional(StringRecordSchema)
});
export type PackageJSON = v.InferOutput<typeof PackageJSONSchema>;

/** Returns a copy of `obj` with keys sorted alphabetically */
export function sort_record<T>(obj: Record<string, T>): Record<string, T> {
	return Object.fromEntries(
		Object.keys(obj)
			.sort()
			.map((key) => [key, obj[key]])
	);
}

export const cliOptions = {
	cwd: new Option('-C, --cwd <path>', 'path to working directory'),
	noGitCheck: new Option('--no-git-check', 'even if some files are dirty, no prompt will be shown'),
	noDownloadCheck: new Option(
		'--no-download-check',
		'do not warn about downloads from community add-ons'
	),
	noInstall: new Option('--no-install', 'skip installing dependencies')
};

// a file whose whole content is a single @import (e.g. CLAUDE.md -> @../AGENTS.md)
const RX_IMPORT_ONLY = /^\s*@\S+\s*$/;

const NO_PREFIX = '--no-';
let options: readonly Option[] = [];

function getLongFlag(flags: string) {
	return flags
		.split(',')
		.map((f) => f.trim())
		.find((f) => f.startsWith('--'));
}

export const helpConfig: HelpConfiguration = {
	argumentDescription: formatDescription,
	optionDescription: formatDescription,
	visibleOptions(cmd) {
		// hack so that we can access existing options in `optionTerm`
		options = cmd.options;

		const visible = cmd.options.filter((o) => !o.hidden);
		const show: Option[] = [];
		// hide any `--no-` flag variants if there's an existing flag of a similar name
		// e.g. `--types` and `--no-types` will combine into a single `--[no-]types` flag
		for (const option of visible) {
			const flag = getLongFlag(option.flags);
			if (flag?.startsWith(NO_PREFIX)) {
				const stripped = flag.slice(NO_PREFIX.length);
				const isNoVariant = visible.some((o) => getLongFlag(o.flags)?.startsWith(`--${stripped}`));
				if (isNoVariant) continue;
			}
			show.push(option);
		}
		return show;
	},
	optionTerm(option) {
		const longFlag = getLongFlag(option.flags);
		const flag = longFlag?.split(' ').at(0);
		if (!flag || !longFlag) return option.flags;

		// check if there's a `--no-{flag}` variant
		const noVariant = `--no-${flag.slice(2)}`;
		const hasVariant = options.some((o) => getLongFlag(o.flags) === noVariant);
		if (hasVariant) {
			return `--[no-]${longFlag.slice(2)}`;
		}

		return option.flags;
	},
	styleCommandText: (str) => color.success(str),
	styleDescriptionText: (str) => color.optional(str)
};

function formatDescription(arg: Option | Argument): string {
	let output = arg.description;
	if (arg.defaultValue !== undefined && String(arg.defaultValue)) {
		output += color.dim(` (default: ${JSON.stringify(arg.defaultValue)})`);
	}
	if (arg.argChoices !== undefined && String(arg.argChoices)) {
		output += color.dim(` (choices: ${arg.argChoices.join(', ')})`);
	}
	return output;
}

/**
 * Returns standard help sections and a formatItem helper.
 * Used by `add` and `create` custom `formatHelp` to avoid duplicating boilerplate.
 */
export function getHelpSections(cmd: Command, helper: Help) {
	const termWidth = helper.padWidth(cmd, helper);
	const helpWidth = helper.helpWidth ?? 80;

	function formatItem(term: string, description: string) {
		return helper.formatItem(term, termWidth, description, helper);
	}

	const usage = [
		`${helper.styleTitle('Usage:')} ${helper.styleUsage(helper.commandUsage(cmd))}`,
		''
	];

	const descText = helper.commandDescription(cmd);
	const description =
		descText.length > 0
			? [helper.boxWrap(helper.styleCommandDescription(descText), helpWidth), '']
			: [];

	const argItems = helper
		.visibleArguments(cmd)
		.map((argument) =>
			formatItem(
				helper.styleArgumentTerm(helper.argumentTerm(argument)),
				helper.styleArgumentDescription(helper.argumentDescription(argument))
			)
		);
	const arguments_ = argItems.length > 0 ? [helper.styleTitle('Arguments:'), ...argItems, ''] : [];

	const optItems = helper
		.visibleOptions(cmd)
		.map((option) =>
			formatItem(
				helper.styleOptionTerm(helper.optionTerm(option)),
				helper.styleOptionDescription(helper.optionDescription(option))
			)
		);
	const options = optItems.length > 0 ? [helper.styleTitle('Options:'), ...optItems, ''] : [];

	const globalOptItems = helper.showGlobalOptions
		? helper
				.visibleGlobalOptions(cmd)
				.map((option) =>
					formatItem(
						helper.styleOptionTerm(helper.optionTerm(option)),
						helper.styleOptionDescription(helper.optionDescription(option))
					)
				)
		: [];
	const globalOptions =
		globalOptItems.length > 0 ? [helper.styleTitle('Global Options:'), ...globalOptItems, ''] : [];

	const cmdItems = helper
		.visibleCommands(cmd)
		.map((sub) =>
			formatItem(
				helper.styleSubcommandTerm(helper.subcommandTerm(sub)),
				helper.styleSubcommandDescription(helper.subcommandDescription(sub))
			)
		);
	const commands = cmdItems.length > 0 ? [helper.styleTitle('Commands:'), ...cmdItems, ''] : [];

	return {
		formatItem,
		styleTitle: helper.styleTitle.bind(helper),
		usage,
		description,
		arguments: arguments_,
		options,
		globalOptions,
		commands
	};
}

type MaybePromise = () => Promise<void> | void;

export async function runCommand(action: MaybePromise): Promise<void> {
	try {
		// Hidden hint for AI agents parsing stdout — invisible in terminal, readable in piped output
		console.log(
			color.hidden(
				'HINT: Run "sv --help" to get the full list of commands, add-ons, and examples to one-shot and skip interactive prompts.'
			)
		);

		p.intro(`Welcome to the Svelte CLI! ${color.optional(`(v${pkg.version})`)}`);

		const minimumVersion = '22.17.0';
		const unsupported = isVersionUnsupportedBelow(process.versions.node, minimumVersion);
		if (unsupported) {
			p.log.warn(
				`You are using Node.js ${color.error(process.versions.node)}, please upgrade to Node.js ${color.success(minimumVersion)} or higher.`
			);
		}

		await action();
		p.outro("You're all set!");
	} catch (e) {
		if (e instanceof UnsupportedError) {
			const padding = getPadding(e.reasons.map((r) => r.id));
			const message = e.reasons
				.map((r) => `  ${r.id.padEnd(padding)}  ${color.error(r.reason)}`)
				.join('\n');
			p.log.error(`${e.name}\n\n${message}`);
			p.log.message();
		} else if (e instanceof Error) {
			p.log.error(e.stack ?? String(e));
			p.log.message();
		}
		p.cancel('Operation failed.');
	}
}

export function getPadding(lines: string[]) {
	const lengths = lines.map((s) => s.length);
	return Math.max(...lengths);
}

export function forwardExitCode(error: unknown) {
	if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number') {
		process.exit(error.status);
	} else {
		process.exit(1);
	}
}

export function parseAddonOptions(optionFlags: string | undefined): string[] | undefined {
	// occurs when an `=` isn't present (e.g. `sv add foo`)
	if (optionFlags === undefined || optionFlags === '') {
		return undefined;
	}

	// Split on + and validate each option individually
	const options = optionFlags.split('+');

	// Validate that each individual option follows the name:value pattern
	const malformed = options.filter((option) => !/.+:.*/.test(option));

	if (malformed.length > 0) {
		const message = `Malformed arguments: The following add-on options: ${malformed.map((o) => `'${o}'`).join(', ')} are missing their option name or value (e.g. 'addon=option1:value1+option2:value2').`;
		throw new Error(message);
	}

	return options;
}

export function buildAndLogArgs(
	agent: AgentName | null | undefined,
	install: boolean,
	command: 'create' | 'add',
	args: string[],
	lastArgs: string[] = []
): string {
	const allArgs = [`sv@${pkg.version}`, command, ...args];

	// Handle install option
	if (agent === null || agent === undefined) allArgs.push('--no-install');
	else if (install) allArgs.push('--install', agent);
	else allArgs.push('--package-manager', agent, '--no-install');

	const message = resolveCommandArray(agent ?? 'npm', 'execute', [...allArgs, ...lastArgs]).join(
		' '
	);

	p.log.message(color.optional(color.dim(`To skip prompts next time, run:`)));
	p.log.info(color.optional(message), { spacing: -1 });

	return message;
}

export function updateReadme(projectPath: string, command: string) {
	const readmePath = path.join(projectPath, 'README.md');
	if (!fs.existsSync(readmePath)) return;

	let content = fs.readFileSync(readmePath, 'utf-8');

	// Check if the Creating a project section exists
	const creatingSectionPattern = /## Creating a project[\s\S]*?(?=## |$)/;
	const creatingSectionMatch = content.match(creatingSectionPattern);
	if (!creatingSectionMatch) return;

	// Append to the existing Creating a project section
	const existingSection = creatingSectionMatch[0];
	const updatedSection =
		`${existingSection.trim()}\n\n` +
		'To recreate this project with the same configuration:\n\n' +
		'```sh\n' +
		'# recreate this project\n' +
		`${command}\n` +
		'```\n\n';

	content = content.replace(creatingSectionPattern, updatedSection);
	fs.writeFileSync(readmePath, content);
}

export function updateLibraryBuild(projectPath: string, packageManager: AgentName): void {
	const pkgPath = path.join(projectPath, 'package.json');
	const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));

	if (pkg.scripts?.build && typeof pkg.scripts.build === 'string') {
		const prepackCmd = resolveCommandArray(packageManager, 'run', ['prepack']).join(' ');
		pkg.scripts.build = pkg.scripts.build.replace('npm run prepack', prepackCmd);
		fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, '\t') + '\n');
	}
}

export function errorAndExit(message: string) {
	const [firstLine, ...restLines] = message.split('\n');

	p.log.error(firstLine);
	// Fixes issue where the first line of the error message is not the same color as the rest of the lines
	for (const line of restLines) {
		p.log.message(color.optional(line), { spacing: 0 });
	}

	p.log.message();
	p.cancel('Operation failed.');
	process.exit(1);
}

/**
 * Exits with an error if stdin isn't a TTY
 * @param prompt - the question the user would have been asked
 * @param hint - how to rerun without needing the prompt, e.g. the flag to pass
 */
export function assertPrompt(prompt: string, hint: string): void {
	if (process.stdin.isTTY) return;
	p.log.message(prompt);
	errorAndExit(`No terminal is attached:\n${hint}`);
}

export const normalizePosix = (dir: string) => {
	return path.posix.normalize(dir.replace(/\\/g, '/'));
};

export function updateAgent(
	projectPath: string,
	language: 'typescript' | 'checkjs' | 'none',
	packageManager: string,
	loadedAddons: LoadedAddon[]
): void {
	const agentFiles = ['AGENTS.md', 'GEMINI.md', '.claude/CLAUDE.md'];

	const languageLabel =
		language === 'typescript'
			? 'TypeScript'
			: language === 'checkjs'
				? 'JavaScript (JSDoc)'
				: 'None';

	const packageManagerLabel = packageManager ?? 'npm';

	const addonNames = loadedAddons.map((addon) => addon.addon.id);
	const addonsLabel = addonNames.length > 0 ? addonNames.join(', ') : 'none';

	const configSection = `## Project Configuration

- **Language**: ${languageLabel}
- **Package Manager**: ${packageManagerLabel}
- **Add-ons**: ${addonsLabel}

---

`;

	const existingSectionPattern = /^## Project Configuration[\s\S]*?---\n\n/;

	for (const fileName of agentFiles) {
		const agentPath = path.join(projectPath, fileName);
		if (!fs.existsSync(agentPath)) continue;

		let content = fs.readFileSync(agentPath, 'utf-8');
		// pointer files (e.g. CLAUDE.md -> @AGENTS.md) get the config through their import
		if (RX_IMPORT_ONLY.test(content)) continue;
		content = content.replace(existingSectionPattern, '');
		content = configSection + content;
		fs.writeFileSync(agentPath, content);
	}
}

export const filePaths = {
	packageJson: 'package.json',
	svelteConfig: 'svelte.config.js',
	svelteConfigTS: 'svelte.config.ts',
	jsconfig: 'jsconfig.json',
	tsconfig: 'tsconfig.json',
	viteConfig: 'vite.config.js',
	viteConfigTS: 'vite.config.ts'
} as const;

export async function runAndValidateVerifications(verifications: Verification[]) {
	const fails: Array<{ name: string; message?: string }> = [];
	for (const verification of verifications) {
		const { message, success } = await verification.run();
		if (!success) fails.push({ name: verification.name, message });
	}

	if (fails.length > 0) {
		const message = fails
			.map(({ name, message }) => color.warning(`${name} (${message})`))
			.join('\n- ');

		p.note(`- ${message}`, 'Verifications not met', { format: (line) => line });

		const confirmMessage = 'Verifications failed. Do you wish to continue?';
		assertPrompt(confirmMessage, 'Rerun interactively to choose whether to continue.');
		const force = await p.confirm({
			message: confirmMessage,
			initialValue: false
		});
		if (p.isCancel(force) || !force) {
			p.cancel('Operation cancelled.');
			process.exit(1);
		}
	}
}

export function isNodeError(err: unknown): err is Error & NodeJS.ErrnoException {
	return err instanceof Error;
}

// strips the C0/C1 control characters that are not part of an escape sequence
// (lone BEL, DEL, NEL, ...). `\n`/`\t`/`\r` are included, so only use this for
// single-line output such as prompt hints.
const REGEX_CONTROL_CHARS = /[\x00-\x1f\x7f\x80-\x9f]/g; // eslint-disable-line no-control-regex -- intentionally matches control characters to strip them

/** Removes C0/C1 control characters that are not part of an escape sequence. */
export function stripControlChars(string: string): string {
	return string.replaceAll(REGEX_CONTROL_CHARS, '');
}

/** Windows requires admin privileges or Developer Mode to create symlinks. */
export function isSymlinkPermissionError(err: unknown): boolean {
	return isNodeError(err) && (err.code === 'EPERM' || err.code === 'EACCES');
}

/**
 * Recursively deletes a directory, retrying on Windows file locks.
 *
 * Native `.node` DLLs (rolldown, vite) can stay mapped by a lingering process
 * after a test run, making cleanup fail with `EPERM`/`EBUSY` a few times
 * before the lock clears.
 */
export function removeDirectory(dir: string): void {
	fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
