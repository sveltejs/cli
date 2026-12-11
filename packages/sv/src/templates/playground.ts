import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import * as p from '@clack/prompts';
import {
	color,
	downloadJson,
	isVersionUnsupportedBelow,
	parse,
	svelte,
	svelteConfig,
	transforms,
	type AstTypes
} from '@sveltejs/sv-utils';
import { assertPrompt } from '../core/common.ts';
import { parseImportPath } from '../core/npm-registry.ts';
import { defineTemplate } from '../core/templates.ts';
import { dist_dir } from './utils.ts';

export function validatePlaygroundUrl(link: string): boolean {
	try {
		const url = new URL(link);
		if (url.hostname !== 'svelte.dev' || !url.pathname.startsWith('/playground/')) {
			return false;
		}

		const { playgroundId, hash } = parsePlaygroundUrl(link);
		return playgroundId !== undefined || hash !== undefined;
	} catch {
		// new Url() will throw if the URL is invalid
		return false;
	}
}

type PlaygroundURL = {
	playgroundId?: string;
	hash?: string;
	svelteVersion?: string;
};

export function parsePlaygroundUrl(link: string): PlaygroundURL {
	const url = new URL(link);
	const [, playgroundId] = url.pathname.match(/\/playground\/([^/]+)/) || [];
	const hash = url.hash !== '' ? url.hash.slice(1) : undefined;
	const svelteVersion = url.searchParams.get('version') || undefined;

	return { playgroundId, hash, svelteVersion };
}

export type PlaygroundData = {
	name: string;
	files: Array<{ name: string; content: string }>;
	svelteVersion?: string;
};

export async function downloadPlaygroundData({
	playgroundId,
	hash,
	svelteVersion
}: PlaygroundURL): Promise<PlaygroundData> {
	let data = [];
	// forked playgrounds have a playground_id and an optional hash.
	// usually the hash is more up to date so take the hash if present.
	if (hash) {
		data = JSON.parse(await decodeAndDecompressText(hash));
	} else {
		data = await downloadJson(`https://svelte.dev/playground/api/${playgroundId}.json`);
	}

	// saved playgrounds and playground hashes have a different structure
	// therefore we need to handle both cases.
	const files = data.components !== undefined ? data.components : data.files;
	return {
		name: data.name,
		files: files.map((file: { name: string; type: string; contents: string; source: string }) => {
			return {
				name: file.name + (file.type !== 'file' ? `.${file.type}` : ''),
				content: file.source || file.contents
			};
		}),
		svelteVersion
	};
}

// Taken from https://github.com/sveltejs/svelte.dev/blob/ba7ad256f786aa5bc67eac3a58608f3f50b59e91/apps/svelte.dev/src/routes/(authed)/playground/%5Bid%5D/gzip.js#L19-L29
async function decodeAndDecompressText(input: string) {
	const decoded = atob(input.replaceAll('-', '+').replaceAll('_', '/'));
	// putting it directly into the blob gives a corrupted file
	const u8 = new Uint8Array(decoded.length);
	for (let i = 0; i < decoded.length; i++) {
		u8[i] = decoded.charCodeAt(i);
	}
	const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
	return new Response(stream).text();
}

/**
 * @returns A Map of packages with it's name as the key, and it's version as the value.
 */
export function detectPlaygroundDependencies(files: PlaygroundData['files']): Map<string, string> {
	const nonPackagePrefixes = [
		'./', // relative imports
		'/', // absolute imports
		'$', // SvelteKit framework imports
		'#', // subpath imports from the project itself
		'node:' // Node.js built-in modules
	];

	const packages = new Map<string, string>();
	for (const file of files) {
		let ast: AstTypes.Program | undefined;
		if (file.name.endsWith('.svelte')) {
			const { ast: svelteAst } = parse.svelte(file.content);
			svelte.ensureScript(svelteAst);
			ast = svelteAst.instance.content;
		} else if (file.name.endsWith('.js') || file.name.endsWith('.ts')) {
			ast = parse.script(file.content).ast;
		}
		if (!ast) continue;

		ast.body
			.filter((node) => node.type === 'ImportDeclaration')
			.map((node) => node.source.value as string)
			.filter((importPath) => !nonPackagePrefixes.some((prefix) => importPath.startsWith(prefix)))
			.map(parseImportPath)
			// Svelte related packages already come with the created project
			.filter(
				({ packageName }) => !packageName.startsWith('@sveltejs/') && packageName !== 'svelte'
			)
			.forEach(({ packageName, tag }) => packages.set(packageName, tag));
	}
	return packages;
}

