import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
	color,
	dedent,
	type TransformFn,
	transforms,
	resolveCommandArray,
	createPrinter,
	svelteConfig,
	defineEnv,
	isKit3,
	isRangeWithin,
	pm
} from '@sveltejs/sv-utils';
import { type Addon, defineAddon, defineAddonOptions } from '../core/config.ts';
import type { AddonOptions, OptionValues } from '../core/options.ts';
import {
	addToTypeConfigInclude,
	addToTypeConfigType,
	cloudflareAdapterVersion,
	declareCloudflareBindings,
	getNodeTypesVersion
} from './common.ts';
import { ADDON_IDS } from './ids.ts';

type Database = 'mysql' | 'postgresql' | 'sqlite' | 'd1';
const PORTS: Record<Database, string> = {
	mysql: '3306',
	postgresql: '5432',
	sqlite: '',
	d1: ''
};

export type DrizzleOptions = {
	database: Database;
	postgresql: 'postgres.js' | 'neon';
	mysql: 'mysql2' | 'planetscale';
	sqlite: 'node-sqlite' | 'better-sqlite3' | 'libsql' | 'turso';
	docker: boolean;
};

const options = defineAddonOptions<DrizzleOptions>()
	.add('database', {
		question: 'Which database would you like to use?',
		type: 'select',
		default: 'sqlite',
		options: [
			{ value: 'postgresql', label: 'PostgreSQL' },
			{ value: 'mysql', label: 'MySQL' },
			{ value: 'sqlite', label: 'SQLite' },
			{ value: 'd1', label: 'Cloudflare D1' }
		]
	})
	.add('postgresql', {
		question: 'Which PostgreSQL client would you like to use?',
		type: 'select',
		group: 'client',
		default: 'postgres.js',
		options: [
			{ value: 'postgres.js', label: 'Postgres.JS', hint: 'recommended for most users' },
			{ value: 'neon', label: 'Neon', hint: 'popular hosted platform' }
		],
		condition: ({ database }) => database === 'postgresql'
	})
	.add('mysql', {
		question: 'Which MySQL client would you like to use?',
		type: 'select',
		group: 'client',
		default: 'mysql2',
		options: [
			{ value: 'mysql2', hint: 'recommended for most users' },
			{ value: 'planetscale', label: 'PlanetScale', hint: 'popular hosted platform' }
		],
		condition: ({ database }) => database === 'mysql'
	})
	.add('sqlite', {
		question: 'Which SQLite client would you like to use?',
		type: 'select',
		group: 'client',
		default: 'libsql',
		options: [
			{ value: 'node-sqlite', label: 'node:sqlite', hint: 'built-in to Node.js and Deno' },
			{ value: 'better-sqlite3', hint: 'for server environments' },
			{ value: 'libsql', label: 'libSQL', hint: 'for serverless environments' },
			{ value: 'turso', label: 'Turso', hint: 'popular hosted platform' }
		],
		condition: ({ database }) => database === 'sqlite'
	})
	.add('docker', {
		question: 'Do you want to run the database locally with docker-compose?',
		default: false,
		type: 'boolean',
		condition: ({ database, mysql, postgresql }) =>
			(database === 'mysql' && mysql === 'mysql2') ||
			(database === 'postgresql' && postgresql === 'postgres.js')
	})
	.build();

