import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import * as p from '@clack/prompts';
import { color, loadPackageJson, resolveCommandArray } from '@sveltejs/sv-utils';
import { Command, Option } from 'commander';
import * as v from 'valibot';
import { getAddonDetails } from '../addons/index.ts';
import * as common from '../core/common.ts';
import {
	createLoadedAddon,
	type LoadedAddon,
	type OptionValues,
	type SetupResult
} from '../core/config.ts';
import { formatFiles } from '../core/formatFiles.ts';
import {
	AGENT_NAMES,
	addAllowBuilds,
	addDevEngines,
	addEngineStrict,
	detectPackageManager,
	exitOnInstallConflict,
	installDependencies,
	installOption,
	normalizeInstallFlags,
	packageManagerOption,
	packageManagerPrompt
} from '../core/package-manager.ts';
import { createWorkspace, type Workspace } from '../core/workspace.ts';
import {
	type LanguageType,
	type TemplateType,
	create as createKit,
	templates
} from '../create/index.ts';
import {
	detectPlaygroundDependencies,
	downloadPlaygroundData,
	parsePlaygroundUrl,
	setupPlaygroundProject,
	validatePlaygroundUrl
} from '../create/playground.ts';
import { dist_dir } from '../create/utils.ts';
import {
	addonArgsHandler,
	classifyAddons,
	formatAddonHelpSection,
	promptAddonQuestions,
	resolveAddons,
	runAddonsApply,
	getNextSteps
} from './add.ts';

const langs = ['ts', 'jsdoc'] as const;
const langMap: Record<string, LanguageType> = {
	ts: 'typescript',
	jsdoc: 'checkjs',
	false: 'none'
};
const templateChoices = templates.map((t) => t.name);
const langOption = new Option('--types <lang>', 'add type checking').choices(langs);
const templateOption = new Option('--template <type>', 'template to scaffold').choices(
	templateChoices
);
const noAddonsOption = new Option('--no-add-ons', 'do not prompt to add add-ons').conflicts('add');
const addOption = new Option(
	'--add <addon...>',
	'add-ons to include (see Add-Ons section below)'
).default([]);
const addonNameOption = new Option(
	'--addon-name <name>',
	'name for the addon package (e.g. @<org>/<pkg> or <pkg>)'
);

const ProjectPathSchema = v.optional(v.string());
const OptionsSchema = v.pipe(
	v.strictObject({
		types: v.pipe(
			v.optional(v.union([v.picklist(langs), v.boolean()])),
			v.transform((lang) => langMap[String(lang)])
		),
		addOns: v.boolean(),
		add: v.array(v.string()),
		install: v.optional(v.union([v.boolean(), v.picklist(AGENT_NAMES)]), true),
		packageManager: v.optional(v.picklist(AGENT_NAMES)),
		template: v.optional(v.picklist(templateChoices)),
		fromPlayground: v.optional(v.string()),
		dirCheck: v.boolean(),
		downloadCheck: v.boolean(),
		addonName: v.optional(v.string())
	}),
	v.transform(normalizeInstallFlags)
);
type Options = v.InferOutput<typeof OptionsSchema>;
type ProjectPath = v.InferOutput<typeof ProjectPathSchema>;

