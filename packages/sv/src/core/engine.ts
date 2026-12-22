import fs from 'node:fs';
import path from 'node:path';
import * as p from '@clack/prompts';
import {
	color,
	fileExists,
	isRangeWithin,
	loadFile,
	saveFile,
	resolveCommand,
	type AgentName,
	parse,
	type Package,
	minimizeDiff
} from '@sveltejs/sv-utils';
import { exec } from 'tinyexec';
import { ADDON_IDS } from '../addons/ids.ts';
import { readCatalog, type Catalog, type ConfirmCatalogUpdates } from './catalogs.ts';
import { sort_record, filePaths } from './common.ts';
import {
	createLoadedAddon,
	getErrorHint,
	type Addon,
	type AddonAnswers,
	type AddonDefinition,
	type FileEdit,
	type LoadedAddon,
	type OptionValues,
	type SetupResult,
	type SvApi
} from './config.ts';
import { TESTING } from './env.ts';
import type { Question } from './options.ts';
import { createWorkspace, findWorkspaceRoot, type Workspace } from './workspace.ts';

type Dependency = { pkg: string; version: string; dev: boolean };

type PendingWrites = Map<string, { source: string; content: string }>;

async function updatePackages(
	dependencies: Dependency[],
	workspace: Workspace,
	options: PrepareSvApiOptions,
	deferred: PendingWrites,
	unmodifiedFiles: Set<string>,
	save: (file: string, content: string) => void
): Promise<boolean> {
	if (!dependencies.length) return false;

	const { cwd, packageManager } = workspace;
	const pkgPath = filePaths.packageJson;
	const pending = deferred.get(pkgPath);
	const original = pending?.source ?? loadFile(cwd, pkgPath);
	const source = pending?.content ?? original;
	if (!source) throw new Error(`Invalid workspace: missing '${pkgPath}'`);
	const manifest = parse.json(source);
	const data: Package = manifest.data;
	let changed = false;
	let catalog: Catalog | undefined;
	const updates = new Map<string, { entry: ReturnType<Catalog['get']>; version: string }>();

	for (const { dev, pkg, version } of dependencies) {
		// Production dependencies satisfy dev requests, but not the other way around.
		const runtime = data.dependencies?.[pkg];
		const development = data.devDependencies?.[pkg];
		const keepRuntime = !development && runtime?.startsWith('catalog:');
		const section = dev && !keepRuntime ? 'devDependencies' : 'dependencies';
		if (!dev && !runtime && development?.startsWith('catalog:')) {
			if (!matchesFilesFilter(pkgPath, options)) {
				unmodifiedFiles.add(pkgPath);
				continue;
			}
			data.dependencies ??= {};
			data.dependencies[pkg] = development;
			delete data.devDependencies![pkg];
			changed = true;
		}

		const declared = data[section]?.[pkg];
		// A requested catalog reference belongs in package.json, never inside another catalog.
		if (declared === version) continue;
		if (version.startsWith('catalog:')) {
			// A later switch of catalog supersedes any queued edit to the old entry.
			updates.delete(`${pkg} (${declared})`);
		} else if (declared?.startsWith('catalog:')) {
			catalog ??= readCatalog(
				cwd,
				findWorkspaceRoot(cwd, packageManager),
				packageManager,
				manifest
			);
			const key = `${pkg} (${declared})`;
			const previous = updates.get(key);
			const entry = previous?.entry ?? catalog.get(pkg, declared);
			const current = previous?.version ?? entry.range;
			const linked = current.startsWith('workspace:');
			// A local link can satisfy a plain version request, but not vice versa.
			const range = linked ? current.slice('workspace:'.length) : current;
			const requested = linked ? version.replace(/^workspace:/, '') : version;
			if (current === version || isRangeWithin(range, requested)) continue;
			if (options.confirmCatalogUpdates && !matchesFilesFilter(catalog.file, options)) {
				unmodifiedFiles.add(catalog.file);
				continue;
			}
			if (linked) {
				throw new Error(
					`Update the workspace: dependency for ${pkg} in ${catalog.file} manually to satisfy ${version}.`
				);
			}
			if (options.confirmCatalogUpdates) {
				updates.set(key, { entry, version });
				continue;
			}
			// Without shared updates, fall through to inline the requested version locally.
		} else if (declared && isRangeWithin(declared, version)) {
			// Keep a stricter existing range (e.g. `^9.2.0` when asked for `^9.0.0`).
			continue;
		}
		if (!matchesFilesFilter(pkgPath, options)) {
			unmodifiedFiles.add(pkgPath);
			continue;
		}
		data[section] ??= {};
		data[section][pkg] = version;
		changed = true;
	}

	if (changed) {
		if (data.dependencies) data.dependencies = sort_record(data.dependencies);
		if (data.devDependencies) data.devDependencies = sort_record(data.devDependencies);
	}

	// Prepare both files before asking, and never commit a partial dependency update on refusal.
	for (const { entry, version } of updates.values()) entry.set(version);
	// At a Bun workspace root both changes are already in the same document.
	const manifestContent =
		changed || (catalog?.file === pkgPath && updates.size)
			? minimizeDiff(source, manifest.generateCode())
			: pending?.content;
	if (catalog && updates.size && options.confirmCatalogUpdates) {
		const { file } = catalog;
		const catalogContent = file !== pkgPath ? catalog.generateCode() : undefined;
		const changes = [...updates].map(
			([key, { entry, version }]) => `${key}: ${entry.range} → ${version}`
		);
		if (!(await options.confirmCatalogUpdates({ file, changes })))
			throw new Error('Catalog update cancelled.');
		if (
			loadFile(cwd, pkgPath) !== original ||
			(file !== pkgPath && loadFile(cwd, file) !== catalog.source)
		) {
			throw new Error('Dependency files changed during confirmation. Please try again.');
		}
		for (const [path, { source }] of deferred) {
			if (path !== pkgPath && loadFile(cwd, path) !== source) {
				throw new Error(`${path} changed during confirmation. Please try again.`);
			}
		}
		if (catalogContent !== undefined) save(file, catalogContent);
	}
	if (manifestContent !== undefined) {
		save(pkgPath, manifestContent);
		deferred.delete(pkgPath);
	}
	return changed || updates.size > 0;
}

