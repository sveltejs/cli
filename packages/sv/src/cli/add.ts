import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import * as p from '@clack/prompts';
import { coerceVersion, color, resolveCommandArray } from '@sveltejs/sv-utils';
import { Command } from 'commander';
import * as pkg from 'empathic/package';
import * as v from 'valibot';
import { officialAddons as _officialAddons, getAddonDetails } from '../addons/index.ts';
import * as common from '../core/common.ts';
import {
	fetchCommunityAddons,
	promptCommunityAddons,
	type CommunityAddon
} from '../core/community-addons.ts';
import {
	type AddonAnswers,
	type AddonDefinition,
	type AddonInput,
	type AddonReference,
	type AddonSource,
	type LoadedAddon,
	type OptionValues,
	type SetupResult,
	createLoadedAddon,
	getErrorHint
} from '../core/config.ts';
import { applyAddons, orderAddons, setupAddons, withOptionDefaults } from '../core/engine.ts';
import { downloadPackage, getPackageJSON } from '../core/fetch-packages.ts';
import { formatFiles } from '../core/formatFiles.ts';
import { npmPackageUrl, parseNpmSpecifier, registryPackageUrl } from '../core/npm-registry.ts';
import type { Question } from '../core/options.ts';
import {
	AGENT_NAMES,
	addAllowBuilds,
	exitOnInstallConflict,
	installDependencies,
	installOption,
	normalizeInstallFlags,
	packageManagerOption,
	packageManagerPrompt
} from '../core/package-manager.ts';
import { verifyCleanWorkingDirectory, verifyUnsupportedAddons } from '../core/verifiers.ts';
import { createWorkspace, type Workspace } from '../core/workspace.ts';
import { catalogConfirmation, updateCatalogsOption } from './catalogs.ts';

const officialAddons = Object.values(_officialAddons);
// picker value that opens the community add-ons prompt
const COMMUNITY = 'community';
const addonOptions = getAddonOptionFlags();

const OptionsSchema = v.pipe(
	v.strictObject({
		cwd: v.string(),
		install: v.optional(v.union([v.boolean(), v.picklist(AGENT_NAMES)]), true),
		packageManager: v.optional(v.picklist(AGENT_NAMES)),
		gitCheck: v.boolean(),
		downloadCheck: v.boolean(),
		updateCatalogs: v.optional(v.boolean()),
		addons: v.record(v.string(), v.optional(v.array(v.string())))
	}),
	v.transform(normalizeInstallFlags)
);
type Options = v.InferOutput<typeof OptionsSchema>;

// infers the workspace cwd if a `package.json` resides in a parent directory
const defaultPkgPath = pkg.up();
const defaultCwd = defaultPkgPath ? path.dirname(defaultPkgPath) : undefined;
export const add = new Command('add')
	.description('applies specified add-ons into a project')
	.argument('[add-on...]', `add-ons to install`, (value: string, previous: AddonInput[] = []) =>
		addonArgsHandler(previous, value)
	)
	.addOption(common.cliOptions.cwd)
	.addOption(common.cliOptions.noGitCheck)
	.addOption(common.cliOptions.noDownloadCheck)
	.addOption(updateCatalogsOption)
	.addOption(common.cliOptions.noInstall)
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
				...addonSection,
				...s.options,
				...s.globalOptions,
				...s.commands,
				s.styleTitle('Examples:'),
				'  sv add prettier eslint',
				'  sv add vitest="usages:unit" tailwindcss="plugins:none"',
				'  sv add drizzle="database:postgresql+client:postgres.js+docker:yes"',
				'  sv add prettier @supacool',
				'  sv add @supacool/sv@0.1.2',
				''
			].join('\n');
		}
	})
	.action(async (addonInputs: AddonInput[], opts) => {
		opts.cwd ??= defaultCwd;

		// validate workspace
		if (opts.cwd === undefined) {
			common.errorAndExit(
				'Invalid workspace: Please verify that you are inside of a Svelte project. You can also specify the working directory with `--cwd <path>`'
			);
		} else if (!fs.existsSync(path.resolve(opts.cwd, 'package.json'))) {
			// when `--cwd` is specified, we'll validate that it's a valid workspace
			common.errorAndExit(
				`Invalid workspace: Path '${path.resolve(opts.cwd)}' is not a valid workspace.`
			);
		}

		exitOnInstallConflict(process.argv);
		const options = v.parse(OptionsSchema, { ...opts, addons: {} });
		const addonRefs = classifyAddons(addonInputs, options.cwd);

		// an explicit package manager wins over detection, add-ons read it while running
		const workspace = await createWorkspace({
			cwd: options.cwd,
			packageManager: options.packageManager
		});

		common.runCommand(async () => {
			// Resolve all addons (official and community) - returns LoadedAddon[]
			const loadedAddons = await resolveAddons(addonRefs, options.downloadCheck);

			// Map options from refs to resolved IDs
			for (const loaded of loadedAddons) {
				const id = loaded.addon.id;
				options.addons[id] = loaded.reference.options;
			}

			const {
				answers,
				loadedAddons: finalAddons,
				setupResults
			} = await promptAddonQuestions({
				options,
				loadedAddons,
				workspace,
				command: 'add'
			});

			const { nextSteps } = await runAddonsApply({
				answers,
				options,
				loadedAddons: finalAddons,
				setupResults,
				workspace,
				command: 'add'
			});

			if (nextSteps.length > 0) {
				p.note(nextSteps.join('\n'), 'Next steps', { format: (line) => line });
			}
		});
	});

