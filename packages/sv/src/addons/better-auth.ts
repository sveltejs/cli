import crypto from 'node:crypto';
import { log } from '@clack/prompts';
import {
	resolveLibPrefix,
	type AstTypes,
	Walker,
	color,
	dedent,
	transforms,
	resolveCommandArray,
	createPrinter,
	type TransformFn,
	coerceVersion,
	defineDemoPage,
	defineEnv,
	isKit3,
	loadPackageJson,
	pm,
	sanitizeName
} from '@sveltejs/sv-utils';
import { type Addon, defineAddon, defineAddonOptions } from '../core/config.ts';
import type { AddonOptions } from '../core/options.ts';
import { ADDON_IDS } from './ids.ts';

type Dialect = 'mysql' | 'postgresql' | 'sqlite' | 'turso';

export type BetterAuthOptions = { demo: Array<'password' | 'github'> };

const options = defineAddonOptions<BetterAuthOptions>()
	.add('demo', {
		question: 'Which demo would you like to include?',
		type: 'multiselect',
		default: ['password'],
		options: [
			{ value: 'password', label: 'Email & Password' },
			{ value: 'github', label: 'GitHub OAuth' }
		],
		required: false
	})
	.build();

const addon: Addon<AddonOptions<BetterAuthOptions>, 'better-auth'> = defineAddon({
	id: ADDON_IDS.betterAuth,
	shortDescription: 'auth library',
	homepage: 'https://www.better-auth.com',
	options,
	setup: ({ isKit, dependencyVersion, unsupported, dependsOn, runsAfter }) => {
		if (!isKit) unsupported('Requires SvelteKit');
		if (!dependencyVersion('drizzle-orm')) dependsOn(ADDON_IDS.drizzle);

		runsAfter(ADDON_IDS.sveltekitAdapter);
		runsAfter(ADDON_IDS.tailwindcss);
		runsAfter(ADDON_IDS.experimental);
	},
	run: ({ sv, cwd, language, options, directory, dependencyVersion, file, packageManager }) => {
		const kitRange = dependencyVersion('@sveltejs/kit');
		const lib = resolveLibPrefix(kitRange);
		const kit3 = isKit3(kitRange);
		// Kit 2's `rewriteRelativeImportExtensions` rejects `.ts` on non-relative `$lib` imports (TS5097)
		const libExt = kit3 ? `.${language}` : '';
		const svelteVersion = dependencyVersion('svelte');
		const svelte5 = !!svelteVersion && coerceVersion(svelteVersion).major === 5;
		const [ts, s5] = createPrinter(language === 'ts', svelte5);

		const demoPassword = options.demo.includes('password');
		const demoGithub = options.demo.includes('github');
		const hasDemo = demoPassword || demoGithub;

		let drizzleDialect: Dialect;
		let d1 = false;

		sv.devDependency('auth', '^1.7.25');
		sv.devDependency('better-auth', '^1.7.25');

		// Read-only: extract dialect info from drizzle config without modifying it
		sv.file(
			`drizzle.config.${language}`,
			transforms.script(({ ast }) => {
				const isProp = (name: string, node: AstTypes.Property) =>
					node.key.type === 'Identifier' && node.key.name === name;

				// tsgo can't infer visitor node types from zimmerframe's distributive conditional
				Walker.walk(ast as AstTypes.Node, null, {
					Property(node) {
						if (
							isProp('dialect', node) &&
							node.value.type === 'Literal' &&
							typeof node.value.value === 'string'
						) {
							drizzleDialect = node.value.value as Dialect;
						}
						if (
							isProp('driver', node) &&
							node.value.type === 'Literal' &&
							node.value.value === 'd1-http'
						) {
							d1 = true;
						}
					}
				});

				if (!drizzleDialect) {
					throw new Error('Failed to detect DB dialect in your `drizzle.config.[js|ts]` file');
				}

				return false;
			})
		);

		sv.file('.env', generateEnv(demoGithub, false));
		sv.file('.env.example', generateEnv(demoGithub, true));

		const envNames = ['ORIGIN', 'BETTER_AUTH_SECRET'];
		if (demoGithub) envNames.push('GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET');

		const env = defineEnv({ sv, cwd, dependencyVersion });
		env.define({
			name: 'ORIGIN',
			description: 'The app origin (base URL), e.g. `http://localhost:5173`.'
		});
		env.define({
			name: 'BETTER_AUTH_SECRET',
			description:
				'Secret used to sign tokens. For production use 32 characters generated with high entropy. See [Better Auth installation](https://www.better-auth.com/docs/installation).'
		});
		if (demoGithub) {
			env.define({
				name: 'GITHUB_CLIENT_ID',
				description:
					'GitHub OAuth client ID. See [Better Auth GitHub provider](https://www.better-auth.com/docs/authentication/github).'
			});
			env.define({
				name: 'GITHUB_CLIENT_SECRET',
				description:
					'GitHub OAuth client secret. See [Better Auth GitHub provider](https://www.better-auth.com/docs/authentication/github).'
			});
		}

		sv.file(
			`${directory.lib}/server/auth.${language}`,
			transforms.script(({ ast, comments, js }) => {
				const d1FromWorkers = d1 && kit3;
				js.imports.addNamed(ast, {
					from: kit3 ? `${lib}/server/db/index${libExt}` : `${lib}/server/db`,
					imports: [d1 ? 'getDb' : 'db']
				});
				js.imports.addNamed(ast, { from: '$app/server', imports: ['getRequestEvent'] });
				js.imports.addNamed(ast, {
					from: 'better-auth/svelte-kit',
					imports: ['sveltekitCookies']
				});
				js.imports.addNamed(ast, {
					from: 'better-auth/adapters/drizzle',
					imports: ['drizzleAdapter']
				});
				js.imports.addNamed(ast, { from: 'better-auth/minimal', imports: ['betterAuth'] });
				if (d1FromWorkers) {
					js.imports.addNamed(ast, { from: 'cloudflare:workers', imports: ['env'] });
				}

				const origin = env.reference(ast, js, { name: 'ORIGIN' });
				const secret = env.reference(ast, js, { name: 'BETTER_AUTH_SECRET' });
				const githubId = demoGithub ? env.reference(ast, js, { name: 'GITHUB_CLIENT_ID' }) : '';
				const githubSecret = demoGithub
					? env.reference(ast, js, { name: 'GITHUB_CLIENT_SECRET' })
					: '';

				const dialectMap: Record<Dialect, string> = {
					mysql: 'mysql',
					postgresql: 'pg',
					sqlite: 'sqlite',
					turso: 'sqlite'
				};
				const provider = dialectMap[drizzleDialect];

				const githubProvider = demoGithub
					? `
				socialProviders: {
					github: {
						clientId: ${githubId},
						clientSecret: ${githubSecret},
					},
				},`
					: '';

				let authConfig = '';
				if (d1) {
					authConfig = dedent`
					const authConfig = {
						baseURL: ${origin},
						secret: ${secret},
						emailAndPassword: {
							enabled: true
						},${githubProvider}
						plugins: [
							sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
						],
					}${ts(' satisfies Omit<Parameters<typeof betterAuth>[0], "database">')};

					export const createAuth = (d1${ts(': D1Database')}${d1FromWorkers ? ' = env.DB' : ''}) => betterAuth({
						...authConfig,
						database: drizzleAdapter(getDb(d1), { provider: '${provider}' }),
					});

					/**
					 * DO NOT USE!
					 *
					 * This instance is used by the \`auth\` CLI for schema generation ONLY.
					 * To access \`auth\` at runtime, use \`event.locals.auth\`.
					 */
					export const auth = createAuth(null${ts('!')});`;
				} else {
					authConfig = dedent`
					export const auth = betterAuth({
						baseURL: ${origin},
						secret: ${secret},
						database: drizzleAdapter(db, { provider: '${provider}' }),
						emailAndPassword: {
							enabled: true
						},${githubProvider}
						plugins: [
							sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
						],
					});`;
				}
				js.common.appendFromString(ast, { code: authConfig, comments });
			})
		);

		const authConfigPath = `${directory.lib}/server/auth.${language}`;
		const authSchemaPath = `${directory.lib}/server/db/auth.schema.${language}`;

		sv.file(
			file.package,
			transforms.json(({ data, json }) => {
				json.packageScriptsUpsert(
					data,
					'auth:schema',
					`auth generate --config ${authConfigPath} --output ${authSchemaPath} --yes`
				);
			})
		);

		sv.file(
			`${directory.lib}/server/db/auth.schema.${language}`,
			transforms.text(({ content }) => {
				if (content) return false;
				return dedent`
					// If you see this file, you have not run the auth:schema script yet, but you should!
					export {};
				`;
			})
		);

		sv.file(
			`${directory.lib}/server/db/schema.${language}`,
			transforms.script(({ ast, js }) => {
				js.exports.addNamespace(ast, { from: './auth.schema' });
			})
		);

		sv.file(
			'src/app.d.ts',
			transforms.script(({ ast, comments, js }) => {
				if (d1)
					js.imports.addNamed(ast, {
						imports: ['createAuth'],
						from: `${lib}/server/auth${libExt}`
					});

				js.imports.addNamed(ast, {
					imports: ['User', 'Session'],
					from: 'better-auth',
					isType: true
				});

				const locals = js.kit.addGlobalAppInterface(ast, { name: 'Locals' });
				if (!locals) {
					throw new Error('Failed detecting `locals` interface in `src/app.d.ts`');
				}

				// remove the commented out placeholder since we're adding the real one
				comments.remove((c) => c.type === 'Line' && c.value.trim() === 'interface Locals {}');

				const user = locals.body.body.find((prop) =>
					js.common.hasTypeProperty(prop, { name: 'user' })
				);
				const session = locals.body.body.find((prop) =>
					js.common.hasTypeProperty(prop, { name: 'session' })
				);
				const auth = locals.body.body.find((prop) =>
					js.common.hasTypeProperty(prop, { name: 'auth' })
				);

				if (!user) {
					locals.body.body.push(js.common.createTypeProperty('user', 'User', true));
				}
				if (!session) {
					locals.body.body.push(js.common.createTypeProperty('session', 'Session', true));
				}
				if (d1 && !auth) {
					locals.body.body.push(
						js.common.createTypeProperty('auth', 'ReturnType<typeof createAuth>', false)
					);
				}
			})
		);

		const cloudflareBindings: Record<string, string> = {};
		if (d1) cloudflareBindings.DB = 'bindings.d1()';
		if (d1 || dependencyVersion('@sveltejs/adapter-cloudflare')) {
			// the worker only receives env values declared in cloudflare.config.ts
			for (const name of envNames) cloudflareBindings[name] = 'bindings.secret()';
		}

		if (Object.keys(cloudflareBindings).length > 0) {
			// cloudflare.config.ts imports from cf/config
			sv.devDependency('cf', '^1.0.0');
			pm.allowBuilds({ sv, file, cwd, packageManager, packages: ['workerd'] });

			sv.file('cloudflare.config.ts', (content) => {
				if (!content.trim()) {
					const name = sanitizeName(loadPackageJson(cwd).data.name ?? '', 'wrangler');
					const compatibilityDate = new Date().toISOString().split('T')[0];
					content = dedent`
						import { defineConfig } from 'cf/config';

						export default defineConfig({
							worker: {
								name: '${name}',
								compatibilityDate: '${compatibilityDate}'
							}
						});
					`;
				}

				return transforms.script(({ ast, js }) => {
					const { value, isFallback } = js.exports.createDefault(ast, {
						fallback: js.common.parseExpression('defineConfig({})')
					});
					if (isFallback) {
						js.imports.addNamed(ast, { from: 'cf/config', imports: ['defineConfig'] });
					}

					let config: AstTypes.Expression = value;
					if (config.type === 'TSSatisfiesExpression' || config.type === 'TSAsExpression') {
						config = config.expression;
					}
					if (config.type === 'CallExpression') {
						config = js.functions.getArgument(config, { index: 0, fallback: js.object.create({}) });
					}

					const worker =
						config.type === 'ObjectExpression'
							? js.object.property(config, { name: 'worker', fallback: js.object.create({}) })
							: undefined;
					const env =
						worker?.type === 'ObjectExpression'
							? js.object.property(worker, { name: 'env', fallback: js.object.create({}) })
							: undefined;

					if (env?.type !== 'ObjectExpression') {
						const names = Object.keys(cloudflareBindings).map((name) => color.env(name));
						log.warn(
							`Could not add the ${names.join(', ')} bindings to ${color.path('cloudflare.config.ts')}. Please add them manually.`
						);
						return false;
					}

					const missing = Object.entries(cloudflareBindings).filter(
						([name]) => !js.object.findProperty(env, { name })
					);
					if (missing.length === 0) return false;

					for (const [name, binding] of missing) {
						js.object.property(env, { name, fallback: js.common.parseExpression(binding) });
					}
					js.imports.addNamed(ast, { from: 'cf/config', imports: ['bindings'] });
				})(content);
			});
		}

		sv.file(
			`src/hooks.server.${language}`,
			transforms.script(({ ast, comments, js }) => {
				js.imports.addNamed(ast, {
					imports: ['svelteKitHandler'],
					from: 'better-auth/svelte-kit'
				});
				js.imports.addNamed(ast, {
					imports: [d1 ? 'createAuth' : 'auth'],
					from: `${lib}/server/auth${libExt}`
				});
				env.importEnv(ast, js, ['building']);

				const d1FromWorkers = d1 && kit3;

				let d1HandleSetup = '';
				if (d1FromWorkers) {
					// cloudflare:workers env is not available while prerendering
					d1HandleSetup = dedent`
					if (building) return resolve(event);

					event.locals.auth = createAuth();
					const { auth } = event.locals;\n`;
				} else if (d1) {
					d1HandleSetup = dedent`
					if (!event.platform?.env?.DB) throw new Error('D1 binding "DB" not found - are you running with wrangler?');
					event.locals.auth = createAuth(event.platform.env.DB);
					const { auth } = event.locals;\n`;
				}

				const handleContent = dedent`
				async ({ event, resolve }) => {${d1HandleSetup}
					// Fetch current session from Better Auth
					const session = await auth.api.getSession({
						headers: event.request.headers
					});
					// Make session and user available on server
					if (session) {
						event.locals.session = session.session;
						event.locals.user = session.user;
					}
					return svelteKitHandler({ event, resolve, auth, building });
				};

				export const handle = sequence(handleBetterAuth, handleSession);
			`;
				js.kit.addHooksHandle(ast, {
					language,
					newHandleName: 'handleBetterAuth',
					handleContent,
					comments,
					kitVersion: kitRange
				});
			})
		);

		if (hasDemo) {
			const demo = defineDemoPage('better-auth', language, directory.kitRoutes);
			sv.file(...demo.links);
			sv.file(...demo.layout);

			sv.file(`${demo.addonPath}/login/+page.server.${language}`, (content) => {
				if (content) {
					const filePath = `${demo.addonPath}/login/+page.server.${language}`;
					log.warn(`Existing ${color.warning(filePath)} file. Could not update.`);
					return false;
				}

				const d1AuthLine = d1 ? '\n\t\t\t\t\t\t\tconst { auth } = event.locals;\n' : '';

				const signInEmailAction = demoPassword
					? `
						signInEmail: async (event) => {${d1AuthLine}
							const formData = await event.request.formData();
							const email = parseEntry(formData.get('email'));
							const password = parseEntry(formData.get('password'));

							try {
								await auth.api.signInEmail({
									body: {
										email,
										password,
										callbackURL: '/auth/verification-success'
									}
								});
							} catch (error) {
								if (error instanceof APIError) {
									return fail(400, { message: error.message || 'Signin failed' });
								}
								return fail(500, { message: 'Unexpected error' });
							}

							return redirect(302, '/demo/better-auth');
						},
						signUpEmail: async (event) => {${d1AuthLine}
							const formData = await event.request.formData();
							const email = parseEntry(formData.get('email'));
							const password = parseEntry(formData.get('password'));
							const name = parseEntry(formData.get('name'));

							try {
								await auth.api.signUpEmail({
									body: {
										email,
										password,
										name,
										callbackURL: '/auth/verification-success'
									}
								});
							} catch (error) {
								if (error instanceof APIError) {
									return fail(400, { message: error.message || 'Registration failed' });
								}
								return fail(500, { message: 'Unexpected error' });
							}

							return redirect(302, '/demo/better-auth');
						},`
					: '';

				const signInSocialAction = demoGithub
					? `
						signInSocial: async (event) => {${d1AuthLine}
							const formData = await event.request.formData();
							const provider = parseEntry(formData.get('provider')) || 'github';
							const callbackURL = parseEntry(formData.get('callbackURL')) || '/demo/better-auth';

							const result = await auth.api.signInSocial({
								body: {
									provider: provider${ts(' as "github"')},
									callbackURL
								}
							});

							if (result.url) {
								return redirect(302, result.url);
							}
							return fail(400, { message: 'Social sign-in failed' });
						},`
					: '';

				const needsAPIError = demoPassword;

				return dedent`
					import { fail, redirect } from '@sveltejs/kit';
					${ts("import type { Actions } from './$types';")}
					${ts("import type { PageServerLoad } from './$types';")}
					${!d1 ? `import { auth } from '${lib}/server/auth${libExt}';` : ''}
					${needsAPIError ? "import { APIError } from 'better-auth/api';" : ''}

					const parseEntry = (input${ts(' : FormDataEntryValue | null')})${ts(': string')} =>
						input instanceof File ? input.name : (input ?? '');

					export const load${ts(': PageServerLoad')} = (event) => {
						if (event.locals.user) {
							return redirect(302, '/demo/better-auth');
						}
						return {};
					};

					export const actions${ts(': Actions')} = {${signInEmailAction}${signInSocialAction}
					};
				`;
			});

			sv.file(`${demo.addonPath}/login/+page.svelte`, (content) => {
				if (content) {
					const filePath = `${demo.addonPath}/login/+page.svelte`;
					log.warn(`Existing ${color.warning(filePath)} file. Could not update.`);
					return false;
				}

				const tailwind = dependencyVersion('@tailwindcss/vite') !== undefined;
				const input = tailwind
					? ' class="mt-1 px-3 py-2 bg-white border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"'
					: '';
				const btn = tailwind
					? ' class="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition"'
					: '';

				const passwordForm = demoPassword
					? `
					<form method="post" action="?/signInEmail" use:enhance>
						<label>
							Email
							<input type="email" name="email"${input} />
						</label>
						<label>
							Password
							<input type="password" name="password"${input} />
						</label>
						<label>
							Name (for registration)
							<input name="name"${input} />
						</label>
						<button${btn}>Login</button>
						<button formaction="?/signUpEmail"${btn}>Register</button>
					</form>
					${tailwind ? `<p class="text-red-500">{form?.message ?? ''}</p>` : `<p style="color: red">{form?.message ?? ''}</p>`}`
					: '';

				const separator =
					demoPassword && demoGithub
						? `\n\n\t\t\t\t\t<hr ${tailwind ? 'class="my-4"' : ''} />\n`
						: '';

				const githubForm = demoGithub
					? `
					<form method="post" action="?/signInSocial" use:enhance>
						<input type="hidden" name="provider" value="github" />
						<input type="hidden" name="callbackURL" value="/demo/better-auth" />
						<button${btn}>Sign in with GitHub</button>
					</form>`
					: '';

				return dedent`
					<script ${ts("lang='ts'")}>
						import { enhance } from '$app/forms';
						${ts("import type { ActionData } from './$types';\n")}
						${s5(`let { form }${ts(': { form: ActionData }')} = $props();`, `export let form${ts(': ActionData')};`)}
					</script>

					<h1>Login</h1>${passwordForm}${separator}${githubForm}
				`;
			});

			sv.file(`${demo.addonPath}/+page.server.${language}`, (content) => {
				if (content) {
					const filePath = `${demo.addonPath}/+page.server.${language}`;
					log.warn(`Existing ${color.warning(filePath)} file. Could not update.`);
					return false;
				}

				const d1AuthLine = d1 ? '\n\t\t\t\t\t\t\tconst { auth } = event.locals;\n' : '';
				return dedent`
					import { redirect } from '@sveltejs/kit';
					${ts("import type { Actions } from './$types';")}
					${ts("import type { PageServerLoad } from './$types';")}
					${!d1 ? `import { auth } from '${lib}/server/auth${libExt}';` : ''}

					export const load${ts(': PageServerLoad')} = (event) => {
						if (!event.locals.user) {
							return redirect(302, '/demo/better-auth/login');
						}
						return { user: event.locals.user };
					};

					export const actions${ts(': Actions')} = {
						signOut: async (event) => {${d1AuthLine}
							await auth.api.signOut({
								headers: event.request.headers
							});
							return redirect(302, '/demo/better-auth/login');
						}
					};
				`;
			});

			sv.file(`${demo.addonPath}/+page.svelte`, (content) => {
				if (content) {
					const filePath = `${demo.addonPath}/+page.svelte`;
					log.warn(`Existing ${color.warning(filePath)} file. Could not update.`);
					return false;
				}

				const tailwind = dependencyVersion('@tailwindcss/vite') !== undefined;
				const twBtnClasses =
					'class="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition"';

				return dedent`
					<script ${ts("lang='ts'")}>
						import { enhance } from '$app/forms';
						${ts("import type { PageServerData } from './$types';\n")}
						${s5(`let { data }${ts(': { data: PageServerData }')} = $props();`, `export let data${ts(': PageServerData')};`)}
					</script>

					<h1>Hi, {data.user.name}!</h1>
					<p>Your user ID is {data.user.id}.</p>
					<form method="post" action="?/signOut" use:enhance>
						<button ${tailwind ? twBtnClasses : ''}>Sign out</button>
					</form>
				`;
			});
		}
	},

	nextSteps: ({ options, packageManager }) => {
		const steps = [
			`Run ${color.command(resolveCommandArray(packageManager, 'run', ['auth:schema']))} to generate the auth schema`,
			`Run ${color.command(resolveCommandArray(packageManager, 'run', ['db:push']))} to update your database`,
			`Check ${color.env('ORIGIN')} & ${color.env('BETTER_AUTH_SECRET')} in ${color.path('.env')} and adjust it to your needs`
		];
		if (options.demo.includes('github')) {
			steps.push(
				`Set your ${color.env('GITHUB_CLIENT_ID')} and ${color.env('GITHUB_CLIENT_SECRET')} in ${color.path('.env')}`
			);
		}
		if (options.demo.length > 0) {
			steps.push(`Visit ${color.route('/demo/better-auth')} route to view the demo`);
		}

		return steps;
	}
});

export default addon;
type GenerateEnv = (demoGithub: boolean, isExample: boolean) => TransformFn;
const generateEnv: GenerateEnv = (demoGithub, isExample) =>
	transforms.text(({ content, text }) => {
		content = text.add(content, 'ORIGIN', {
			value: isExample ? `""` : `"http://localhost:5173"`,
			separator: true
		});
		content = text.add(content, 'BETTER_AUTH_SECRET', {
			value: isExample ? `""` : `"${crypto.randomUUID()}"`,
			comment: [
				'Better Auth',
				'For production use 32 characters and generated with high entropy',
				'https://www.better-auth.com/docs/installation'
			],
			separator: true
		});

		if (demoGithub) {
			content = text.add(content, 'GITHUB_CLIENT_ID', {
				value: `""`,
				comment: 'GitHub OAuth\n# https://www.better-auth.com/docs/authentication/github'
			});
			content = text.add(content, 'GITHUB_CLIENT_SECRET', { value: `""` });
		}

		return content;
	});