const addon: Addon<AddonOptions<DrizzleOptions>, 'drizzle'> = defineAddon({
	id: ADDON_IDS.drizzle,
	shortDescription: 'database orm',
	homepage: 'https://orm.drizzle.team',
	options,
	setup: ({ isKit, unsupported, runsAfter }) => {
		runsAfter(ADDON_IDS.prettier);
		runsAfter(ADDON_IDS.sveltekitAdapter);
		runsAfter(ADDON_IDS.experimental);

		if (!isKit) return unsupported('Requires SvelteKit');
	},
	run: (workspace) => {
		const {
			sv,
			language,
			options,
			directory,
			dependencyVersion,
			cwd,
			cancel,
			file,
			packageManager
		} = workspace;
		const [ts] = createPrinter(language === 'ts');
		const baseDBPath = path.resolve(cwd, directory.lib, 'server', 'db');
		const paths = {
			'drizzle config': path.resolve(cwd, `drizzle.config.${language}`),
			'database schema': path.resolve(baseDBPath, `schema.${language}`),
			database: path.resolve(baseDBPath, `index.${language}`)
		};

		for (const [fileType, filePath] of Object.entries(paths)) {
			if (fs.existsSync(filePath)) {
				return cancel(`Preexisting ${fileType} file at '${filePath}'`);
			}
		}
		sv.devDependency('drizzle-orm', '^0.45.4');
		sv.devDependency('drizzle-kit', '^0.31.11');

		// the `drizzle.config.${language}` reads `process.env` (and may use `node:sqlite`)
		sv.devDependency('@types/node', getNodeTypesVersion());
		addToTypeConfigType({ sv, cwd, language, entry: 'node' });

		// MySQL
		if (options.mysql === 'mysql2') sv.devDependency('mysql2', '^3.26.0');
		if (options.mysql === 'planetscale') sv.devDependency('@planetscale/database', '^2.0.0');

		// PostgreSQL
		if (options.postgresql === 'neon') sv.devDependency('@neondatabase/serverless', '^1.2.1');
		if (options.postgresql === 'postgres.js') sv.devDependency('postgres', '^4.1.1');

		// SQLite
		if (options.sqlite === 'better-sqlite3') {
			// not a devDependency due to bundling issues
			sv.dependency('better-sqlite3', '^13.2.0');
			sv.devDependency('@types/better-sqlite3', '^9.6.0');
		}

		if (options.sqlite === 'libsql' || options.sqlite === 'turso')
			sv.devDependency('@libsql/client', '^0.18.0');

		pm.allowBuilds({ sv, file, cwd, packageManager, packages: ['esbuild'] });

		sv.file('.env', generateEnv(options, false));
		sv.file('.env.example', generateEnv(options, true));

		if (options.docker && (options.mysql === 'mysql2' || options.postgresql === 'postgres.js')) {
			const composeFileOptions = [
				// First item has higher priority
				'compose.yaml', // canonical name
				'compose.yml',
				'docker-compose.yaml', // for backward compatibility
				'docker-compose.yml' // for backward compatibility
			];

			const composeFile =
				composeFileOptions.find((option) => fs.existsSync(path.resolve(cwd, option))) ??
				'compose.yaml';

			sv.file(composeFile, (content) => {
				// `transforms.yaml` not implemented. Therefore, abort if file exist.
				if (content.length > 0) return false;

				const imageName = options.database === 'mysql' ? 'mysql' : 'postgres';
				const port = PORTS[options.database];

				const USER = 'root';
				const PASSWORD = 'mysecretpassword';
				const DB_NAME = 'local';

				let dbSpecificContent = '';
				if (options.mysql === 'mysql2') {
					dbSpecificContent = `
                      MYSQL_ROOT_PASSWORD: ${PASSWORD}
                      MYSQL_DATABASE: ${DB_NAME}
                    volumes:
                      - mysqldata:/var/lib/mysql
                volumes:
                  mysqldata:
                `;
				}
				if (options.postgresql === 'postgres.js') {
					dbSpecificContent = `
                      POSTGRES_USER: ${USER}
                      POSTGRES_PASSWORD: ${PASSWORD}
                      POSTGRES_DB: ${DB_NAME}
                    volumes:
                      - pgdata:/var/lib/postgresql
                volumes:
                  pgdata:
                `;
				}

				return dedent`
                services:
                  db:
                    image: ${imageName}
                    restart: always
                    ports:
                      - ${port}:${port}
                    environment: ${dbSpecificContent}
                `;
			});
		}

		sv.file(
			file.package,
			transforms.json(({ data, json }) => {
				if (options.docker) json.packageScriptsUpsert(data, 'db:start', 'docker compose up');
				json.packageScriptsUpsert(data, 'db:push', 'drizzle-kit push');
				json.packageScriptsUpsert(data, 'db:generate', 'drizzle-kit generate');
				json.packageScriptsUpsert(data, 'db:migrate', 'drizzle-kit migrate');
				json.packageScriptsUpsert(data, 'db:studio', 'drizzle-kit studio');
			})
		);

		const hasPrettier = Boolean(dependencyVersion('prettier'));
		if (hasPrettier) {
			sv.file(
				'.prettierignore',
				transforms.text(({ content, text }) => text.add(content, '/drizzle/'))
			);
		}

		if (options.database === 'sqlite') {
			sv.file(
				file.gitignore,
				transforms.text(({ content, text }) => {
					if (content.length === 0) return false;
					return text.add(content, '*.db', { comment: 'SQLite' });
				})
			);
		}

		sv.file(
			paths['drizzle config'],
			transforms.script(({ ast, js }) => {
				const d1 = options.database === 'd1';
				const turso = options.sqlite === 'turso';

				js.imports.addNamed(ast, {
					from: 'drizzle-kit',
					imports: { defineConfig: 'defineConfig' }
				});

				if (d1) {
					ast.body.push(
						js.common.parseStatement(
							"if (!process.env.CLOUDFLARE_ACCOUNT_ID) throw new Error('CLOUDFLARE_ACCOUNT_ID is not set');"
						),
						js.common.parseStatement(
							"if (!process.env.CLOUDFLARE_DATABASE_ID) throw new Error('CLOUDFLARE_DATABASE_ID is not set');"
						),
						js.common.parseStatement(
							"if (!process.env.CLOUDFLARE_D1_TOKEN) throw new Error('CLOUDFLARE_D1_TOKEN is not set');"
						)
					);
				} else {
					ast.body.push(
						js.common.parseStatement(
							"if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');"
						)
					);
				}

				const getDialect = (): string => {
					if (d1) return 'sqlite';
					if (turso) return 'turso';
					return options.database;
				};

				const getCredentials = (): string => {
					const creds: string[] = [];
					if (d1) {
						creds.push('accountId: process.env.CLOUDFLARE_ACCOUNT_ID,');
						creds.push('databaseId: process.env.CLOUDFLARE_DATABASE_ID,');
						creds.push('token: process.env.CLOUDFLARE_D1_TOKEN,');
					}
					if (turso) creds.push('authToken: process.env.DATABASE_AUTH_TOKEN,');
					if (!d1) creds.push('url: process.env.DATABASE_URL,');

					return creds.join('\n');
				};

				js.exports.createDefault(ast, {
					fallback: js.common.parseExpression(`
					defineConfig({
						schema: "./${directory.lib}/server/db/schema.${language}",
						dialect: "${getDialect()}",
						${d1 ? "driver: 'd1-http'," : ''}
						dbCredentials: {
							${getCredentials()}
						},
						verbose: true,
						strict: true
					})
				`)
				});
			})
		);

		// kit 3 dropped the `typescript.config` hook's `include` (and deprecates the hook itself),
		// so the project's own ts/jsconfig has to cover the drizzle config
		const kitVersion = dependencyVersion('@sveltejs/kit');
		const adapterVersion = cloudflareAdapterVersion(workspace);
		if (isKit3(kitVersion)) {
			addToTypeConfigInclude({
				sv,
				cwd,
				language,
				kitVersion,
				entry: `drizzle.config.${language}`
			});
		} else {
			// prior to kit 3
			svelteConfig.edit({ sv, cwd }, ({ override, js }) => {
				override({
					typescript: {
						config: js.common.parseExpression(
							`(config) => { config.include.push('../drizzle.config.${language}')}`
						)
					}
				});
			});
		}

		sv.file(
			paths['database schema'],
			transforms.script(({ ast, js }) => {
				let taskSchemaExpression;
				if (options.database === 'sqlite' || options.database === 'd1') {
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/sqlite-core',
						imports: ['integer', 'sqliteTable', 'text']
					});

					taskSchemaExpression = js.common.parseExpression(`sqliteTable('task', {
				id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
				title: text('title').notNull(),
				priority: integer('priority').notNull().default(1)
			})`);
				}
				if (options.database === 'mysql') {
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/mysql-core',
						imports: ['mysqlTable', 'serial', 'int', 'text']
					});

					taskSchemaExpression = js.common.parseExpression(`mysqlTable('task', {
				id: serial('id').primaryKey(),
				title: text('title').notNull(),
				priority: int('priority').notNull().default(1)
			})`);
				}
				if (options.database === 'postgresql') {
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/pg-core',
						imports: ['pgTable', 'serial', 'integer', 'text']
					});

					taskSchemaExpression = js.common.parseExpression(`pgTable('task', {
				id: serial('id').primaryKey(),
				title: text('title').notNull(),
				priority: integer('priority').notNull().default(1)
			})`);
				}

				if (!taskSchemaExpression) throw new Error('unreachable state...');
				const taskIdentifier = js.variables.declaration(ast, {
					kind: 'const',
					name: 'task',
					value: taskSchemaExpression
				});
				js.exports.createNamed(ast, {
					name: 'task',
					fallback: taskIdentifier
				});
			})
		);

		const env = defineEnv({ sv, cwd, dependencyVersion });
		if (options.database !== 'd1') {
			env.define({ name: 'DATABASE_URL', description: 'The database connection string.' });
			if (options.sqlite === 'turso') {
				env.define({
					name: 'DATABASE_AUTH_TOKEN',
					description: 'Auth token for the [Turso](https://turso.tech) database.'
				});
			}
		}

		// the `env.DB` default for `getDb` requires `DB` to be a D1 database binding —
		// an existing differently-typed `DB` binding is reported as a conflict instead
		const dbBinding =
			options.database === 'd1' && adapterVersion
				? declareCloudflareBindings(workspace, { bindings: { DB: 'bindings.d1()' } }).DB === true
				: false;

		// when drizzle adds the first worker binding, `svelte-kit sync` generates the worker
		// types in `.cloudflare/types` — only the adapter add-on adds that directory to the
		// project's ts/jsconfig, so manually configured apps (adapter set up in Vite by hand)
		// need it covered here too. `addToTypeConfigInclude` skips duplicate entries.
		if (
			options.database === 'd1' &&
			isKit3(kitVersion) &&
			adapterVersion &&
			isRangeWithin(adapterVersion, '>=10.0.0')
		) {
			addToTypeConfigInclude({
				sv,
				cwd,
				language,
				kitVersion,
				entry: '.cloudflare/types'
			});
		}

		sv.file(
			paths.database,
			transforms.script(({ ast, js }) => {
				if (options.database === 'd1') {
					js.imports.addNamespace(ast, { from: './schema', as: 'schema' });
					js.imports.addNamed(ast, { from: 'drizzle-orm/d1', imports: ['drizzle'] });

					const workerEnv =
						isKit3(kitVersion) &&
						adapterVersion &&
						isRangeWithin(adapterVersion, '>=10.0.0') &&
						dbBinding;
					if (workerEnv) {
						// `cloudflare:workers`'s `env` only resolves inside workerd (kit 3)
						js.imports.addNamed(ast, { from: 'cloudflare:workers', imports: ['env'] });
						ast.body.push(
							js.common.parseStatement(
								`export const getDb = (d1${ts(': D1Database')} = env.DB) => drizzle(d1, { schema });`
							)
						);
					} else {
						ast.body.push(
							js.common.parseStatement(
								`export const getDb = (d1${ts(': D1Database')}) => drizzle(d1, { schema });`
							)
						);
					}

					return;
				}

				const dbUrl = env.reference(ast, js, { name: 'DATABASE_URL' });
				js.imports.addNamespace(ast, { from: './schema', as: 'schema' });

				ast.body.push(
					js.common.parseStatement(`if (!${dbUrl}) throw new Error('DATABASE_URL is not set');`)
				);

				let clientExpression;
				// SQLite
				if (options.sqlite === 'better-sqlite3') {
					js.imports.addDefault(ast, { from: 'better-sqlite3', as: 'Database' });
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/better-sqlite3',
						imports: ['drizzle']
					});

					clientExpression = js.common.parseExpression(`new Database(${dbUrl})`);
				}
				if (options.sqlite === 'libsql' || options.sqlite === 'turso') {
					js.imports.addNamed(ast, {
						from: '@libsql/client',
						imports: ['createClient']
					});
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/libsql',
						imports: ['drizzle']
					});

					if (options.sqlite === 'turso') {
						const dbToken = env.reference(ast, js, { name: 'DATABASE_AUTH_TOKEN' });
						ast.body.push(
							js.common.parseStatement(
								`if (!${dbToken}) throw new Error('DATABASE_AUTH_TOKEN is not set');`
							)
						);
						clientExpression = js.common.parseExpression(
							`createClient({ url: ${dbUrl}, authToken: ${dbToken} })`
						);
					} else {
						clientExpression = js.common.parseExpression(`createClient({ url: ${dbUrl} })`);
					}
				}
				if (options.sqlite === 'node-sqlite') {
					js.imports.addNamed(ast, { from: 'node:sqlite', imports: ['DatabaseSync'] });
					js.imports.addNamed(ast, { from: 'drizzle-orm/node-sqlite', imports: ['drizzle'] });

					clientExpression = js.common.parseExpression(`new DatabaseSync(${dbUrl})`);
				}
				// MySQL
				if (options.mysql === 'mysql2' || options.mysql === 'planetscale') {
					js.imports.addDefault(ast, { from: 'mysql2/promise', as: 'mysql' });
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/mysql2',
						imports: ['drizzle']
					});

					clientExpression = js.common.parseExpression(`mysql.createPool(${dbUrl})`);
				}
				// PostgreSQL
				if (options.postgresql === 'neon') {
					js.imports.addNamed(ast, {
						from: '@neondatabase/serverless',
						imports: ['neon']
					});
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/neon-http',
						imports: ['drizzle']
					});

					clientExpression = js.common.parseExpression(`neon(${dbUrl})`);
				}
				if (options.postgresql === 'postgres.js') {
					js.imports.addDefault(ast, { from: 'postgres', as: 'postgres' });
					js.imports.addNamed(ast, {
						from: 'drizzle-orm/postgres-js',
						imports: ['drizzle']
					});

					clientExpression = js.common.parseExpression(`postgres(${dbUrl})`);
				}

				if (!clientExpression) throw new Error('unreachable state...');
				ast.body.push(
					js.variables.declaration(ast, {
						kind: 'const',
						name: 'client',
						value: clientExpression
					})
				);

				// create drizzle function call
				const drizzleCall = js.functions.createCall({
					name: 'drizzle',
					args: ['client'],
					useIdentifiers: true
				});

				// add schema to support `db.query`
				const paramObject = js.object.create({
					schema: js.variables.createIdentifier('schema')
				});
				if (options.database === 'mysql') {
					const mode = options.mysql === 'planetscale' ? 'planetscale' : 'default';
					js.object.property(paramObject, {
						name: 'mode',
						fallback: js.common.createLiteral(mode)
					});
				}
				drizzleCall.arguments.push(paramObject);

				// create `db` export
				const db = js.variables.declaration(ast, {
					kind: 'const',
					name: 'db',
					value: drizzleCall
				});
				js.exports.createNamed(ast, {
					name: 'db',
					fallback: db
				});
			})
		);
	},

	nextSteps: ({ options, packageManager, dependencyVersion, cwd }) => {
		const pm = (command: Parameters<typeof resolveCommandArray>[1], args: string[]) =>
			color.command(resolveCommandArray(packageManager, command, args));
		const steps: string[] = [];

		if (options.database === 'd1') {
			const adapterVersion = cloudflareAdapterVersion({ cwd, dependencyVersion });

			if (!adapterVersion) {
				steps.push(
					`Cloudflare D1 requires ${color.addon('@sveltejs/adapter-cloudflare')}. Run ${pm('execute', ['sv', 'add', 'sveltekit-adapter=adapter:cloudflare'])} to add it`
				);
			} else if (!isRangeWithin(adapterVersion, '<10.0.0')) {
				// pre-v10 adapters declare bindings in `wrangler.jsonc` instead — the run
				// already warned about that, and `cf` has nothing to generate a database for
				steps.push(
					`Run ${pm('execute', ['cf', 'd1', 'create', '--name', '<DATABASE_NAME>'])} to generate a D1 database ID for your ${color.path('cloudflare.config.ts')}`
				);
			}

			steps.push(
				`Add your ${color.env('CLOUDFLARE_ACCOUNT_ID')}, ${color.env('CLOUDFLARE_DATABASE_ID')}, and ${color.env('CLOUDFLARE_D1_TOKEN')} to ${color.path('.env')}`
			);
		}

		if (options.docker) {
			steps.push(`Run ${pm('run', ['db:start'])} to start the docker container`);
		} else if (options.database !== 'd1') {
			steps.push(
				`Check ${color.env('DATABASE_URL')} in ${color.path('.env')} and adjust it to your needs`
			);
		}

		steps.push(`Run ${pm('run', ['db:push'])} to update your database schema`);

		return steps;
	}
});