/**
 * Classifies addon inputs into AddonReferences with source information.
 */
export function classifyAddons(inputs: AddonInput[], cwd: string): AddonReference[] {
	const seen = new Map<string, AddonReference>();
	const invalidAddons: string[] = [];

	for (const input of inputs) {
		const official = officialAddons.find(
			(a) => a.id === input.specifier || a.alias === input.specifier
		);

		if (official) {
			const source: AddonSource = { kind: 'official', id: official.id };
			seen.set(official.id, {
				specifier: input.specifier,
				options: input.options,
				source
			});
		} else if (input.specifier.startsWith('file:')) {
			const relativePath = input.specifier.slice(5).trim();
			if (!relativePath) {
				invalidAddons.push('file:');
				continue;
			}
			const filePath = path.resolve(cwd, relativePath);
			const source: AddonSource = { kind: 'file', path: filePath };
			seen.set(input.specifier, {
				specifier: input.specifier,
				options: input.options,
				source
			});
		} else {
			// npm package
			const { packageName, tag } = parseNpmSpecifier(input.specifier);
			const source: AddonSource = {
				kind: 'npm',
				packageName,
				tag,
				npmUrl: npmPackageUrl(packageName),
				registryUrl: registryPackageUrl(packageName, tag)
			};
			seen.set(input.specifier, {
				specifier: input.specifier,
				options: input.options,
				source
			});
		}
	}

	if (invalidAddons.length > 0) {
		common.errorAndExit(
			`Invalid add-ons specified: ${invalidAddons.map((id) => color.command(id)).join(', ')}\n` +
				`${color.optional('Check the documentation for valid add-on specifiers:')} ${color.website('https://svelte.dev/docs/cli/sv-add')}`
		);
	}

	return Array.from(seen.values());
}

/**
 * Resolves all addons (official and community).
 * Returns LoadedAddon[] with addon code loaded.
 */
export async function resolveAddons(
	refs: AddonReference[],
	downloadCheck: boolean
): Promise<LoadedAddon[]> {
	const loaded: LoadedAddon[] = [];

	// Separate official and community addons for resolution
	const officialRefs = refs.filter((ref) => ref.source.kind === 'official');
	const communityRefs = refs.filter((ref) => ref.source.kind !== 'official');

	// Resolve official addons
	for (const ref of officialRefs) {
		if (ref.source.kind !== 'official') continue;
		const addon = getAddonDetails(ref.source.id);
		loaded.push({
			reference: ref,
			addon
		});
	}

	// Resolve community addons (file: and npm packages)
	if (communityRefs.length > 0) {
		const communityAddons = await resolveNonOfficialAddons(communityRefs, downloadCheck);

		// Create LoadedAddon for each resolved community addon
		communityRefs.forEach((ref, index) => {
			const resolvedAddon = communityAddons[index];
			if (resolvedAddon) {
				loaded.push({
					reference: ref,
					addon: resolvedAddon
				});
			}
		});
	}

	return loaded;
}