export type InstallOptions<Addons extends AddonMap> = {
	cwd: string;
	addons: Addons;
	options: OptionMap<Addons>;
	packageManager?: AgentName;
	/** Update shared catalog entries. By default, keep compatible references and inline required changes locally. */
	updateCatalogs?: boolean;
};

export type AddonMap = Record<string, Addon<any, any>>;

type AddonById<Addons extends AddonMap, Id extends string> = Extract<
	Addons[keyof Addons],
	{ id: Id }
>;

export type OptionMap<Addons extends AddonMap> = {
	[Id in Addons[keyof Addons]['id']]: Partial<OptionValues<AddonById<Addons, Id>['options']>>;
};

/** public result of `add()` - internal-only details (e.g. the reloaded workspace) are omitted */
export type AddResult = {
	filesToFormat: string[];
	status: Record<string, string[] | 'success'>;
	installNeeded: boolean;
};

export async function add<Addons extends AddonMap>({
	addons,
	cwd,
	options,
	packageManager,
	updateCatalogs = false
}: InstallOptions<Addons>): Promise<AddResult> {
	const workspace = await createWorkspace({ cwd, packageManager });

	// Create LoadedAddon objects for the programmatic API
	const loadedAddons: LoadedAddon[] = Object.values(addons).map((addon) =>
		createLoadedAddon(addon as AddonDefinition)
	);

	const setupResults = await setupAddons(loadedAddons, workspace, options);

	return await applyAddons({
		loadedAddons,
		workspace,
		options,
		setupResults,
		confirmCatalogUpdates: updateCatalogs ? () => true : undefined
	});
}

