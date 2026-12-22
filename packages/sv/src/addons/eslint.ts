import { log } from '@clack/prompts';
import {
	type AstTypes,
	isRangeWithin,
	type Package,
	svelteConfig,
	transforms
} from '@sveltejs/sv-utils';
import { readCatalog } from '../core/catalogs.ts';
import { defineAddon } from '../core/config.ts';
import { findWorkspaceRoot, readWorkspaceDependencies } from '../core/workspace.ts';
import {
	addEslintConfigPrettier,
	addToTypeConfigInclude,
	addToTypeConfigType,
	ESLINT_VERSION,
	getNodeTypesVersion
} from './common.ts';
import { ADDON_IDS } from './ids.ts';

export default defineAddon({
	id: ADDON_IDS.eslint,
	name: 'ESLint',
	shortDescription: 'linter',
	homepage: 'https://eslint.org',
	options: {},
	run: ({ sv, language, dependencyVersion, file, cwd, packageManager }) => {
		const typescript = language === 'ts';
		const kitVersion = dependencyVersion('@sveltejs/kit');
		const prettierInstalled = Boolean(dependencyVersion('prettier'));
		// Only wire up `svelteConfig` when there's a separate `svelte.config.{js,ts}` file to import.
		// When the config lives in `vite.config.js` instead, there's nothing importable here:
		// `svelte-eslint-parser` falls back to its defaults when `svelteConfig` is omitted, and the
		// docs warn against feeding it the vite-extracted config (non-serializable props like the
		// `runes` function break eslint's `--cache`).
		const configLocation = svelteConfig.find(cwd);
		const svelteConfigFile = configLocation?.kind === 'svelte' ? configLocation.path : undefined;

		sv.devDependency('eslint', ESLINT_VERSION);
		sv.devDependency('eslint-plugin-svelte', '^3.24.1');
		sv.devDependency('globals', '^17.15.0');
		sv.devDependency('@eslint/js', '^10.0.1');

		// the `eslint.config.js` imports `node:path`
		sv.devDependency('@types/node', getNodeTypesVersion());
		addToTypeConfigType({ sv, cwd, language, entry: 'node' });
		// typed linting must resolve a file via the tsconfig OR `allowDefaultProject`, never both
		const configInTsconfigProject = addToTypeConfigInclude({
			sv,
			cwd,
			language,
			kitVersion,
			entry: 'eslint.config.js'
		});

		if (svelteConfigFile) {
			addToTypeConfigInclude({
				sv,
				cwd,
				language,
				kitVersion,
				entry: svelteConfigFile
			});
		}

		if (typescript) sv.devDependency('typescript-eslint', '^8.76.0');

		if (prettierInstalled) sv.devDependency('eslint-config-prettier', '^10.2.0');

		sv.file(
			file.package,
			transforms.json<Package>(({ data, json }) => {
				json.packageScriptsUpsert(data, 'lint', 'eslint .');

				// Until typescript-eslint supports TS 7, give it the TS 6 API while keeping
				// `tsc` and `svelte-check` on the native compiler (typescript-eslint#10940).
				if (
					!typescript ||
					data.devDependencies?.['@typescript/native'] ||
					data.dependencies?.['@typescript/native']
				) {
					return;
				}

				const root = findWorkspaceRoot(cwd, packageManager);
				let range = readWorkspaceDependencies(cwd, root).typescript;
				if (!range) return;
				if (range.startsWith('catalog:')) {
					range = readCatalog(cwd, root, packageManager).get('typescript', range).range;
				}
				if (!isRangeWithin(range, '^7.0.0')) return;

				if (packageManager === 'npm' && root !== cwd) {
					const rootRange = readWorkspaceDependencies(root, root).typescript;
					if (rootRange && isRangeWithin(rootRange, '^7.0.0')) {
						log.warn(
							'npm may hoist ESLint helpers to the workspace root where they load TypeScript 7. ' +
								'If lint fails in ts-api-utils, run npm install --install-strategy=nested at the workspace root with a fresh lockfile and node_modules.'
						);
					}
				}

				// Keep inherited and catalog dependencies local to this package.
				const deps = data.dependencies?.typescript
					? data.dependencies
					: (data.devDependencies ??= {});
				deps.typescript = 'npm:@typescript/typescript6@^6.0.2';
				const add = deps === data.dependencies ? sv.dependency : sv.devDependency;
				add('@typescript/native', `npm:typescript@${range}`);

				const scripts = data.scripts ?? {};
				for (const [name, script] of Object.entries(scripts)) {
					scripts[name] = script.replace(/[^;&|]+/g, addTsgoFlag);
				}
			})
		);

		sv.file(
			'eslint.config.js',
			transforms.script(({ ast, comments, js }) => {
				const eslintConfigs: Array<AstTypes.Expression | AstTypes.SpreadElement> = [];
				if (svelteConfigFile) {
					js.imports.addDefault(ast, { from: `./${svelteConfigFile}`, as: 'svelteConfig' });
				}
				const gitIgnorePathStatement = js.common.parseStatement(
					"\nconst gitignorePath = path.resolve(import.meta.dirname, '.gitignore');"
				);
				js.common.appendStatement(ast, { statement: gitIgnorePathStatement });

				const ignoresConfig = js.common.parseExpression('includeIgnoreFile(gitignorePath)');
				eslintConfigs.push(ignoresConfig);

				const jsConfig = js.common.parseExpression('js.configs.recommended');
				eslintConfigs.push(jsConfig);

				if (typescript) {
					const tsConfig = js.common.parseExpression('ts.configs.recommendedTypeChecked');
					eslintConfigs.push(tsConfig);
				}

				const svelteConfig = js.common.parseExpression('svelte.configs.recommended');
				eslintConfigs.push(svelteConfig);

				const globalsBrowser = js.common.createSpread(js.common.parseExpression('globals.browser'));
				const globalsNode = js.common.createSpread(js.common.parseExpression('globals.node'));
				const globalsObjLiteral = js.object.create({});
				globalsObjLiteral.properties = [globalsBrowser, globalsNode];
				const rules = js.object.create({ '"no-undef"': 'off' });

				if (rules.properties[0].type !== 'Property') {
					throw new Error('rules.properties[0].type !== "Property"');
				}
				comments.add(rules.properties[0].key, {
					type: 'Line',
					value:
						' typescript-eslint strongly recommend that you do not use the no-undef lint rule on TypeScript projects.'
				});
				comments.add(rules.properties[0].key, {
					type: 'Line',
					value:
						' see: https://typescript-eslint.io/troubleshooting/faqs/eslint/#i-get-errors-from-the-no-undef-rule-about-global-variables-not-being-defined-even-though-there-are-no-typescript-errors'
				});

				const tsOptions = configInTsconfigProject
					? { projectService: true }
					: { projectService: { allowDefaultProject: ['*.js'] } };
				const globalsConfig = js.object.create({
					languageOptions: {
						parserOptions: typescript ? tsOptions : undefined,
						globals: globalsObjLiteral
					},
					rules: typescript ? rules : undefined
				});

				eslintConfigs.push(globalsConfig);

				const svelteConfigProp = svelteConfigFile
					? { svelteConfig: js.variables.createIdentifier('svelteConfig') }
					: {};
				if (typescript) {
					const svelteTSParserConfig = js.object.create({
						files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
						languageOptions: {
							parserOptions: {
								...tsOptions,
								extraFileExtensions: ['.svelte'],
								parser: js.variables.createIdentifier('ts.parser'),
								...svelteConfigProp
							}
						}
					});
					eslintConfigs.push(svelteTSParserConfig);
				} else {
					const svelteTSParserConfig = js.object.create({
						files: ['**/*.svelte', '**/*.svelte.js'],
						languageOptions: {
							parserOptions: {
								...svelteConfigProp
							}
						}
					});
					eslintConfigs.push(svelteTSParserConfig);
				}

				const rulesOverride = js.object.create({
					rules: {}
				});
				eslintConfigs.push(rulesOverride);

				if (rulesOverride.properties[0].type !== 'Property') {
					throw new Error('rulesOverride.properties[0].type !== "Property"');
				}
				comments.add(rulesOverride.properties[0].key, {
					type: 'Line',
					value: ' Override or add rule settings here, such as:'
				});
				comments.add(rulesOverride.properties[0].key, {
					type: 'Line',
					value: " 'svelte/button-has-type': 'error'"
				});

				const exportExpression = js.functions.createCall({ name: 'defineConfig', args: [] });
				if (typescript) {
					exportExpression.arguments.push(...eslintConfigs);
				} else {
					const eslintArray = js.array.create();
					eslintConfigs.map((x) => js.array.append(eslintArray, x));
					exportExpression.arguments.push(eslintArray);
				}
				const { value: defaultExport } = js.exports.createDefault(ast, {
					fallback: exportExpression
				});
				// if it's not the config we created, then we'll leave it alone and exit out
				if (defaultExport !== exportExpression) {
					log.warn('An eslint config is already defined. Skipping initialization.');
					return false;
				}

				if (typescript) js.imports.addDefault(ast, { from: 'typescript-eslint', as: 'ts' });
				js.imports.addDefault(ast, { from: 'globals', as: 'globals' });
				js.imports.addNamed(ast, { from: 'eslint/config', imports: ['defineConfig'] });
				js.imports.addDefault(ast, { from: 'eslint-plugin-svelte', as: 'svelte' });
				js.imports.addDefault(ast, { from: '@eslint/js', as: 'js' });
				js.imports.addNamed(ast, {
					from: 'eslint/config',
					imports: ['includeIgnoreFile']
				});
				js.imports.addDefault(ast, { from: 'node:path', as: 'path' });
			})
		);

		sv.file(
			'.vscode/extensions.json',
			transforms.json(({ data, json }) => {
				json.arrayUpsert(data, 'recommendations', 'dbaeumer.vscode-eslint');
			})
		);

		if (prettierInstalled) {
			sv.file('eslint.config.js', addEslintConfigPrettier);
		}
	}
});

