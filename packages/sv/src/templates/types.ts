export const publicTemplateTypes = ['minimal', 'demo', 'library', 'addon'] as const;
export type TemplateType = (typeof publicTemplateTypes)[number] | 'svelte';
export type LanguageType = 'typescript' | 'checkjs' | 'none';

// can be removed when tests a split per template
export const testedTemplates: readonly TemplateType[] = ['minimal', 'demo', 'library', 'svelte'];

/** A template file as bundled in the template's `files.json` manifest. */
export type File = {
	name: string;
	contents: string;
};