export type ApplyAddonOptions = {
	confirmCatalogUpdates?: ConfirmCatalogUpdates;
	loadedAddons: LoadedAddon[];
	options: OptionMap<AddonMap>;
	workspace: Workspace;
	setupResults: Record<string, SetupResult>;
};
export async function applyAddons({
	confirmCatalogUpdates,
	loadedAddons,
	workspace,
	setupResults,
	options
}: ApplyAddonOptions): Promise<{
	filesToFormat: string[];
	status: Record<string, string[] | 'success'>;
	installNeeded: boolean;
	/** workspace reloaded after all add-ons ran, reflecting changes they made (e.g. added dependencies) */
	finalWorkspace: Workspace;
}> {
	const filesToFormat = new Set<string>();
	const status: Record<string, string[] | 'success'> = {};
	const canceledAddons = new Set<string>();
	let installNeeded = false;

	const addonDefs = loadedAddons.map((l) => l.addon);
	const ordered = orderAddons(addonDefs, setupResults);

	for (const addon of ordered) {
		// Skip addons whose `dependsOn` dependency was canceled. Running them would
		// fail with misleading errors since they expect state from the canceled addon.
		const dependsOn = setupResults[addon.id]?.dependsOn ?? [];
		const canceledDeps = dependsOn.filter((dep) => canceledAddons.has(dep));
		if (canceledDeps.length > 0) {
			canceledAddons.add(addon.id);
			status[addon.id] = canceledDeps.map((dep) => `Because dependency '${dep}' was canceled`);
			continue;
		}

		const loaded = loadedAddons.find((l) => l.addon.id === addon.id)!;
		const workspaceOptions = options[addon.id] || {};

		// reload workspace for every addon, as previous addons might have changed it
		const addonWorkspace = await createWorkspace({
			cwd: workspace.cwd,
			packageManager: workspace.packageManager
		});

		const {
			files,
			cancels,
			installNeeded: addonInstallNeeded
		} = await runAddon({
			confirmCatalogUpdates,
			workspace: addonWorkspace,
			workspaceOptions,
			addon,
			loaded,
			multiple: ordered.length > 1
		});

		files.forEach((f) => filesToFormat.add(f));
		if (addonInstallNeeded) installNeeded = true;
		if (cancels.length === 0) {
			status[addon.id] = 'success';
		} else {
			canceledAddons.add(addon.id);
			status[addon.id] = cancels;
		}
	}

	// reload workspace, as the add-ons might have changed it (e.g. added dependencies)
	const finalWorkspace =
		ordered.length > 0
			? await createWorkspace({ cwd: workspace.cwd, packageManager: workspace.packageManager })
			: workspace;

	return {
		filesToFormat: Array.from(filesToFormat),
		status,
		installNeeded,
		finalWorkspace
	};
}

export function withOptionDefaults(
	addon: AddonDefinition,
	values: OptionValues<any> = {}
): OptionValues<any> {
	const options = { ...values };
	for (const [id, question] of Object.entries(addon.options)) {
		if (question.condition?.(options) !== false) options[id] ??= question.default;
	}
	return options;
}

/** Setup addons - takes LoadedAddon[] and returns setup results */
export async function setupAddons(
	loadedAddons: LoadedAddon[],
	workspace: Workspace,
	answers: AddonAnswers = {}
): Promise<Record<string, SetupResult>> {
	const setupResults: Record<string, SetupResult> = {};

	for (const loaded of loadedAddons) {
		const addon = loaded.addon;
		const additionalOptions: Record<string, Question> = {};
		const setupResult: SetupResult = {
			unsupported: [],
			dependsOn: [],
			preferredOptions: {},
			runsAfter: [],
			additionalOptions
		};
		try {
			await addon.setup?.({
				...workspace,
				draftOptions: withOptionDefaults(addon, answers[addon.id]),
				dependsOn: (name, preferredOptions) => {
					setupResult.dependsOn.push(name);
					setupResult.runsAfter.push(name);
					if (preferredOptions) {
						setupResult.preferredOptions[name] = {
							...setupResult.preferredOptions[name],
							...(preferredOptions as OptionValues<any>)
						};
					}
				},
				unsupported: (reason) => setupResult.unsupported.push(reason),
				runsAfter: (name) => setupResult.runsAfter.push(name),
				addOption: (key, question) => {
					additionalOptions[key] = question;
				}
			});
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			throw new Error(
				`Add-on '${addon.id}' failed during setup: ${msg}\n\n${getErrorHint(loaded.reference.source)}`,
				{ cause: err }
			);
		}

		// Merge dynamic options into the addon's options
		if (Object.keys(additionalOptions).length > 0) {
			Object.assign(addon.options, additionalOptions);
		}

		setupResults[addon.id] = setupResult;
	}

	return setupResults;
}