export const create = new Command('create')
	.description('Scaffold a new project (--add to include add-ons)')
	.argument('[path]', 'where the project will be created')
	.addOption(templateOption)
	.addOption(langOption)
	.option('--no-types')
	.addOption(noAddonsOption)
	.addOption(addOption)
	.addOption(addonNameOption)
	.addOption(common.cliOptions.noInstall)
	.option('--from-playground <url>', 'create a project from the svelte playground')
	.option('--no-dir-check', 'even if the folder is not empty, no prompt will be shown')
	.addOption(common.cliOptions.noDownloadCheck)
	.addOption(installOption)
	.addOption(packageManagerOption)
	.configureHelp({
		...common.helpConfig,
		formatHelp(cmd, helper) {
			const s = common.getHelpSections(cmd, helper);

			const addonSection = formatAddonHelpSection({
				styleTitle: s.styleTitle,
				formatItem: (term, desc) =>
					s.formatItem(helper.styleArgumentTerm(term), helper.styleArgumentDescription(desc))
			});

			return [
				...s.usage,
				...s.description,
				...s.arguments,
				...s.options,
				...addonSection,
				s.styleTitle('Non-interactive usage:'),
				'  Provide --template, --types, --add, and --install (or --no-install) to skip prompts entirely.',
				'  Note: --add and --no-add-ons cannot be used together.',
				'',
				s.styleTitle('Examples:'),
				'  sv create my-app --template minimal --types ts --add prettier eslint --install pnpm',
				'  sv create my-app --template minimal --types ts --add prettier vitest="usages:unit" tailwindcss="plugins:none" --install pnpm',
				'  sv create my-app --template minimal --types ts --add drizzle="database:postgresql+client:postgres.js" --no-install',
				''
			].join('\n');
		}
	})
	.action((projectPath, opts) => {
		exitOnInstallConflict(process.argv);
		const cwd = v.parse(ProjectPathSchema, projectPath);
		const options = v.parse(OptionsSchema, opts);

		if (options.fromPlayground && !validatePlaygroundUrl(options.fromPlayground)) {
			console.error(color.error(`Error: Invalid playground URL: ${options.fromPlayground}`));
			process.exit(1);
		}

		common.runCommand(async () => {
			const { directory, addOnNextSteps, packageManager, depsInstalled } = await createProject(
				cwd,
				options
			);

			let i = 1;
			const steps: string[] = ['📁 Project steps', ''];
			const relative = path.relative(process.cwd(), directory);
			const pm = packageManager ?? (await detectPackageManager(directory));
			if (relative !== '') {
				const pathHasSpaces = relative.includes(' ');
				steps.push(
					`  ${i++}: ${color.command(`cd ${pathHasSpaces ? `"${relative}"` : relative}`)}`
				);
			}
			if (packageManager && options.install && !depsInstalled) {
				steps.push(`  ${i++}: Install ${color.command(pm)}`);
			}
			if (!packageManager || !depsInstalled) {
				steps.push(`  ${i++}: ${color.command(resolveCommandArray(pm, 'install', []))}`);
			}
			steps.push(`  ${i++}: ${color.command(resolveCommandArray(pm, 'run', ['dev', '--open']))}\n`);
			steps.push(`To close the dev server, hit ${color.command('Ctrl-C')}`);

			if (addOnNextSteps.length > 0) {
				steps.push('', '🧩 Add-on steps', '');
				for (const step of addOnNextSteps) {
					const indented = step.replaceAll('  -', '    -');
					steps.push(`  ${indented}`);
				}
			}

			steps.push('', `Stuck? Visit us at ${color.website('https://svelte.dev/chat')}`);

			p.note(steps.join('\n'), "What's next?", { format: (line) => line });
		});
	})
	.showHelpAfterError(true);