export async function resolveNonOfficialAddons(
	refs: AddonReference[],
	downloadCheck: boolean
): Promise<AddonDefinition[]> {
	const selectedAddons: AddonDefinition[] = [];
	const { start, stop } = p.spinner();

	try {
		start(`Resolving ${refs.map((r) => color.addon(r.specifier)).join(', ')} packages`);

		const pkgs = await Promise.all(
			refs.map(async (ref) => {
				if (ref.source.kind === 'official') {
					throw new Error(`Unexpected official addon in non-official resolver: ${ref.specifier}`);
				}
				return await getPackageJSON(ref);
			})
		);
		stop('Resolved community add-on packages');

		// Display version compatibility warnings
		for (const { warning } of pkgs) {
			if (warning) {
				p.log.warn(warning);
			}
		}

		p.log.warn(
			'Svelte maintainers have not reviewed community add-ons for malicious code! Use at your discretion.'
		);

		const paddingName = common.getPadding(pkgs.map(({ pkg }) => pkg.name));
		const paddingVersion = common.getPadding(pkgs.map(({ pkg }) => `(v${pkg.version})`));

		const packageInfos = pkgs.map(({ pkg, repo: _repo }) => {
			const name = color.warning(pkg.name.padEnd(paddingName));
			const version = color.dim(`(v${pkg.version})`.padEnd(paddingVersion));
			const repo = color.dim(`(${_repo})`);
			return `${name} ${version} ${repo}`;
		});
		p.log.message(packageInfos.join('\n'));

		if (downloadCheck) {
			const message = 'Would you like to continue?';
			common.assertPrompt(
				message,
				'Rerun with --no-download-check to skip the community add-on check.'
			);
			const confirm = await p.confirm({ message });
			if (confirm !== true) {
				p.cancel('Operation cancelled.');
				process.exit(1);
			}
		}

		start('Downloading community add-on packages');
		const downloadResults = await Promise.allSettled(
			pkgs.map(async (opts) => downloadPackage(opts))
		);

		// Separate successes and failures
		const failures: Array<{ ref: AddonReference; error: string }> = [];
		for (let i = 0; i < downloadResults.length; i++) {
			const result = downloadResults[i];
			if (result.status === 'fulfilled') {
				selectedAddons.push(result.value);
			} else {
				failures.push({
					ref: refs[i],
					error: result.reason instanceof Error ? result.reason.message : 'Unknown error'
				});
			}
		}

		if (failures.length > 0) {
			const failedList = failures.map((f) => color.addon(f.ref.specifier)).join(', ');
			const hints = failures
				.map((f) => `${f.ref.specifier}: ${getErrorHint(f.ref.source)}`)
				.join('\n');
			const errorMsg = `Failed to resolve ${failedList}\n${color.optional(failures.map((f) => f.error).join('\n'))}\n\n${hints}`;
			throw new Error(errorMsg);
		}
		stop('Downloaded community add-on packages');
	} catch (err) {
		stop('Failed to download community add-on packages');
		const msg = err instanceof Error ? err.message : 'Unknown error';
		common.errorAndExit(msg);
	}
	return selectedAddons;
}

/**
 * Fetches the community add-on list for the picker. A failure (e.g. being offline)
 * only skips the picker, since add-ons can still be installed by name.
 */
async function fetchCommunityList(): Promise<CommunityAddon[]> {
	const { start, stop } = p.spinner();
	start('Fetching community add-ons');
	try {
		const list = await fetchCommunityAddons();
		stop('Fetched community add-ons');
		return list;
	} catch (err) {
		stop('Failed to fetch community add-ons');
		p.log.info(
			`Community add-ons could not be listed: ${err instanceof Error ? err.message : 'Unknown error'}\n` +
				`They can still be installed by name, e.g. ${color.command('sv add <add-on>')}.`
		);
		return [];
	}
}

/** Merges the parents' `dependsOn` preferred options; values they disagree on are left for the user. */
export function resolvePreferredOptions(
	dependency: AddonDefinition,
	parents: Array<{ id: string; setupResult: SetupResult }>
): OptionValues<any> {
	const preferred: OptionValues<any> = {};
	const conflicts = new Set<string>();
	for (const { id, setupResult } of parents) {
		const parentPreferred = setupResult.preferredOptions[dependency.id];
		if (!parentPreferred) continue;
		validatePreferredOptions(id, dependency, parentPreferred);

		for (const [key, value] of Object.entries(parentPreferred)) {
			if (conflicts.has(key)) continue;
			if (key in preferred && !isDeepStrictEqual(preferred[key], value)) {
				conflicts.add(key);
				delete preferred[key];
			} else {
				preferred[key] = value;
			}
		}
	}
	return preferred;
}

function validatePreferredOptions(
	parentId: string,
	dependency: AddonDefinition,
	preferredOptions: OptionValues<any>
) {
	for (const [key, value] of Object.entries(preferredOptions)) {
		const question = dependency.options[key];
		const allowed = question ? isAllowedValue(question, value) : false;
		if (!allowed) {
			throw new Error(
				`Invalid '${dependency.id}' preferred option from '${parentId}': '${key}: ${JSON.stringify(value)}'`
			);
		}
	}
	// partial preferred options are fine, so judge conditions as setup would see them
	assertCompatibleOptions(dependency, withOptionDefaults(dependency, preferredOptions));
}

function isAllowedValue(question: Question, value: unknown): boolean {
	switch (question.type) {
		case 'boolean':
			return typeof value === 'boolean';
		case 'number':
			return typeof value === 'number';
		case 'string':
			return typeof value === 'string';
		case 'select':
			return question.options.some((opt) => opt.value === value);
		case 'multiselect':
			return (
				Array.isArray(value) && value.every((v) => question.options.some((opt) => opt.value === v))
			);
	}
}

