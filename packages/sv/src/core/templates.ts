import type { AgentName } from '@sveltejs/sv-utils';
import type { LanguageType } from '../templates/types.ts';
import type { SvApi } from './config.ts';
import type { MaybePromise } from './types.ts';
import type { Workspace } from './workspace.ts';

export type Context = Workspace & {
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
	 * The template's `package.json` ships verbatim from upstream (create-vite),
	 * so the scaffolder must not rewrite it. The scaffolder skips
	 * `finalize_package_json` for such templates.
	 */
	verbatim?: boolean;
	/**
	 * Run the template: write files, edit `package.json`, prompt, download, etc.
	 * Dependencies are declared here via `sv.dependency`/`sv.devDependency`, like
	 * add-ons do, and written to the project's `package.json` afterwards.
	 * Optional — a template whose files already cover everything needs no `run`.
	 */
	run?: (ctx: Context) => MaybePromise<void>;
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

export type ApplyTemplateOptions = {
	template: Template;
	cwd: string;
	/** The language variant the project is created with. */
	types: LanguageType;
	/** Extra input passed to the template's `run` context. */
	input?: Record<string, unknown>;
	packageManager?: AgentName;
};

export type ApplyTemplateResult = {
	filesToFormat: string[];
	installNeeded: boolean;
};
