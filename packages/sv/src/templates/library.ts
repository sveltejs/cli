import { dedent, resolveCommandArray, transforms } from '@sveltejs/sv-utils';
import { defineTemplate } from '../core/templates.ts';

export default defineTemplate({
	id: 'library',
	extends: 'minimal',
	title: 'Svelte library',
	description: 'setup with svelte-package to help correctly package your library',
	devDependencies: {
		typescript: '^6.0.3',
		'@sveltejs/package': '^3.0.2',
		publint: '^0.3.25'
	},
	run: ({ sv, packageManager, language }) => {
		sv.file('.gitignore', (content) => content.replace('/build', '/build\n/dist'));
		sv.file(`src/lib/index.${language}`, () => '// Reexport your entry components here\n');
		sv.file(
			'src/routes/+page.svelte',
			() => dedent`
<h1>Welcome to your library project</h1>
<p>Create your package using @sveltejs/package and preview/showcase your work with SvelteKit</p>
<p>Visit <a href="https://svelte.dev/docs/kit">svelte.dev/docs/kit</a> to read the documentation</p>`
		);

		sv.file(
			'package.json',
			transforms.json(({ data }) => {
				delete data.private;

				data.keywords ??= [];
				if (!data.keywords.includes('svelte')) data.keywords.unshift('svelte');

				data.files = ['dist', '!dist/**/*.test.*', '!dist/**/*.spec.*'];
				data.types = './dist/index.d.ts';
				data.svelte = './dist/index.js';
				data.exports = {
					'.': {
						types: './dist/index.d.ts',
						svelte: './dist/index.js'
					}
				};

				data.peerDependencies ??= {};
				data.peerDependencies['svelte'] ??= '^5.0.0';

				const prepack = resolveCommandArray(packageManager ?? 'npm', 'run', ['prepack']).join(' ');
				data.scripts ??= {};
				data.scripts.build = `vite build && ${prepack}`;
				data.scripts.prepack = 'svelte-kit sync && svelte-package && publint';
			})
		);
	}
});