function assertCompatibleOptions(addon: AddonDefinition, values: OptionValues<any>) {
	for (const [id, question] of Object.entries(addon.options)) {
		if (question.condition?.(values) === false && values[id] !== undefined) {
			throw new Error(`Incompatible '${addon.id}' option specified: '${values[id]}'`);
		}
	}
}

/**
 * Walks the `dependsOn` graph and returns the first cycle found as a path
 * (e.g. `['a', 'b', 'a']`), or `undefined` when the graph is acyclic.
 */
export function findDependencyCycle(
	addonIds: string[],
	setupResults: Record<string, SetupResult>
): string[] | undefined {
	const known = new Set(addonIds);
	const settled = new Set<string>();
	const path: string[] = [];

	const visit = (id: string): string[] | undefined => {
		if (settled.has(id)) return;
		const cycleStart = path.indexOf(id);
		if (cycleStart !== -1) return [...path.slice(cycleStart), id];

		path.push(id);
		for (const depId of setupResults[id]?.dependsOn ?? []) {
			// deps outside the selection are reported separately as missing
			if (!known.has(depId)) continue;
			const cycle = visit(depId);
			if (cycle) return cycle;
		}
		path.pop();
		settled.add(id);
	};

	for (const id of addonIds) {
		const cycle = visit(id);
		if (cycle) return cycle;
	}
}

/** Splits `name:value` on the first `:`, so values like `https://...` keep their own. */
function splitOption(option: string): [string, string] {
	const index = option.indexOf(':');
	return [option.slice(0, index), option.slice(index + 1)];
}

async function promptQuestionsForAddons(
	addons: LoadedAddon[],
	answers: AddonAnswers,
	withPrefix = addons.length > 1
) {
	for (const loaded of addons) {
		const addon = loaded.addon;
		const addonId = addon.id;
		const questionPrefix = withPrefix ? `${addon.name ?? addonId}: ` : '';

		answers[addonId] ??= {};
		const values = answers[addonId];

		for (const [questionId, question] of Object.entries(addon.options)) {
			if (question.condition?.(values) === false) {
				// a preferred option can outlive the answer it was paired with
				delete values[questionId];
				continue;
			}
			if (values[questionId] !== undefined) continue;

			let answer;
			const message = questionPrefix + question.question;
			common.assertPrompt(
				message,
				`Pass the option in --add, e.g. --add ${loaded.reference.specifier}="${questionId}:<value>".`
			);
			if (question.type === 'boolean') {
				answer = await p.confirm({ message, initialValue: question.default });
			}
			if (question.type === 'select') {
				const prompt = question.searchable ? p.autocomplete : p.select;
				answer = await prompt({
					message,
					initialValue: question.default,
					options: question.options
				});
			}
			if (question.type === 'multiselect') {
				const prompt = question.searchable ? p.autocompleteMultiselect : p.multiselect;
				answer = await prompt({
					message,
					initialValues: question.default,
					required: question.required,
					options: question.options
				});
			}
			if (question.type === 'string' || question.type === 'number') {
				answer = await p.text({
					message,
					initialValue: question.default?.toString() ?? (question.type === 'number' ? '0' : ''),
					placeholder: question.placeholder,
					validate: question.validate
				});
				if (question.type === 'number') {
					answer = Number(answer);
				}
			}
			if (p.isCancel(answer)) {
				p.cancel('Operation cancelled.');
				process.exit(1);
			}

			values[questionId] = answer;
		}
	}
}