export default addon;

type GenerateEnv = (opts: OptionValues<typeof options>, isExample: boolean) => TransformFn;
const generateEnv: GenerateEnv = (opts, isExample) =>
	transforms.text(({ content, text }) => {
		const DB_URL_KEY = 'DATABASE_URL';

		if (opts.database === 'd1') {
			content = text.add(content, 'CLOUDFLARE_ACCOUNT_ID', {
				value: '""',
				comment: ['Cloudflare D1'],
				separator: true
			});
			content = text.add(content, 'CLOUDFLARE_DATABASE_ID', { value: '""' });
			content = text.add(content, 'CLOUDFLARE_D1_TOKEN', { value: '""' });
			return content;
		}

		// Calculate value and comment based on database options
		let value: string;
		const comment: NonNullable<Parameters<typeof text.add>[2]>['comment'] = ['Drizzle'];

		if (opts.docker) {
			const protocol = opts.database === 'mysql' ? 'mysql' : 'postgres';
			const port = PORTS[opts.database];
			// mysql2 >= 3.26 refuses to fetch the server's RSA public key over a non-TLS connection,
			// which the `caching_sha2_password` auth of the `mysql` docker image requires.
			// It's safe to allow it here since we're connecting to a local container.
			const params = opts.database === 'mysql' ? '?allowPublicKeyRetrieval=true' : '';
			value = `"${protocol}://root:mysecretpassword@localhost:${port}/local${params}"`;
		} else if (['better-sqlite3', 'libsql', 'node-sqlite'].includes(opts.sqlite)) {
			value = opts.sqlite === 'libsql' ? 'file:local.db' : 'local.db';
		} else if (opts.sqlite === 'turso') {
			if (isExample) {
				value = '"libsql://db-name-user.turso.io"';
				comment.push(
					'Replace with your DB credentials!',
					{ text: 'A local DB can also be used in dev as well', mode: 'append' },
					{ text: `${DB_URL_KEY}="file:local.db"`, mode: 'append' }
				);
			} else {
				value = '"file:local.db"';
				comment.push(
					'Replace with your DB credentials!',
					`${DB_URL_KEY}="libsql://db-name-user.turso.io"`,
					'A local DB can also be used in dev as well'
				);
			}
		} else if (opts.database === 'mysql') {
			value = '"mysql://user:password@host:port/db-name"';
			comment.push('Replace with your DB credentials!');
		} else if (opts.database === 'postgresql') {
			value = '"postgres://user:password@host:port/db-name"';
			comment.push('Replace with your DB credentials!');
		} else {
			value = '';
		}

		content = text.add(content, DB_URL_KEY, { value, comment, separator: true });

		// Turso requires an auth token
		if (opts.sqlite === 'turso') {
			content = text.add(content, 'DATABASE_AUTH_TOKEN', {
				value: isExample ? `""` : `"${crypto.randomUUID()}"`
			});
		}

		return content;
	});
