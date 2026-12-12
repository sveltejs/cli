import type { OfficialAddonId } from '../addons/ids.ts';
import type { OfficialAddonOptions } from '../addons/index.ts';
import type {
	AddonOptions,
	BaseQuestion,
	BooleanQuestion,
	MismatchedOptions,
	MultiSelectQuestion,
	NumberQuestion,
	OptionDefinition,
	OptionValues,
	Question,
	StringQuestion
} from './options.ts';
import type { Workspace, WorkspaceOptions } from './workspace.ts';

export type { OptionValues } from './options.ts';

export type ConditionDefinition = (Workspace: Workspace) => boolean;

export type FileEdit = (content: string) => string | false;
export type FileEditMultiple = (content: string, path: string) => string | false;

export type SvApi = {
	/** Add a package to the dependencies. */
	dependency: (pkg: string, version: string) => void;
	/** Add a package to the dev dependencies. */
	devDependency: (pkg: string, version: string) => void;
	/** Execute a command in the workspace. */
	execute: (args: string[], stdio: 'inherit' | 'pipe') => Promise<void>;
	/**
	 * Edit a file in the workspace. (will create it if it doesn't exist)
	 *
	 * Return `false` from the callback to abort - the original content is returned unchanged.
	 */
	file: (path: string, edit: FileEdit) => void;
	/** Remove a file from the workspace. Respects the migration file filter. */
	removeFile: (path: string) => void;
	/**
	 * Edits matching files in the workspace.
	 * The `include` and `exclude` patterns are glob patterns relative to the workspace root.
	 * For each matching file, the `edit` callback is called with the file content,
	 * and should return the new content (or `false` to abort editing that file).
	 *
	 * Note: always adds excludes for `node_modules` and dot-prefixed directories (except `.storybook`).
	 */
	files: (
		options: {
			/** Glob patterns to include */
			include: string | string[];
			/** Glob patterns to exclude */
			exclude?: string[];
			/**
			 * Only run `edit` for files whose current content matches this predicate.
			 * Useful for avoiding expensive transforms on unrelated files.
			 */
			where?: (content: string) => boolean;
		},
		edit: FileEditMultiple
	) => void;
};

export type AddonId = OfficialAddonId | (string & {});

export type Addon<
	Args extends OptionDefinition,
	Id extends string = string,
	Setup extends Record<string, unknown> = Record<string, unknown>
> = {
	id: Id;
	/** can be used in place of `id` */
	alias?: string;
	/** User friendly name. Defaults to the `id` in title case. (e.g. `better-auth` to `Better Auth`) */
	name?: string;
	/** one-liner shown in prompts  */
	shortDescription?: string;
	/** link to docs/repo */
	homepage?: string;
	/** If true, this addon won't appear in the interactive prompt but can still be used via CLI. */
	hidden?: boolean;
	options: Args;
	/** Setup the addon. Will be called before the addon is run. */
	setup?: (
		workspace: Workspace & {
			/** Options known so far (CLI args, prompts, `preferredOptions`, defaults). `run` gets the final `options`. */
			draftOptions: WorkspaceOptions<Args> & Record<string, unknown>;
			/**
			 * Required add-ons. Implies `runsAfter`. Official ids are installed automatically, others must be part of the same run.
			 * `preferredOptions` skip prompts of an official add-on pulled in automatically; ignored when the user selected it.
			 */
			dependsOn: <DependencyId extends AddonId>(
				id: DependencyId,
				preferredOptions?: DependencyId extends OfficialAddonId
					? Partial<OfficialAddonOptions[DependencyId]>
					: never
			) => void;

			/**
			 * Why is this addon not supported?
			 * @example
			 * if (!isKit) unsupported('Requires SvelteKit');
			 */
			unsupported: (reason: string) => void;

			/** Ordering only: run after these add-ons when they are part of the same run. */
			runsAfter: (id: AddonId) => void;

			/** Dynamically add an option to be prompted to the user */
			addOption: <K extends Extract<keyof Setup, string>>(
				key: K,
				question: SetupOptions<Setup>[K]
			) => void;
		}
	) => MaybePromise<void>;
	/** Run the addon. The actual execution of the addon... Add files, edit files, etc. */
	run: (
		workspace: Workspace & {
			/** Add-on options (includes dynamically added options from setup) */
			options: WorkspaceOptions<Args> & Record<string, unknown>;
			/** Api to interact with the workspace. */
			sv: SvApi;
			/** Cancel the addon at any time!
			 * @example
			 * return cancel('There is a problem with...');
			 */
			cancel: (reason: string) => void;
		}
	) => MaybePromise<void>;
	/** Next steps to display after the addon is run. */
	nextSteps?: (
		workspace: Workspace & { options: WorkspaceOptions<Args> & Record<string, unknown> }
	) => string[];
};