export async function promptAddonQuestions({
	options,
	loadedAddons,
	workspace,
	command
}: {
	options: Options;
	loadedAddons: LoadedAddon[];
	workspace: Workspace;
	command: 'create' | 'add';
}) {
	// Work with a mutable copy of loaded addons
	const addons = [...loadedAddons];

	const emptyAnswersReducer = (acc: Record<string, OptionValues<any>>, id: string) => {
		acc[id] = {};
		return acc;
	};

	const answers: Record<string, OptionValues<any>> = addons
		.map((a) => a.addon.id)
		.reduce(emptyAnswersReducer, {});

	// apply specified options from CLI, inquire about the rest
	for (const addonId of Object.keys(options.addons)) {
		const specifiedOptions = options.addons[addonId];
		if (!specifiedOptions) continue;

		// Get addon details from loaded addon
		const loaded = addons.find((a) => a.addon.id === addonId);
		const details = loaded?.addon;

		if (!details) continue;

		answers[addonId] ??= {};

		const optionEntries = Object.entries(details.options);
		const specifiedOptionsObject = Object.fromEntries(specifiedOptions.map(splitOption));
		// Only process CLI options if any were actually specified
		if (specifiedOptions.length > 0) {
			for (const option of specifiedOptions) {
				const [optionId, optionValue] = splitOption(option);

				// validates that the option exists
				const optionEntry = optionEntries.find(([id, question]) => {
					// simple ID match
					if (id === optionId) return true;

					// group match - need to check conditions and value validity
					if (question.group === optionId) {
						// does the value exist for this option?
						if (question.type === 'select') {
							const isValidValue = question.options.some((opt) => opt.value === optionValue);
							if (!isValidValue) return false;
						} else if (question.type === 'multiselect') {
							// For multiselect, split by comma and validate each value
							const values = optionValue === 'none' ? [] : optionValue.split(',');
							const isValidValue = values.every((val) =>
								question.options.some((opt) => opt.value === val.trim())
							);
							if (!isValidValue) return false;
						}

						// if there's a condition, does it pass?
						if (question.condition) {
							return question.condition(specifiedOptionsObject);
						}

						// finally, unconditional
						return true;
					}

					// unrecognized optionId
					return false;
				});

				if (!optionEntry) {
					const { choices } = getOptionChoices(details);
					common.errorAndExit(
						`Invalid '${addonId}' add-on option: '${option}'\nAvailable options: ${choices.join(', ')}`
					);
					throw new Error();
				}

				const [questionId, question] = optionEntry;

				// Validate multiselect values for simple ID matches (already validated for group matches above)
				if (question.type === 'multiselect' && questionId === optionId) {
					const values = optionValue === 'none' || optionValue === '' ? [] : optionValue.split(',');
					const invalidValues = values.filter(
						(val) => !question.options.some((opt) => opt.value === val.trim())
					);
					if (invalidValues.length > 0) {
						const validValues = question.options.map((opt) => opt.value).join(', ');
						common.errorAndExit(
							`Invalid '${addonId}' add-on option: '${option}'\nInvalid values: ${invalidValues.join(', ')}\nAvailable values: ${validValues}`
						);
					}
				}

				// validate that there are no conflicts
				let existingOption = answers[addonId][questionId];
				if (existingOption !== undefined) {
					if (typeof existingOption === 'boolean') {
						// need to transform the boolean back to `yes` or `no`
						existingOption = existingOption ? 'yes' : 'no';
					}
					common.errorAndExit(
						`Conflicting '${addonId}' option: '${option}' conflicts with '${questionId}:${existingOption}'`
					);
				}

				if (question.type === 'boolean') {
					answers[addonId][questionId] = optionValue === 'yes';
				} else if (question.type === 'number') {
					answers[addonId][questionId] = Number(optionValue);
				} else if (question.type === 'multiselect') {
					// multiselect options can be specified with a `none` option, which equates to an empty array
					if (optionValue === 'none' || optionValue === '') {
						answers[addonId][questionId] = [];
					} else {
						// split by comma and trim each value
						answers[addonId][questionId] = optionValue.split(',').map((v) => v.trim());
					}
				} else {
					answers[addonId][questionId] = optionValue;
				}
			}

			// e.g. `libsql` isn't a valid client for a `mysql` database: `sv add drizzle=database:mysql2,client:libsql`
			assertCompatibleOptions(details, answers[addonId]);
		}
	}

	for (const loaded of addons) {
		answers[loaded.addon.id] ??= {};
	}

	// fail fast, before the user answers any question
	await common.runAndValidateVerifications([
		...verifyCleanWorkingDirectory(options.cwd, options.gitCheck),
		...verifyUnsupportedAddons(
			addons.map((a) => a.addon),
			await setupAddons(addons, workspace, answers)
		)
	]);

	// prompt which addons to apply (only when no addons were specified)
	if (addons.length === 0) {
		// For the prompt, we only show official addons
		const officialLoaded = officialAddons.map((a) => createLoadedAddon(a));
		const results = await setupAddons(officialLoaded, workspace);
		const addonOptions: Array<{ value: string; label: string; hint: string }> = officialAddons
			// only display supported addons relative to the current environment
			.filter(({ id, hidden }) => results[id].unsupported.length === 0 && !hidden)
			.map(({ id, name, homepage, shortDescription }) => ({
				label: name ?? id,
				value: id,
				hint: `${shortDescription} - ${homepage}`
			}));

		addonOptions.push({
			value: COMMUNITY,
			label: '[community]',
			hint: 'not reviewed by Svelte maintainers'
		});

		const addonHint =
			command === 'create'
				? 'Pass --add <addon...>, or --no-add-ons to skip add-ons.'
				: 'Pass add-ons as arguments, e.g. "sv add prettier eslint".';
		const message = `What would you like to add to your project? ${color.dim('(use arrow keys / space bar)')}`;
		common.assertPrompt(message, addonHint);
		const selected = await p.multiselect({
			message,
			options: addonOptions,
			required: false
		});
		if (p.isCancel(selected)) {
			p.cancel('Operation cancelled.');
			process.exit(1);
		}

		for (const id of selected) {
			if (id === COMMUNITY) continue;
			addons.push(createLoadedAddon(getAddonDetails(id)));
			answers[id] = {};
		}

		if (selected.includes(COMMUNITY)) {
			const community = await fetchCommunityList();
			if (community.length > 0) {
				const inputs = await promptCommunityAddons(community);
				if (inputs.length > 0) {
					const picked = await resolveAddons(
						classifyAddons(inputs, options.cwd),
						options.downloadCheck
					);
					for (const { addon } of picked) answers[addon.id] = {};
					// picked roots skip the dependency-only check further down
					await common.runAndValidateVerifications(
						verifyUnsupportedAddons(
							picked.map((a) => a.addon),
							await setupAddons(picked, workspace, answers)
						)
					);
					addons.push(...picked);
				}
			}
		}
	}

	// setup reads options to pick dependencies, so each level is prompted before its setup runs
	await promptQuestionsForAddons(addons, answers);
	const setupResults = await setupAddons(addons, workspace, answers);
	const rootCount = addons.length;

	// level by level, so a dependency only takes preferred options from its nearest parents
	let parents = [...addons];
	while (parents.length > 0) {
		const dependencies: LoadedAddon[] = [];
		for (const parent of parents) {
			for (const depId of setupResults[parent.addon.id].dependsOn) {
				if ([...addons, ...dependencies].some((a) => a.addon.id === depId)) continue;

				// only official add-ons can be pulled in automatically, others need an npm/file reference
				if (!officialAddons.some((a) => a.id === depId)) {
					common.errorAndExit(
						`'${color.addon(parent.addon.id)}' depends on '${color.addon(depId)}', which is not an official add-on.\n` +
							`Add it to the command explicitly.`
					);
				}
				dependencies.push(createLoadedAddon(getAddonDetails(depId)));
			}
		}

		const parentResults = parents.map(({ addon }) => ({
			id: addon.id,
			setupResult: setupResults[addon.id]
		}));
		for (const { addon } of dependencies) {
			answers[addon.id] = resolvePreferredOptions(addon, parentResults);
		}

		addons.push(...dependencies);
		await promptQuestionsForAddons(dependencies, answers, true);
		Object.assign(setupResults, await setupAddons(dependencies, workspace, answers));
		parents = dependencies;
	}

	const cycle = findDependencyCycle(
		addons.map((a) => a.addon.id),
		setupResults
	);
	if (cycle) {
		common.errorAndExit(
			`Circular dependency detected: ${cycle.map((id) => color.addon(id)).join(' → ')}\n` +
				`Add-ons cannot have circular dependencies.`
		);
	}

	await common.runAndValidateVerifications(
		verifyUnsupportedAddons(
			addons.slice(rootCount).map((a) => a.addon),
			setupResults
		)
	);

	// options added by `addOption` during setup
	await promptQuestionsForAddons(addons, answers);

	return { loadedAddons: addons, answers, setupResults };
}