function addTsgoFlag(command: string): string {
	const flag = command.includes('--tsgo') || command.includes('--no-tsconfig') ? '' : ' --tsgo';
	const npm = /^\s*(?:\w+=\S+\s+)*npm exec(?=\s)/.exec(command);
	if (npm) {
		// npm accepts switches on either side of the executable up to `--`.
		const switches =
			/^(?:\s+(?:-[ys]|--(?:yes|no|silent|offline|prefer-offline|no-install)(?:=(?:true|false))?|--loglevel(?:=|\s+)\w+)(?=\s|$))*/;
		const prefix = npm[0] + switches.exec(command.slice(npm[0].length))![0];
		const binary = /^(\s+--)?\s+svelte-check(?=\s|$)/.exec(command.slice(prefix.length));
		if (!binary) return command;
		const args = command.slice(prefix.length + binary[0].length);
		if (binary[1]) return `${prefix}${binary[0]}${flag}${args}`;

		// Move the separator before the binary, keeping npm's own options in front.
		const separator = /\s+--(?=\s|$)/.exec(args);
		// npm workspace selectors run in other packages that may not use these aliases.
		if (/\s(?:--workspaces?|-ws?)(?=[=\s]|$)/.test(args.slice(0, separator?.index))) return command;
		const options = separator ? args.slice(0, separator.index) : switches.exec(args)![0];
		const forwarded = args.slice(options.length + (separator?.[0].length ?? 0));
		return `${prefix}${options} -- svelte-check${flag}${forwarded}`;
	}
	// Match direct calls and package manager wrappers, not arguments like `echo svelte-check`.
	return command.replace(
		/^\s*(?:\w+=\S+\s+)*(?:(?:pnpm exec|pnpm|npx|yarn|bunx)\s+(?:--\s+)?)?svelte-check(?=\s|$)/,
		`$&${flag}`
	);
}