type RunAddon = {
	confirmCatalogUpdates?: ConfirmCatalogUpdates;
	workspace: Workspace;
	workspaceOptions: OptionValues<any>;
	addon: AddonDefinition;
	loaded: LoadedAddon;
	multiple: boolean;
};
async function runAddon({
	confirmCatalogUpdates,
	addon,
	loaded,
	multiple,
	workspace,
	workspaceOptions
}: RunAddon) {
	let modifiedFiles = new Set<string>();

	// apply default addon options
	const options: OptionValues<any> = { ...workspaceOptions };
	for (const [id, question] of Object.entries(addon.options)) {
		// we'll only apply defaults to options that don't explicitly fail their conditions
		if (question.condition?.(options) !== false) {
			options[id] ??= question.default;
		}
	}

	const { sv, finalize } = prepareSvApi(workspace, {
		// Keep ESLint's local TypeScript replacement and scripts together with the queued
		// native dependency, even if another catalog update needs confirmation.
		deferWrites: loaded.reference.source.kind === 'official' && addon.id === ADDON_IDS.eslint,
		confirmCatalogUpdates,
		executeOutputPrefix: multiple ? `${addon.id}: ` : ''
	});

	const cancels: string[] = [];
	try {
		await addon.run({
			cancel: (reason) => {
				cancels.push(reason);
			},
			...workspace,
			options,
			sv
		});
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		throw new Error(
			`Add-on '${addon.id}' failed during run: ${msg}\n\n${getErrorHint(loaded.reference.source)}`,
			{ cause: err }
		);
	}

	let installNeeded = false;
	if (cancels.length === 0) {
		({ modifiedFiles, installNeeded } = await finalize());
	}

	return {
		files: Array.from(modifiedFiles),
		cancels,
		installNeeded
	};
}

type PrepareSvApiOptions = {
	deferWrites?: boolean | undefined;
	confirmCatalogUpdates?: ConfirmCatalogUpdates;
	filesFilter?: string | undefined;
	executeOutputPrefix?: string | undefined;
	saveFileInfix?: string | undefined;
	additionalExcludes?: string[] | undefined;
};

function matchesFilesFilter(file: string, options: PrepareSvApiOptions) {
	return !options.filesFilter || path.matchesGlob(file, options.filesFilter);
}

/** `execute` may download from the registry, `execute-local` only runs installed bins. */
export async function executeCommand(
	workspace: Workspace,
	kind: 'execute' | 'execute-local',
	commandArgs: string[],
	stdio: 'inherit' | 'pipe',
	outputPrefix = ''
): Promise<void> {
	const { command, args } = resolveCommand(workspace.packageManager, kind, commandArgs)!;

	const executedCommand = [command, ...args].join(' ');
	if (!TESTING) {
		p.log.step(`${outputPrefix}Running external command ${color.optional(`(${executedCommand})`)}`);
	}

	// adding --yes as the first parameter helps avoiding the "Need to install the following packages:" message
	if (kind === 'execute' && workspace.packageManager === 'npm') args.unshift('--yes');

	try {
		await exec(command, args, {
			nodeOptions: { cwd: workspace.cwd, stdio: TESTING ? 'pipe' : stdio },
			throwOnError: true
		});
	} catch (error) {
		let message = `Failed to execute scripts '${executedCommand}'`;
		if (error instanceof Error) {
			message += `: ${error.message}`;
		}
		throw new Error(message, { cause: error });
	}
}