export async function runAddonsApply({
	answers,
	options,
	loadedAddons,
	setupResults,
	workspace,
	command
}: {
	answers: Record<string, OptionValues<any>>;
	options: Options;
	loadedAddons: LoadedAddon[];
	setupResults?: Record<string, SetupResult>;
	workspace: Workspace;
	command: 'create' | 'add';
}): Promise<{
	nextSteps: string[];
	argsFormattedAddons: string[];
	successfulAddons: LoadedAddon[];
	setupResults: Record<string, SetupResult>;
	finalWorkspace: Workspace;
}> {
	// re-running setup could change the dependency graph resolved while prompting
	const missingSetups = loadedAddons.filter((a) => !setupResults?.[a.addon.id]);
	setupResults = {
		...setupResults,
		...(await setupAddons(missingSetups, workspace, answers))
	};
	// we'll return early when no addons are selected,
	// indicating that installing deps was skipped and no PM was selected
	if (loadedAddons.length === 0)
		return {
			nextSteps: [],
			argsFormattedAddons: [],
			successfulAddons: [],
			setupResults: {},
			finalWorkspace: workspace
		};

	const { status, installNeeded, finalWorkspace } = await applyAddons({
		loadedAddons,
		workspace,
		setupResults,
		options: answers,
		confirmCatalogUpdates:
			command === 'add' ? catalogConfirmation(command, options.updateCatalogs) : undefined
	});

	const addonSuccess: string[] = [];
	const canceledAddonIds: string[] = [];
	for (const [addonId, info] of Object.entries(status)) {
		if (info === 'success') addonSuccess.push(addonId);
		else {
			p.log.warn(`Canceled ${addonId}: ${info.join(', ')}`);
			canceledAddonIds.push(addonId);
		}
	}
	// Filter out canceled addons
	const successfulAddons = loadedAddons.filter((a) => !canceledAddonIds.includes(a.addon.id));

	if (addonSuccess.length === 0) {
		// `create` already scaffolded the project on disk - exiting here would hide
		// the "Project created" success and the next-steps. Just warn instead.
		if (command === 'create') {
			p.log.warn('All selected add-ons were canceled.');
		} else {
			p.cancel('All selected add-ons were canceled.');
			process.exit(1);
		}
	} else {
		p.log.success(
			`Successfully setup add-ons: ${addonSuccess.map((c) => color.addon(c)).join(', ')}`
		);
	}

	// only prompt when `package.json` has changed, otherwise there is nothing to ask about
	let packageManager = options.packageManager;
	if (!packageManager && options.install && installNeeded) {
		packageManager = await packageManagerPrompt(options.cwd);
	}

	const vite = workspace.dependencyVersion('vite');
	const viteMajor = vite ? coerceVersion(vite).major : undefined;
	if (viteMajor && viteMajor < 8) {
		addAllowBuilds({ cwd: workspace.cwd, packageManager, packages: ['esbuild'] });
	}

	const argsFormattedAddons: string[] = [];
	for (const loaded of successfulAddons) {
		const addonId = loaded.addon.id;
		const addon = loaded.addon;
		const addonAnswers = answers[addonId];
		if (!addonAnswers) continue;

		const addonSpecifier = loaded.reference.specifier;

		const optionParts: string[] = [];

		for (const [optionId, value] of Object.entries(addonAnswers)) {
			if (value === undefined) continue;

			const question = addon.options[optionId];
			if (!question) continue;

			let formattedValue: string;
			if (question.type === 'boolean') {
				formattedValue = value ? 'yes' : 'no';
			} else if (question.type === 'number') {
				formattedValue = String(value);
			} else if (question.type === 'multiselect') {
				if (Array.isArray(value)) {
					if (value.length === 0) {
						formattedValue = 'none';
					} else {
						formattedValue = value.join(',');
					}
				} else {
					formattedValue = String(value);
				}
			} else {
				formattedValue = String(value);
			}

			optionParts.push(`${optionId}:${formattedValue}`);
		}

		if (optionParts.length > 0) {
			argsFormattedAddons.push(`${addonSpecifier}="${optionParts.join('+')}"`);
		} else {
			argsFormattedAddons.push(addonSpecifier);
		}
	}

	if (!options.downloadCheck) argsFormattedAddons.push('--no-download-check');

	if (command === 'add') {
		if (!options.gitCheck) argsFormattedAddons.push('--no-git-check');
		if (options.updateCatalogs) argsFormattedAddons.push('--update-catalogs');

		common.buildAndLogArgs(packageManager, options.install, 'add', argsFormattedAddons);
	}

	let depsInstalled = false;
	if (packageManager) {
		workspace.packageManager = packageManager;
		finalWorkspace.packageManager = packageManager;
		if (options.install) depsInstalled = await installDependencies(packageManager, options.cwd);
	}

	await formatFiles({ cwd: options.cwd });

	const nextSteps = getNextSteps(successfulAddons, finalWorkspace, answers, setupResults);
	if (packageManager && !depsInstalled && installNeeded) {
		nextSteps.unshift(
			`Install ${color.command(packageManager)}, then run ${color.command(resolveCommandArray(packageManager, 'install', []))}`
		);
	}

	return { nextSteps, argsFormattedAddons, successfulAddons, setupResults, finalWorkspace };
}