/** Maps value types to question definitions for dynamic setup options */
export type SetupOptions<T extends Record<string, unknown>> = {
	[K in keyof T]: BaseQuestion<any> &
		(T[K] extends boolean
			? BooleanQuestion
			: T[K] extends string
				? StringQuestion
				: T[K] extends number
					? NumberQuestion
					: T[K] extends Array<infer V>
						? MultiSelectQuestion<V>
						: Question<any>);
};

/**
 * The entry point for your add-on.
 *
 * ```ts
 * const addon = defineAddon({ id: 'my-addon', options, run });
 * ```
 *
 * If your add-on adds dynamic options via `addOption` during setup, pass their
 * types as a type argument:
 * ```ts
 * const addon = defineAddon<{ extra: boolean }>()({ ... });
 * // Take note of the extra call here:         👆   👆
 * // This works around Typescript's lack of partial type arguments
 * addon.options.extra.default; // boolean
 * ```
 */
export function defineAddon<const Id extends string, Args extends OptionDefinition>(
	config: Addon<Args, Id>
): Addon<Args, Id>;
export function defineAddon<SetupValues extends Record<string, unknown>>(): <
	const Id extends string,
	Args extends OptionDefinition
>(
	config: Omit<Addon<Args & SetupOptions<SetupValues>, Id, SetupValues>, 'options'> & {
		options: Args;
	}
) => Addon<Args & SetupOptions<SetupValues>, Id, SetupValues>;
export function defineAddon(
	config?: AddonDefinition
): AddonDefinition | ((config: AddonDefinition) => AddonDefinition) {
	if (config === undefined) {
		return withName;
	}
	return withName(config);
}

function withName(config: AddonDefinition): AddonDefinition {
	config.name ??= config.id
		.split('-')
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(' ');
	return config;
}

// ============================================================================
// Addon Pipeline Flow
// ============================================================================
//
//   CLI args
//      │
//      ▼
//   AddonInput[]        ──  Stage 1: Raw user input ("eslint", "file:../x")
//      │
//      │  classifyAddons()
//      ▼
//   AddonReference[]    ──  Stage 2: Classified source (official/file/npm)
//      │
//      │  resolveAddons()
//      ▼
//   LoadedAddon[]       ──  Stage 3: Code loaded (addon definition present)
//      │
//      │  promptAddonQuestions(), one dependency level at a time:
//      │    prompt → setupAddons() → `dependsOn` adds the next level with its `preferredOptions`
//      ▼
//   PreparedAddon[]     ──  Stage 4: Setup done (dependencies resolved, dynamic options merged)
//   ConfiguredAddon[]   ──  Stage 5: User configured (answers collected)
//      │
//      │  applyAddons()
//      ▼
//   AddonResult[]       ──  Stage 6: Execution complete
//
// ============================================================================

/**
 * Stage 1: Raw CLI input - what the user typed
 */
export type AddonInput = {
	readonly specifier: string; // "eslint", "file:../x", "@org/pkg"
	readonly options: string[]; // ["demo:yes"]
};

/**
 * Stage 2: Classified source - knows where addon comes from
 */
export type AddonSource =
	| { readonly kind: 'official'; readonly id: string }
	| { readonly kind: 'file'; readonly path: string }
	| {
			readonly kind: 'npm';
			readonly packageName: string;
			readonly npmUrl: string;
			readonly registryUrl: string;
			readonly tag: string; // e.g. "latest", "1.0.0"
	  };

export type AddonReference = {
	readonly specifier: string;
	readonly options: string[];
	readonly source: AddonSource;
};

/**
 * Stage 3: Code loaded - addon definition is always present
 */
export type LoadedAddon = {
	readonly reference: AddonReference;
	readonly addon: AddonDefinition; // always present, never undefined
};

/**
 * Stage 4: Setup done - has dependency info
 */
export type PreparedAddon = LoadedAddon & {
	readonly setupResult: SetupResult;
};

/**
 * Stage 5: User configured - has answers to questions
 */
export type ConfiguredAddon = PreparedAddon & {
	readonly answers: OptionValues<any>;
};

/**
 * Stage 6: Execution result
 */
export type AddonResult = {
	readonly id: string;
	readonly status: 'success' | { canceled: string[] };
	readonly files: string[];
};

/**
 * Generates an inline error hint based on the addon source
 */
export function getErrorHint(source: AddonSource): string {
	switch (source.kind) {
		case 'official':
			return `Please report this issue: https://github.com/sveltejs/cli/issues`;
		case 'file':
			return `This is a local add-on at '${source.path}', please check your code.`;
		case 'npm':
			return `If this is an issue with the community add-on, please report it: ${source.npmUrl}`;
	}
}

export type SetupResult = {
	dependsOn: string[];
	preferredOptions: AddonAnswers;
	unsupported: string[];
	runsAfter: string[];
	additionalOptions: Record<string, Question>;
};

export type AddonAnswers = Record<string, OptionValues<any>>;

export type AddonDefinition<Id extends string = string> = Addon<Record<string, Question<any>>, Id>;