export function prepareSvApi(
	workspace: Workspace,
	options: PrepareSvApiOptions = {
		filesFilter: undefined,
		executeOutputPrefix: undefined,
		saveFileInfix: undefined,
		additionalExcludes: undefined
	}
): {
	sv: SvApi;
	finalize: () => Promise<{
		modifiedFiles: Set<string>;
		unmodifiedFiles: Set<string>;
		installNeeded: boolean;
	}>;
} {
	const dependencies: Dependency[] = [];
	const modifiedFiles = new Set<string>();
	const unmodifiedFiles = new Set<string>();

	const deferred: PendingWrites = new Map();

	function save(file: string, content: string) {
		modifiedFiles.add(saveFile(workspace.cwd, file, content, options.saveFileInfix));
	}

	function editFile(file: string, edit: FileEdit, include?: (content: string) => boolean) {
		try {
			const exists = fileExists(workspace.cwd, file);
			if (exists && !fs.statSync(path.resolve(workspace.cwd, file)).isFile()) return;

			const previous = deferred.get(file);
			const source = previous?.content ?? (exists ? loadFile(workspace.cwd, file) : '');
			// Svelte strips a leading BOM before computing AST positions. Edit the same text.
			const bom = file.endsWith('.svelte') && source.startsWith('\uFEFF') ? '\uFEFF' : '';
			const content = source.slice(bom.length);
			const skip = include === undefined ? false : !include(content);
			if (skip) return;

			const editedContent = edit(content);
			if (editedContent === '' || editedContent === false) return;

			if (!matchesFilesFilter(file, options)) {
				unmodifiedFiles.add(file);
				return;
			}

			const updated = bom + minimizeDiff(content, editedContent);
			if (options.deferWrites) {
				deferred.set(file, { source: previous?.source ?? source, content: updated });
				return;
			}
			save(file, updated);
		} catch (e) {
			if (e instanceof Error) {
				e.message = `Unable to process '${file}'. Reason: ${e.message}`;
			}
			throw e;
		}
	}

	const sv: SvApi = {
		file: editFile,
		removeFile: (file) => {
			if (!matchesFilesFilter(file, options)) {
				unmodifiedFiles.add(file);
				return;
			}

			fs.unlinkSync(path.resolve(workspace.cwd, file));
		},
		files: (opts, edit) => {
			const { include, exclude } = opts;
			const globbedFiles = fs.globSync(include, {
				cwd: workspace.cwd,
				exclude: [
					'node_modules/**',
					'**/node_modules/**',

					// skip dot folders, except `.storybook`
					'.!(storybook)/**',
					'**/.!(storybook)/**',

					'build/**',
					'dist/**',
					...(options.additionalExcludes ?? []),
					...(exclude ?? [])
				]
			});

			for (const file of globbedFiles) {
				if (!matchesFilesFilter(file, options)) continue;

				const singleFileEdit = (content: string) => edit(content, file);
				editFile(file, singleFileEdit, opts.where);
			}
		},
		execute: (commandArgs, stdio) =>
			executeCommand(workspace, 'execute', commandArgs, stdio, options.executeOutputPrefix),
		dependency: (pkg, version) => {
			dependencies.push({ pkg, version, dev: false });
		},
		devDependency: (pkg, version) => {
			dependencies.push({ pkg, version, dev: true });
		}
	};
	return {
		sv,
		finalize: async () => {
			// Save dependencies first: if that fails, the source must still be migratable on retry.
			const installNeeded = await updatePackages(
				dependencies,
				workspace,
				options,
				deferred,
				unmodifiedFiles,
				save
			);
			for (const [file, { content }] of deferred) save(file, content);

			return {
				modifiedFiles,
				unmodifiedFiles,
				installNeeded
			};
		}
	};
}

/**
 * Orders add-ons so every `runsAfter` is honoured, keeping the original order between add-ons that
 * don't constrain each other. Cycles and unknown ids are ignored rather than fatal - an add-on that
 * can't be placed simply keeps its position.
 */
export function orderAddons(
	addons: Array<Addon<any>>,
	setupResults: Record<string, SetupResult>
): Array<Addon<any>> {
	const byId = new Map(addons.map((addon) => [addon.id, addon]));
	const ordered: Array<Addon<any>> = [];
	const placed = new Set<string>();
	const visiting = new Set<string>();

	const place = (addon: Addon<any>) => {
		if (placed.has(addon.id) || visiting.has(addon.id)) return;
		visiting.add(addon.id);
		for (const id of setupResults[addon.id]?.runsAfter ?? []) {
			const dependency = byId.get(id);
			if (dependency) place(dependency);
		}
		visiting.delete(addon.id);
		placed.add(addon.id);
		ordered.push(addon);
	};

	// seeded with the "fewest constraints first" order this used to rely on, so add-ons that don't
	// constrain each other keep the relative order they already had
	const seeded = [...addons].sort(
		(a, b) =>
			(setupResults[a.id]?.runsAfter?.length ?? 0) - (setupResults[b.id]?.runsAfter?.length ?? 0)
	);
	for (const addon of seeded) place(addon);
	return ordered;
}