export async function createProject(cwd: ProjectPath, options: Options) {
	if (options.fromPlayground) {
		p.log.warn(
			'Svelte maintainers have not reviewed playgrounds for malicious code! Use at your discretion.'
		);
	}

	if (options.template === 'addon' && options.types === 'typescript') {
		p.log.warn(
			`The addon template does not support TypeScript. The ${color.command('--types')} flag will be ignored.`
		);
	}

	const promptGroupResult = await p.group(
		{
			directory: () => {
				const defaultPath = './';
				if (cwd) {
					return Promise.resolve(common.normalizePosix(cwd));
				}
				const message = 'Where would you like your project to be created?';
				common.assertPrompt(
					message,
					'Pass the project path as an argument, e.g. "sv create ./my-app".'
				);
				return p.text({
					message,
					placeholder: `  (hit Enter to use '${defaultPath}')`,
					defaultValue: defaultPath
				});
			},
			force: async ({ results: { directory } }) => {
				if (!options.dirCheck) return;
				if (!directory) return;
				if (!fs.existsSync(directory)) return;

				const onlyGitFiles = fs.readdirSync(directory).every((entry) => entry === '.git');
				if (onlyGitFiles) return;

				const message = `Directory not empty:\n${color.path(path.resolve(directory))}\n\nContinue?`;
				common.assertPrompt(message, 'Rerun with --no-dir-check to skip the directory check.');
				const force = await p.confirm({
					message,
					initialValue: false
				});
				if (p.isCancel(force) || !force) {
					p.cancel('Exiting.');
					process.exit(0);
				}
			},
			template: () => {
				if (options.template) return Promise.resolve(options.template);
				// always use the minimal template for playground projects
				if (options.fromPlayground) return Promise.resolve<TemplateType>('minimal');

				// the addon template is incompatible with "--add"
				const availableTemplates =
					options.add.length > 0 ? templates.filter((t) => t.name !== 'addon') : templates;

				const message = 'Which template would you like?';
				common.assertPrompt(message, `Pass --template <${templateChoices.join('|')}>.`);
				return p.select<TemplateType>({
					message,
					initialValue: 'minimal',
					options: availableTemplates.map((t) => ({
						label: t.title,
						value: t.name,
						hint: t.description
					}))
				});
			},
			language: (o) => {
				if (o.results.template === 'addon') return Promise.resolve<LanguageType>('none');
				if (options.types) return Promise.resolve(options.types);
				const message = 'Add type checking with TypeScript?';
				common.assertPrompt(message, 'Pass --types ts, --types jsdoc, or --no-types.');
				return p.select<LanguageType>({
					message,
					initialValue: 'typescript',
					options: [
						{ label: 'Yes, using TypeScript syntax', value: 'typescript' },
						{ label: 'Yes, using JavaScript with JSDoc comments', value: 'checkjs' },
						{ label: 'No', value: 'none' }
					]
				});
			}
		},
		{
			onCancel: () => {
				p.cancel('Operation cancelled.');
				process.exit(0);
			}
		}
	);
	const { directory, template } = promptGroupResult;
	// this is needed, otherwise, language is unknown
	const language = promptGroupResult.language as LanguageType;

	const projectPath = path.resolve(directory);
	const basename = path.basename(projectPath);
	const parentDirName = path.basename(path.dirname(projectPath));
	let projectName = parentDirName.startsWith('@') ? `${parentDirName}/${basename}` : basename;

	if (template === 'addon') {
		if (options.add.length > 0) {
			common.errorAndExit(
				`The ${color.command('--add')} flag cannot be used with the ${color.command('addon')} template.`
			);
		}

		const addonNameMessage = `Enter the package name for your add-on: (e.g. ${color.path('@<org>/<pkg>')} or ${color.path('<pkg>')})`;
		if (!options.addonName) {
			common.assertPrompt(addonNameMessage, 'Pass --addon-name <name>.');
		}
		const namePrompt =
			options.addonName ??
			(await p.text({
				message: addonNameMessage,
				initialValue: projectName,
				validate: v.pipe(v.string(), v.nonEmpty())
			}));
		if (p.isCancel(namePrompt)) {
			p.cancel('Operation cancelled.');
			process.exit(0);
		}

		projectName = namePrompt;
	}

	let loadedAddons: LoadedAddon[] = [];
	let answers: Record<string, OptionValues<any>> = {};
	let addonsOptionsMap: Record<string, string[] | undefined> = {};
	let promptSetupResults: Record<string, SetupResult> | undefined;

	const workspace = await createVirtualWorkspace({
		cwd: projectPath,
		template,
		type: language
	});

	if (template !== 'addon' && (options.addOns || options.add.length > 0)) {
		const addonInputs = options.add.reduce(addonArgsHandler, []);
		const addonRefs = classifyAddons(addonInputs, projectPath);

		// Resolve all addons (official and community) - returns LoadedAddon[]
		loadedAddons = await resolveAddons(addonRefs, options.downloadCheck);

		// Map options from loaded addons to resolved IDs
		addonsOptionsMap = {};
		for (const loaded of loadedAddons) {
			addonsOptionsMap[loaded.addon.id] = loaded.reference.options;
		}

		const result = await promptAddonQuestions({
			options: {
				cwd: projectPath,
				install: false,
				gitCheck: false,
				downloadCheck: options.downloadCheck,
				addons: addonsOptionsMap
			},
			loadedAddons,
			workspace,
			command: 'create'
		});

		loadedAddons = result.loadedAddons;
		answers = result.answers;
		promptSetupResults = result.setupResults;
	}

	if (template === 'demo' && !loadedAddons.some((a) => a.addon.id === 'enhanced-img')) {
		const addon = getAddonDetails('enhanced-img');
		loadedAddons.push(createLoadedAddon(addon));
		answers['enhanced-img'] = {};
	}

	createKit({
		cwd: projectPath,
		name: projectName,
		template,
		types: language
	});

	// Until typescript-eslint supports TS 7, give it the TS 6 API while keeping
	// `tsc` and `svelte-check` on the native compiler (typescript-eslint#10940).
	if (language === 'typescript' && loadedAddons.some((a) => a.addon.id === 'eslint')) {
		const { data: pkg } = loadPackageJson(projectPath);
		const deps = pkg.devDependencies!;
		deps['@typescript/native'] = `npm:typescript@${deps.typescript}`;
		deps.typescript = 'npm:@typescript/typescript6@^6.0.2';
		for (const key of ['check', 'check:watch']) {
			pkg.scripts![key] = pkg.scripts![key].replace('svelte-check', 'svelte-check --tsgo');
		}
		fs.writeFileSync(
			path.join(projectPath, 'package.json'),
			JSON.stringify(pkg, null, '\t') + '\n'
		);
	}

	if (options.fromPlayground) {
		await createProjectFromPlayground(options.fromPlayground, projectPath);
	}

	p.log.success('Project created');

	// Resolve the package manager early in case it's used in an add-on.
	const packageManager =
		options.packageManager ??
		(options.install ? await packageManagerPrompt(projectPath) : undefined);

	if (packageManager) {
		workspace.packageManager = packageManager;

		if (template === 'library') {
			common.updateLibraryBuild(projectPath, packageManager);
		}
	}

	let argsFormattedAddons: string[] = [];
	let addOnSuccessfulAddons: LoadedAddon[] = [];
	let addonSetupResults: Record<string, SetupResult> = {};
	let finalWorkspace: Workspace | undefined;
	if (loadedAddons.length > 0) {
		const {
			argsFormattedAddons: argsFormatted,
			successfulAddons,
			setupResults,
			finalWorkspace: addonFinalWorkspace
		} = await runAddonsApply({
			answers,
			options: {
				cwd: projectPath,
				// in the create command, we don't want to install dependencies, we want to do it after the project is created
				install: false,
				gitCheck: false,
				downloadCheck: options.downloadCheck,
				addons: addonsOptionsMap
			},
			loadedAddons,
			setupResults: promptSetupResults,
			workspace,
			command: 'create'
		});
		argsFormattedAddons = argsFormatted;
		addOnSuccessfulAddons = successfulAddons;
		addonSetupResults = setupResults;
		finalWorkspace = addonFinalWorkspace;
	}

	// Build args for next time based on non-default options
	const argsFormatted: string[] = [];

	argsFormatted.push('--template', template);

	if (language === 'typescript') argsFormatted.push('--types', 'ts');
	else if (language === 'checkjs') argsFormatted.push('--types', 'jsdoc');
	else if (language === 'none') argsFormatted.push('--no-types');

	if (argsFormattedAddons.length > 0) argsFormatted.push('--add', ...argsFormattedAddons);
	else if (loadedAddons.length === 0) argsFormatted.push('--no-add-ons');

	const prompt = common.buildAndLogArgs(packageManager, options.install, 'create', argsFormatted, [
		directory
	]);
	common.updateReadme(directory, prompt);

	common.updateAgent(directory, language, packageManager ?? 'npm', loadedAddons);

	const addOnNextSteps = getNextSteps(
		addOnSuccessfulAddons,
		finalWorkspace ?? workspace,
		answers,
		addonSetupResults
	);

	addEngineStrict({ cwd: projectPath, packageManager });
	addDevEngines({ cwd: projectPath, packageManager });
	addAllowBuilds({ cwd: projectPath, packageManager, packages: ['esbuild'] });

	let depsInstalled = false;
	if (packageManager && options.install) {
		depsInstalled = await installDependencies(packageManager, projectPath);
		if (depsInstalled) await formatFiles({ cwd: projectPath });
	}

	return { directory: projectPath, addOnNextSteps, packageManager, depsInstalled };
}