export default defineTemplate({
	id: 'playground',
	run: async ({ sv, cwd, args }) => {
		const url = String(args.url);
		const playground = await downloadPlaygroundData(parsePlaygroundUrl(url));

		const mainFile = playground.files.find((file) => file.name === 'App.svelte');
		if (!mainFile) throw new Error('Failed to find `App.svelte` entrypoint.');

		const dependencies = detectPlaygroundDependencies(playground.files);

		// `installDependencies` lets callers (CLI args, tests) skip the interactive confirm
		let installDependencies = args.installDependencies as boolean | undefined;
		if (installDependencies === undefined) {
			installDependencies = await confirmExternalDependencies(Array.from(dependencies.keys()));
		}
		if (installDependencies) {
			for (const [pkg, version] of dependencies) {
				sv.dependency(pkg, version);
			}
		}

		for (const file of playground.files) {
			for (const [pkg, version] of dependencies) {
				// if a version was specified, we'll remove it from all import paths
				if (version !== 'latest') {
					file.content = file.content.replaceAll(`${pkg}@${version}`, pkg);
				}
			}

			sv.file(path.join('src', 'lib', 'playground', file.name), () => file.content);
		}

		sv.file('src/lib/PlaygroundLayout.svelte', () => {
			const manifest = path.join(dist_dir, 'templates', 'playground', 'files.json');
			const layout = (
				JSON.parse(fs.readFileSync(manifest, 'utf-8')) as Array<{ name: string; contents: string }>
			).find((file) => file.name === 'PlaygroundLayout.svelte')!.contents;

			return layout.replaceAll('$sv-title-$sv', playground.name).replaceAll('$sv-url-$sv', url);
		});

		// add app import to +page.svelte
		sv.file(
			'src/routes/+page.svelte',
			transforms.svelteScript({ language: 'js' }, ({ ast, js, svelte }) => {
				js.imports.addDefault(ast.instance.content, {
					as: 'App',
					from: `#lib/playground/${mainFile.name}`
				});
				js.imports.addDefault(ast.instance.content, {
					as: 'PlaygroundLayout',
					from: '#lib/PlaygroundLayout.svelte'
				});
				svelte.addFragment(
					ast,
					`<PlaygroundLayout>
		<App />
	</PlaygroundLayout>`
				);
			})
		);

		let experimentalAsyncNeeded = true;
		const addExperimentalAsync = () => {
			// `compilerOptions` is a svelte-level option, so it goes on `config` regardless of whether
			// the config lives in `svelte.config.js` or inside `sveltekit()` in `vite.config.js`.
			svelteConfig.edit({ sv, cwd }, ({ override }) => {
				override({ compilerOptions: { experimental: { async: true } } });
			});
		};

		// we want to change the svelte version, even if the user decided
		// to not install external dependencies
		if (playground.svelteVersion) {
			// from https://github.com/sveltejs/svelte.dev/blob/ba7ad256f786aa5bc67eac3a58608f3f50b59e91/packages/repl/src/lib/workers/npm.ts#L14
			const pkgPrNewRegex = /^(pr|commit|branch)-(.+)/;
			const match = pkgPrNewRegex.exec(playground.svelteVersion);
			const version = match
				? `https://pkg.pr.new/svelte@${match[2]}`
				: `${playground.svelteVersion}`;

			sv.file(
				'package.json',
				transforms.json(({ data }) => {
					data.devDependencies['svelte'] = version;
				})
			);

			// if the version is a "pkg.pr.new" version, we don't need to check for support, we will use the fallback
			if (!version.includes('pkg.pr.new')) {
				const unsupported = isVersionUnsupportedBelow(version, '5.36');
				if (unsupported) experimentalAsyncNeeded = false;
			}
		}

		if (experimentalAsyncNeeded) addExperimentalAsync();
	}
});

async function confirmExternalDependencies(dependencies: string[]): Promise<boolean> {
	if (dependencies.length === 0) return false;

	const dependencyList = dependencies.map(color.warning).join(', ');
	p.log.warn(
		`The following external dependencies were found in the playground:\n\n${dependencyList}`
	);

	const message = 'Do you want to install these external dependencies?';
	assertPrompt(message, 'Rerun interactively to choose whether to install them.');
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