export function getNextSteps(
	loadedAddons: LoadedAddon[],
	workspace: Workspace,
	answers: Record<string, OptionValues<any>>,
	setupResults: Record<string, SetupResult>
): string[] {
	const addonDefs = loadedAddons.map((l) => l.addon);

	return orderAddons(addonDefs, setupResults)
		.map((loaded) => {
			const { addon } = loadedAddons.find((l) => l.addon.id === loaded.id)!;
			if (!addon.nextSteps) return;
			const addonOptions = answers[addon.id];
			const addonNextSteps = addon.nextSteps({ ...workspace, options: addonOptions });
			if (addonNextSteps.length === 0) return;

			let addonMessage = `${color.addon(addon.id)}:\n`;
			addonMessage += addonNextSteps.map((line) => `  - ${line}`).join('\n');
			return addonMessage;
		})
		.filter((msg): msg is string => msg !== undefined);
}

/**
 * Handles passed add-on arguments, accumulating them into an array of AddonInput.
 */
export function addonArgsHandler(acc: AddonInput[], current: string): AddonInput[] {
	const [addonSpecifier, optionFlags] = current.split('=', 2);

	// validates that there are no repeated add-ons (e.g. `sv add foo=demo:yes foo=demo:no`)
	const repeatedAddons = acc.find(({ specifier }) => specifier === addonSpecifier);
	if (repeatedAddons) {
		common.errorAndExit(
			`Malformed arguments: Add-on '${addonSpecifier}' is repeated multiple times.`
		);
	}

	try {
		const options = common.parseAddonOptions(optionFlags);
		acc.push({ specifier: addonSpecifier, options: options ?? [] });
	} catch (error) {
		if (error instanceof Error) {
			common.errorAndExit(error.message);
		}
		console.error(error);
		process.exit(1);
	}

	return acc;
}