async function createProjectFromPlayground(url: string, cwd: string): Promise<void> {
	const urlData = parsePlaygroundUrl(url);
	const playground = await downloadPlaygroundData(urlData);

	// Detect external dependencies and ask for confirmation
	const dependencies = detectPlaygroundDependencies(playground.files);
	const installDependencies = await confirmExternalDependencies(Array.from(dependencies.keys()));

	setupPlaygroundProject(url, playground, cwd, installDependencies);
}

async function confirmExternalDependencies(dependencies: string[]): Promise<boolean> {
	if (dependencies.length === 0) return false;

	const dependencyList = dependencies.map(color.warning).join(', ');
	p.log.warn(
		`The following external dependencies were found in the playground:\n\n${dependencyList}`
	);

	const message = 'Do you want to install these external dependencies?';
	common.assertPrompt(message, 'Rerun interactively to choose whether to install them.');
	const installDeps = await p.confirm({
		message,
		initialValue: false
	});
	if (p.isCancel(installDeps)) {
		p.cancel('Operation cancelled.');
		process.exit(0);
	}

	return installDeps;
}

interface CreateVirtualWorkspaceOptions {
	cwd: string;
	template: TemplateType;
	type: LanguageType;
}

export async function createVirtualWorkspace({
	cwd,
	template,
	type
}: CreateVirtualWorkspaceOptions): Promise<Workspace> {
	const override: {
		isKit?: boolean;
		directory?: Workspace['directory'];
		dependencies: Record<string, string>;
	} = { dependencies: {} };

	// These are our default project structure so we know that it's a kit project
	if (template === 'minimal' || template === 'demo' || template === 'library') {
		override.isKit = true;
		override.directory = {
			src: 'src',
			lib: 'src/lib',
			kitRoutes: 'src/routes'
		};
	}

	// Let's read the package.json of the template we will use and add the dependencies to the override
	const templatePackageJsonPath = path.join(dist_dir, 'templates', template);
	const { data: packageJson } = loadPackageJson(templatePackageJsonPath);
	override.dependencies = {
		...packageJson.devDependencies,
		...packageJson.dependencies,
		...override.dependencies
	};

	const tentativeWorkspace = await createWorkspace({ cwd, override });

	const virtualWorkspace: Workspace = {
		...tentativeWorkspace,
		language: type === 'typescript' ? 'ts' : 'js',
		file: {
			...tentativeWorkspace.file,
			viteConfig:
				type === 'typescript' ? common.filePaths.viteConfigTS : common.filePaths.viteConfig
		}
	};

	return virtualWorkspace;
}