/**
 * Creates a LoadedAddon from an AddonDefinition (for official addons)
 */
// `any`: a typed add-on is not an `AddonDefinition`, its `run` only accepts its own options.
export function createLoadedAddon(addon: Addon<any>): LoadedAddon {
	return {
		reference: {
			specifier: addon.id,
			options: [],
			source: { kind: 'official', id: addon.id }
		},
		addon
	};
}

type MaybePromise<T> = Promise<T> | T;

export type Verification = {
	name: string;
	run: () => MaybePromise<{ success: boolean; message: string | undefined }>;
};

type Prettify<T> = {
	[K in keyof T]: T[K];
} & unknown;

// Builder pattern for addon options
export type OptionBuilder<
	T extends OptionDefinition,
	Values extends Record<string, unknown> = never
> = {
	/**
	 * This type is a bit complex, but in usage, it's quite simple!
	 *
	 * The idea is to `add()` options one by one, with the key and the question.
	 *
	 * ```ts
	 *   .add('demo', {
	 *     question: 'Do you want to add a demo?',
	 *     type: 'boolean',  // string, number, select, multiselect
	 *     default: true,
	 *     // condition: (o) => o.previousOption === 'ok',
	 *   })
	 * ```
	 */
	add<K extends string, const Q extends Question<T & Record<K, Q>>>(
		key: K,
		question: Q
	): OptionBuilder<T & Record<K, Q>, Values>;
	/** Finalize all options of your `add-on`. */
	build(
		// a required argument is how a mismatch surfaces at the `build()` call site
		...check: [Values] extends [never]
			? []
			: [MismatchedOptions<T, Values>] extends [never]
				? []
				: [mismatchedOptions: MismatchedOptions<T, Values>]
	): [Values] extends [never] ? Prettify<T> : AddonOptions<Values>;
};

// Initializing with an empty object is intended given that the starting state _is_ empty.
/**
 * Options for an addon.
 *
 * Will be prompted to the user if there are not answered by args when calling the cli.
 *
 * ```ts
 * const options = defineAddonOptions()
 *   .add('demo', {
 *     question: `demo? ${color.optional('(a cool one!)')}`
 *     type: string | boolean | number | select | multiselect,
 *     default: true,
 *   })
 *   .build();
 * ```
 *
 * To define by args, you can do
 * ```sh
 * npx sv add <addon>=<option1>:<value1>+<option2>:<value2>
 * ```
 *
 * Pass the values your options produce to get a small, stable type to export, checked both ways
 * against the questions:
 * ```ts
 * export type MyAddonOptions = { demo: boolean };
 * const options = defineAddonOptions<MyAddonOptions>().add('demo', { ... }).build();
 * ```
 */
export function defineAddonOptions<
	Values extends Record<string, unknown> = never
	// eslint-disable-next-line @typescript-eslint/no-empty-object-type
>(): OptionBuilder<{}, Values> {
	return createOptionBuilder({});
}

function createOptionBuilder<
	const T extends OptionDefinition,
	Values extends Record<string, unknown>
>(options: T): OptionBuilder<T, Values> {
	return {
		add(key, question) {
			return createOptionBuilder({ ...options, [key]: question });
		},
		build() {
			return options as any;
		}
	};
}

// ============================================================================
// Templates
// ============================================================================

/** The type-checking configuration of a created project. */
export type LanguageType = 'typescript' | 'checkjs' | 'none';

export type TemplateRunContext = Workspace & {
	/** The `sv` API — same shape add-ons get. */
	sv: SvApi;
	/** The language variant the project is created with. `language` is the workspace-level `'ts' | 'js'` view. */
	types: LanguageType;
	/** Extra input passed by the caller, e.g. the playground URL. */
	input: Record<string, unknown>;
};

export type Template<Id extends string = string> = {
	id: Id;
	/**
	 * id of the template whose files are layered underneath this one.
	 * Files of the extended template are bundled with this template's own,
	 * with this template's files taking precedence.
	 */
	extends?: string;
	/** one-liner shown in prompts */
	title?: string;
	/** description shown in prompts */
	description?: string;
	/**
	 * Static dependencies the template adds over `base`. Declared here so the
	 * workspace can account for them before the project is created (mirroring
	 * what used to live in the template's own `package.json`). The actual
	 * `package.json` entries are written by `sv.dependency`/`sv.devDependency` in `run`.
	 */
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	/**
	 * Run the template: write files, edit `package.json`, prompt, download, etc.
	 * Optional — a template that only declares `dependencies`/`devDependencies` needs no `run`.
	 */
	run?: (ctx: TemplateRunContext) => MaybePromise<void>;
};

/**
 * The entry point for a template.
 *
 * ```ts
 * const template = defineTemplate({ id: 'demo', run: ({ sv }) => { ... } });
 * ```
 */
export function defineTemplate<const Id extends string>(config: Template<Id>): Template<Id> {
	return config;
}
