import path from 'node:path';
import {
	js,
	resolveHooksTypesFrom,
	svelteConfig,
	transforms,
	type AstTypes
} from '@sveltejs/sv-utils';
import { createCatalogResolver } from '../../../catalogs.ts';
import { defineMigrationTask } from '../../../index.ts';
import { addTypesToFile, classifyKitFile, type KitFileSettings } from './add-types/migrate.ts';

export default defineMigrationTask({
	id: 'add-types',
	description: 'Add explicit TypeScript and JSDoc type annotations to SvelteKit files',
	run: ({ sv, cwd, isKit, dependencyVersion, directory }) => {
		if (!isKit) return;

		const settings = readKitFileSettings(cwd, directory.kitRoutes);
		const resolve = createCatalogResolver(cwd);
		const kitHooksImportPath = resolveHooksTypesFrom(
			resolve('@sveltejs/kit', dependencyVersion('@sveltejs/kit'))
		);

		sv.files(
			{
				include: '**/*.{ts,js}',
				exclude: ['**/*.d.ts']
			},
			(content, file) => {
				const fileKind = classifyKitFile(file, settings);
				if (!fileKind) return false;

				return transforms.script(({ ast, comments }) => {
					if (!addTypesToFile(ast, fileKind, { kitHooksImportPath, comments })) return false;
				})(content);
			}
		);
	}
});

export function readKitFileSettings(
	cwd: string,
	defaultRoutesPath = 'src/routes'
): KitFileSettings {
	const settings: KitFileSettings = {
		routesPath: normalizeDirPath(defaultRoutesPath),
		paramsPath: 'src/params',
		serverHooksPath: 'src/hooks.server',
		clientHooksPath: 'src/hooks.client',
		universalHooksPath: 'src/hooks'
	};

	let kit: AstTypes.ObjectExpression;
	try {
		const config = svelteConfig.read(cwd);
		if (!config) return settings;
		kit = config.kit;
	} catch {
		return settings;
	}

	const filesProp = js.object.findProperty(kit, { name: 'files' });
	if (!filesProp || filesProp.value.type !== 'ObjectExpression') return settings;
	const files = filesProp.value;

	const src = getStringProperty(files, 'src');
	if (src !== undefined) {
		const source = normalizeDirPath(src);
		settings.routesPath = path.posix.join(source, 'routes');
		settings.paramsPath = path.posix.join(source, 'params');
		settings.serverHooksPath = path.posix.join(source, 'hooks.server');
		settings.clientHooksPath = path.posix.join(source, 'hooks.client');
		settings.universalHooksPath = path.posix.join(source, 'hooks');
	}

	const routes = getStringProperty(files, 'routes');
	if (routes) settings.routesPath = normalizeDirPath(routes);

	const params = getStringProperty(files, 'params');
	if (params) settings.paramsPath = normalizeDirPath(params);

	const hooksProp = js.object.findProperty(files, { name: 'hooks' });
	if (hooksProp?.value.type === 'ObjectExpression') {
		const hooks = hooksProp.value;
		const server = getStringProperty(hooks, 'server');
		if (server) settings.serverHooksPath = normalizeHookPath(server);

		const client = getStringProperty(hooks, 'client');
		if (client) settings.clientHooksPath = normalizeHookPath(client);

		const universal = getStringProperty(hooks, 'universal');
		if (universal) settings.universalHooksPath = normalizeHookPath(universal);
	}

	return settings;
}

function getStringProperty(obj: AstTypes.ObjectExpression, name: string): string | undefined {
	const prop = js.object.findProperty(obj, { name });
	if (prop?.value.type === 'Literal' && typeof prop.value.value === 'string') {
		return prop.value.value;
	}
}

function normalizeDirPath(value: string): string {
	return value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function normalizeHookPath(value: string): string {
	return normalizeDirPath(value).replace(/\.[jt]s$/, '');
}
