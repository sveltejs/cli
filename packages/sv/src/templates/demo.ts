import { defineTemplate } from '../core/templates.ts';

export default defineTemplate({
	id: 'demo',
	extends: 'minimal',
	title: 'SvelteKit demo',
	description: 'showcase app with a word guessing game that works without JavaScript',
	devDependencies: {
		'@fontsource/fira-mono': '^5.3.0',
		'@neoconfetti/svelte': '^2.2.2'
	}
});
