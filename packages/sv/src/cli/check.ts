import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { color, resolveCommand, resolveCommandArray } from '@sveltejs/sv-utils';
import { Command } from 'commander';
import * as find from 'empathic/find';
import { execSync } from 'tinyexec';
import { cliOptions, forwardExitCode } from '../core/common.ts';
import { detectPackageManager } from '../core/package-manager.ts';
import { findWorkspaceRoot, readWorkspaceDependencies } from '../core/workspace.ts';

export const check = new Command('check')
	.description('a CLI for checking your Svelte code')
	// flags that we'll want to pass to `svelte-check`
	.allowUnknownOption(true)
	.allowExcessArguments(true)
	.addOption(cliOptions.cwd)
	.helpOption(false) // we'll pass the responsibility of presenting the help menu over to `svelte-check`
	.action(async (options, check: Command) => {
		const cwd: string = options.cwd ?? process.cwd();
		const args: string[] = check.args;

		await runCheck(cwd, args);
	});

async function runCheck(cwd: string, args: string[]) {
	const pm = await detectPackageManager(cwd);

	// validates that `svelte-check` is locally installed in the project
	const resolvedCwd = path.resolve(cwd);
	const installed = find.up(path.join('node_modules', '.bin', 'svelte-check'), {
		cwd: resolvedCwd,
		last: findWorkspaceRoot(resolvedCwd)
	});

	if (!installed) {
		console.error(
			`'svelte-check' is not installed in your project. Install it with: ${color.command(resolveCommandArray(pm, 'add', ['-D', 'svelte-check']))}`
		);
		process.exit(1);
	}

	if (args.includes('--help')) {
		console.log(`All svelte-check [options] are available in sv check [options]`);
		console.log('Find here all options for both tools');
	}

	if (shouldUseTsgo(resolvedCwd, args)) args = ['--tsgo', ...args];

	// avoids printing the stack trace for `sv` when `svelte-check` exits with an error code
	try {
		const cmd = resolveCommand(pm, 'execute-local', ['svelte-check', ...args])!;
		execSync(cmd.command, cmd.args, { nodeOptions: { cwd, stdio: 'inherit' }, throwOnError: true });
	} catch (error) {
		forwardExitCode(error);
	} finally {
		if (args.includes('--help')) {
			check.help();
		}
	}
}

// The ESLint add-on aliases TS 7 so typescript-eslint can use the TS 6 API.
export function shouldUseTsgo(cwd: string, args: string[]): boolean {
	if (args.includes('--no-tsconfig') || args.some((arg) => arg.startsWith('--tsgo'))) return false;

	// svelte-check resolves the config relative to --workspace and TypeScript from the config.
	const { values } = parseArgs({
		args,
		strict: false,
		options: { workspace: { type: 'string' }, tsconfig: { type: 'string' } }
	});
	const workspace =
		typeof values.workspace === 'string' ? path.resolve(cwd, values.workspace) : cwd;
	const config =
		typeof values.tsconfig === 'string'
			? path.resolve(workspace, values.tsconfig)
			: find.any(['tsconfig.json', 'jsconfig.json'], { cwd: workspace });
	const manifest = find.up('package.json', { cwd: config ? path.dirname(config) : workspace });
	if (!manifest) return false;

	const deps = readWorkspaceDependencies(path.dirname(manifest));
	return !!(
		deps.typescript?.startsWith('npm:@typescript/typescript6@') &&
		deps['@typescript/native']?.startsWith('npm:typescript@')
	);
}
