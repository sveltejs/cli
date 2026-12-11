import { defineTemplate, type LanguageType, type Template } from '../core/templates.ts';
import { create as scaffold } from '../core/scaffold.ts';
import addon from './addon.ts';
import demo from './demo.ts';
import library from './library.ts';
import minimal from './minimal.ts';
import playground from './playground.ts';

export type { File } from '../core/scaffold.ts';
export type { LanguageType };

export type TemplateType = 'minimal' | 'demo' | 'library' | 'addon' | 'svelte';

/**
 * The template registry — the same explicit list pattern as `addons/index.ts`.
 * Every template is defined by its entry here; whether it ships a directory of
 * template files is optional (e.g. `svelte` comes verbatim from create-vite and
 * `library` writes its files via `run`). The build script
 * (`templates/scripts/generate-templates.js`) iterates this record.
 */
export const definitions: Record<TemplateType | 'playground', Template> = {
	minimal,
	demo,
	library,
	addon,
	// 'svelte' comes verbatim from create-vite, `package.json` included
	svelte: defineTemplate({ id: 'svelte', verbatim: true }),
	playground
};

export function getTemplate(template: TemplateType | 'playground'): Template {
	return definitions[template];
}

export type Options = {
	cwd: string;
	name: string;
	template: TemplateType;
	types: LanguageType;
};

/**
 * Registry façade over the scaffolding machinery in `core/scaffold.ts`. The
 * registry owns the official template ids; core stays id-agnostic and works
 * off resolved `Template` definitions.
 */
export function create({ cwd, name, template, types }: Options): void {
	scaffold({ cwd, name, template: definitions[template], types });
}

export type TemplateMetadata = { name: TemplateType; title: string; description: string };

// The order of templates here determines the order they are displayed inside the CLI
export const templates: TemplateMetadata[] = (['minimal', 'demo', 'library', 'addon'] as const).map(
	(name) => ({
		name,
		title: definitions[name].title!,
		description: definitions[name].description!
	})
);