export function getOfficialAddonIds(): string[] {
	return officialAddons.map((a) => a.id);
}

export function getAddonOptionFlags() {
	const options: Array<{ id: string; choices: string }> = [];
	for (const addon of officialAddons) {
		const id = addon.id;
		const details = getAddonDetails(id);
		if (Object.values(details.options).length === 0) continue;

		const { groups, groupDefaults } = getOptionChoices(details);
		const choices = Object.entries(groups)
			.map(([group, choices]) => {
				const defaults = groupDefaults[group];
				const defaultStr =
					defaults === undefined
						? ''
						: defaults.length > 0
							? ` (default: ${defaults.join(', ')})`
							: ' (default: none)';
				return `${color.optional(`${group}:`)} ${color.dim(choices.join(', '))}${defaultStr}`;
			})
			.join('\n');
		options.push({ id, choices });
	}
	return options;
}

/**
 * Shared addon help section used by `add --help`, `create --help`, and `sv --help`.
 * Returns formatted lines showing all addons, their options, and syntax examples.
 */
export function formatAddonHelpSection(opts: {
	styleTitle: (s: string) => string;
	formatItem: (term: string, desc: string) => string;
}): string[] {
	const { styleTitle, formatItem } = opts;
	const output: string[] = [];

	// All add-ons: those with options show their choices and defaults
	const allIds = getOfficialAddonIds();
	const withOptionsMap = new Map(addonOptions.map((o) => [o.id, o]));
	const addonList = allIds.map((id) => {
		const option = withOptionsMap.get(id);
		if (!option) return formatItem(id, '(no options)');
		return formatItem(id, option.choices);
	});
	if (addonList.length > 0) {
		output.push(styleTitle('Official Add-Ons:'), ...addonList, '');
	}

	// Community
	output.push(
		styleTitle('Community Add-Ons:'),
		'  Find on: https://www.npmjs.com/search?q=keywords:sv-add',
		''
	);

	// Syntax
	output.push(
		styleTitle('Add-On Syntax:'),
		'  <addon>                               add with defaults (may still prompt)',
		'  <addon>=<opt>:<val>                   set a single option',
		'  <addon>=<opt1>:<val1>+<opt2>:<val2>   set multiple options',
		'  <addon>=<opt>:none                    explicitly set no value (for multiselect)',
		'  To skip prompts, explicitly set ALL options (use defaults shown above).',
		''
	);

	return output;
}

function getOptionChoices(details: AddonDefinition) {
	const choices: string[] = [];
	const groups: Record<string, string[]> = {};
	const groupDefaults: Record<string, string[]> = {};
	const options: OptionValues<any> = {};
	for (const [id, question] of Object.entries(details.options)) {
		let values: string[] = [];
		const applyDefault = question.condition?.(options) !== false;
		const groupId = question.group ?? id;
		groupDefaults[groupId] ??= [];

		if (question.type === 'boolean') {
			values = ['yes', `no`];
			if (applyDefault) {
				options[id] = question.default;
				groupDefaults[groupId].push((question.default ? values[0] : values[1])!);
			}
		}
		if (question.type === 'select') {
			values = question.options.map((o) => o.value);
			if (applyDefault) {
				options[id] = question.default;
				groupDefaults[groupId].push(question.default);
			}
		}
		if (question.type === 'multiselect') {
			values = question.options.map((o) => o.value);
			if (applyDefault) {
				options[id] = question.default;
				groupDefaults[groupId].push(...question.default);
			}
		}
		if (question.type === 'string' || question.type === 'number') {
			values = ['<user-input>'];
			if (applyDefault && question.default !== undefined) {
				options[id] = question.default;
				groupDefaults[groupId].push(question.default.toString());
			}
		}

		choices.push(...values);
		groups[groupId] ??= [];
		groups[groupId].push(...values);
	}
	return { choices, groups, groupDefaults };
}
