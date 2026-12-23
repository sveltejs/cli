import path from 'node:path';
import { js, parse, type AstTypes, type Comments, type SvelteAst } from '@sveltejs/sv-utils';

export type KitFileSettings = {
	routesPath: string;
	paramsPath: string;
	serverHooksPath: string;
	clientHooksPath: string;
	universalHooksPath: string;
};

export type RouteFileKind = '+page' | '+page.server' | '+layout' | '+layout.server' | '+server';

export type FileLanguage = 'ts' | 'js';

export type KitFileKind =
	| { kind: 'route'; routeKind: RouteFileKind; language: FileLanguage }
	| { kind: 'hooks.server'; language: FileLanguage }
	| { kind: 'hooks.client'; language: FileLanguage }
	| { kind: 'hooks.universal'; language: FileLanguage }
	| { kind: 'params'; language: FileLanguage };

export type AddTypesOptions = {
	kitHooksImportPath: '@sveltejs/kit' | '@sveltejs/kit/hooks';
	comments?: Comments;
};

const KIT_ROUTE_KINDS = new Set<string>([
	'+page',
	'+page.server',
	'+layout',
	'+layout.server',
	'+server'
]);

const API_METHODS = [
	'GET',
	'PUT',
	'POST',
	'PATCH',
	'DELETE',
	'OPTIONS',
	'HEAD',
	'QUERY',
	'fallback'
] as const;

const JSDOC_VAR_TYPE_TAG = /@(?:type|satisfies)\b/;
const JSDOC_FN_TYPE_TAG = /@(?:type|satisfies|param)\b/;
const JSDOC_RETURN_TAG = /@returns?\b/;
const JSDOC_TYPE_TAG = /@type\b/;

type FunctionNode =
	| AstTypes.FunctionDeclaration
	| AstTypes.ArrowFunctionExpression
	| AstTypes.FunctionExpression;

type TypedPattern = AstTypes.Pattern & {
	typeAnnotation?: AstTypes.TSTypeAnnotation;
};

type TypedFunction = FunctionNode & {
	returnType?: AstTypes.TSTypeAnnotation;
};

type ExportEntryBase = {
	statement: AstTypes.ExportNamedDeclaration;
	leadingJsDoc: SvelteAst.JSComment | undefined;
	hasJsDocReturn: boolean;
	canAttachLeadingJsDoc: boolean;
};

type ExportEntry =
	| (ExportEntryBase & {
			kind: 'function-declaration';
			node: AstTypes.FunctionDeclaration;
			hasTypeDefinition: boolean;
	  })
	| (ExportEntryBase & {
			kind: 'function-variable';
			declarator: AstTypes.VariableDeclarator;
			node: AstTypes.ArrowFunctionExpression | AstTypes.FunctionExpression;
			hasTypeDefinition: boolean;
	  })
	| (ExportEntryBase & {
			kind: 'var';
			declarator: AstTypes.VariableDeclarator;
			hasTypeDefinition: boolean;
	  });

/**
 * Classifies a workspace-relative file path as a SvelteKit TypeScript or JavaScript file
 * eligible for auto-annotation, mirroring `svelte2tsx`'s SvelteKit file classification rules.
 */
export function classifyKitFile(
	filePath: string,
	settings: KitFileSettings
): KitFileKind | undefined {
	const normalized = filePath.replaceAll('\\', '/').replace(/^\.\//, '');
	if (normalized.endsWith('.d.ts')) return undefined;

	let language: FileLanguage;
	if (normalized.endsWith('.ts')) {
		language = 'ts';
	} else if (normalized.endsWith('.js')) {
		language = 'js';
	} else {
		return undefined;
	}

	if (isHooksFile(normalized, settings.serverHooksPath, language)) {
		return { kind: 'hooks.server', language };
	}
	if (isHooksFile(normalized, settings.clientHooksPath, language)) {
		return { kind: 'hooks.client', language };
	}
	if (isHooksFile(normalized, settings.universalHooksPath, language)) {
		return { kind: 'hooks.universal', language };
	}

	const basename = path.posix.basename(normalized);
	if (isParamsFile(normalized, basename, settings.paramsPath)) {
		return { kind: 'params', language };
	}

	const routeKind = getRouteFileKind(normalized, basename, settings.routesPath, language);
	if (routeKind) return { kind: 'route', routeKind, language };

	return undefined;
}

function isHooksFile(normalizedPath: string, hooksPath: string, language: FileLanguage): boolean {
	return (
		normalizedPath === `${hooksPath}.${language}` ||
		normalizedPath === `${hooksPath}/index.${language}`
	);
}

function isParamsFile(normalizedPath: string, basename: string, paramsPath: string): boolean {
	return (
		path.posix.dirname(normalizedPath) === paramsPath &&
		!basename.includes('.test') &&
		!basename.includes('.spec')
	);
}

function getRouteFileKind(
	normalizedPath: string,
	basename: string,
	routesPath: string,
	language: FileLanguage
): RouteFileKind | undefined {
	if (routesPath && routesPath !== '.' && !normalizedPath.startsWith(`${routesPath}/`)) {
		return undefined;
	}
	if (basename.includes('.test.') || basename.includes('.spec.')) return undefined;

	const withoutExt = basename.slice(0, -(language.length + 1));
	const stem = withoutExt.includes('@') ? withoutExt.split('@')[0] : withoutExt;
	return KIT_ROUTE_KINDS.has(stem) ? (stem as RouteFileKind) : undefined;
}

/**
 * Adds explicit TypeScript or JSDoc type annotations to SvelteKit exports in `ast`.
 * Returns `true` if any annotation was added.
 */
export function addTypesToFile(
	ast: AstTypes.Program,
	fileKind: KitFileKind,
	options: AddTypesOptions
): boolean {
	const isTsFile = fileKind.language === 'ts';
	const existingComments = options.comments?.list() ?? [];
	const exports = findExports(ast, isTsFile, existingComments);
	if (exports.size === 0) return false;

	if (!isTsFile) {
		if (!options.comments) return false;
		return addJsDocTypesToFile(exports, fileKind, options.kitHooksImportPath, options.comments);
	}

	const usedNames = js.scope.topLevelBindings([ast]);
	const resolvedImports = new Map<string, string>();
	const pendingImports = new Map<string, Record<string, string>>();

	const routeTypesSource = hasImportFrom(ast, './$types.js') ? './$types.js' : './$types';
	const routeAlternateSources = routeTypesSource === './$types.js' ? ['./$types'] : ['./$types.js'];

	const ensureTypeImport = (
		from: string,
		typeName: string,
		alternateSources: string[] = []
	): string => {
		const key = `${from}\0${typeName}`;
		const cached = resolvedImports.get(key);
		if (cached) return cached;

		for (const source of [from, ...alternateSources]) {
			const existing = js.imports
				.bindings(ast, { from: source, name: typeName })
				.find((binding) => binding.kind === 'named');
			if (existing) {
				resolvedImports.set(key, existing.local);
				return existing.local;
			}
		}

		const local = js.identifiers.uniqueName(typeName, usedNames);
		resolvedImports.set(key, local);

		let group = pendingImports.get(from);
		if (!group) {
			group = {};
			pendingImports.set(from, group);
		}
		group[typeName] = local;

		return local;
	};

	const importRouteType = (typeName: string) =>
		ensureTypeImport(routeTypesSource, typeName, routeAlternateSources);
	const importHookType = (typeName: string) =>
		ensureTypeImport(options.kitHooksImportPath, typeName);

	let changed = false;

	if (fileKind.kind === 'route') {
		changed = annotateTsRouteFile(exports, fileKind.routeKind, importRouteType);
	} else if (fileKind.kind === 'hooks.server') {
		if (annotateTsHookFunction(exports.get('handle'), () => importHookType('Handle')))
			changed = true;
		if (
			annotateTsHookFunction(exports.get('handleError'), () => importHookType('HandleServerError'))
		) {
			changed = true;
		}
		if (annotateTsHookFunction(exports.get('handleFetch'), () => importHookType('HandleFetch'))) {
			changed = true;
		}
	} else if (fileKind.kind === 'hooks.client') {
		if (
			annotateTsHookFunction(exports.get('handleError'), () => importHookType('HandleClientError'))
		) {
			changed = true;
		}
	} else if (fileKind.kind === 'hooks.universal') {
		if (annotateTsHookFunction(exports.get('reroute'), () => importHookType('Reroute'))) {
			changed = true;
		}
	} else if (fileKind.kind === 'params') {
		changed = annotateTsMatchFunction(exports.get('match'));
	}

	if (!changed) return false;

	// `addNamed` prepends new import declarations, so iterate in reverse to preserve order
	for (const [from, imports] of [...pendingImports].reverse()) {
		js.imports.addNamed(ast, { from, imports, isType: true });
	}

	return true;
}

function addJsDocTypesToFile(
	exports: Map<string, ExportEntry>,
	fileKind: KitFileKind,
	kitHooksImportPath: '@sveltejs/kit' | '@sveltejs/kit/hooks',
	comments: Comments
): boolean {
	const routeTypesSource = comments
		.list()
		.some((comment) => /['"]\.\/\$types\.js['"]/.test(comment.value))
		? './$types.js'
		: './$types';

	if (fileKind.kind === 'route') {
		return annotateJsRouteFile(exports, fileKind.routeKind, routeTypesSource, comments);
	}

	let changed = false;
	if (fileKind.kind === 'hooks.server') {
		if (annotateJsHookFunction(exports.get('handle'), kitHooksImportPath, 'Handle', comments)) {
			changed = true;
		}
		if (
			annotateJsHookFunction(
				exports.get('handleError'),
				kitHooksImportPath,
				'HandleServerError',
				comments
			)
		) {
			changed = true;
		}
		if (
			annotateJsHookFunction(
				exports.get('handleFetch'),
				kitHooksImportPath,
				'HandleFetch',
				comments
			)
		) {
			changed = true;
		}
	} else if (fileKind.kind === 'hooks.client') {
		if (
			annotateJsHookFunction(
				exports.get('handleError'),
				kitHooksImportPath,
				'HandleClientError',
				comments
			)
		) {
			changed = true;
		}
	} else if (fileKind.kind === 'hooks.universal') {
		if (annotateJsHookFunction(exports.get('reroute'), kitHooksImportPath, 'Reroute', comments)) {
			changed = true;
		}
	} else if (fileKind.kind === 'params') {
		changed = annotateJsMatchFunction(exports.get('match'), comments);
	}

	return changed;
}

function annotateJsRouteFile(
	exports: Map<string, ExportEntry>,
	routeKind: RouteFileKind,
	routeTypesSource: string,
	comments: Comments
): boolean {
	let changed = false;
	const isServerRoute = routeKind === '+server';
	const isLayout = routeKind === '+layout' || routeKind === '+layout.server';

	if (!isServerRoute) {
		const load = exports.get('load');
		const loadType = `${isLayout ? 'Layout' : 'Page'}${
			routeKind.includes('server') ? 'Server' : ''
		}Load`;

		if (
			load?.kind === 'function-declaration' &&
			!load.hasTypeDefinition &&
			load.node.params.length === 1 &&
			getFirstParamTarget(load.node) &&
			load.canAttachLeadingJsDoc
		) {
			const paramName = getFirstParamName(load.node, 'event');
			addJsDocTag(
				load,
				comments,
				`@param {import('${routeTypesSource}').${loadType}Event} ${paramName}`
			);
			changed = true;
		} else if (
			load?.kind === 'function-variable' &&
			!load.hasTypeDefinition &&
			load.node.params.length === 1 &&
			getFirstParamTarget(load.node) &&
			load.canAttachLeadingJsDoc
		) {
			addJsDocTag(load, comments, `@satisfies {import('${routeTypesSource}').${loadType}}`);
			changed = true;
		} else if (
			load?.kind === 'var' &&
			!load.hasTypeDefinition &&
			load.declarator.init &&
			load.canAttachLeadingJsDoc
		) {
			addJsDocTag(load, comments, `@satisfies {import('${routeTypesSource}').${loadType}}`);
			changed = true;
		}
	}

	if (!isLayout) {
		const entries = exports.get('entries');
		if (
			(entries?.kind === 'function-declaration' || entries?.kind === 'function-variable') &&
			!entries.hasTypeDefinition &&
			!entries.hasJsDocReturn &&
			entries.node.params.length === 0 &&
			entries.canAttachLeadingJsDoc
		) {
			addJsDocTag(entries, comments, `@type {import('${routeTypesSource}').EntryGenerator}`);
			changed = true;
		}
	}

	if (routeKind === '+page.server') {
		const actions = exports.get('actions');
		if (
			actions?.kind === 'var' &&
			!actions.hasTypeDefinition &&
			actions.declarator.init &&
			actions.canAttachLeadingJsDoc
		) {
			addJsDocTag(actions, comments, `@satisfies {import('${routeTypesSource}').Actions}`);
			changed = true;
		}
	}

	if (isServerRoute) {
		for (const method of API_METHODS) {
			const handler = exports.get(method);
			if (
				(handler?.kind === 'function-declaration' || handler?.kind === 'function-variable') &&
				!handler.hasTypeDefinition &&
				handler.node.params.length === 1 &&
				getFirstParamTarget(handler.node) &&
				handler.canAttachLeadingJsDoc
			) {
				addJsDocTag(handler, comments, `@type {import('${routeTypesSource}').RequestHandler}`);
				changed = true;
			}
		}
	}

	return changed;
}

function annotateJsHookFunction(
	entry: ExportEntry | undefined,
	kitHooksImportPath: string,
	hookType: string,
	comments: Comments
): boolean {
	if (
		(entry?.kind !== 'function-declaration' && entry?.kind !== 'function-variable') ||
		entry.hasTypeDefinition ||
		entry.node.params.length !== 1 ||
		!getFirstParamTarget(entry.node) ||
		!entry.canAttachLeadingJsDoc
	) {
		return false;
	}

	addJsDocTag(entry, comments, `@type {import('${kitHooksImportPath}').${hookType}}`);
	return true;
}

function annotateJsMatchFunction(entry: ExportEntry | undefined, comments: Comments): boolean {
	if (
		(entry?.kind !== 'function-declaration' && entry?.kind !== 'function-variable') ||
		entry.hasTypeDefinition ||
		entry.node.params.length !== 1 ||
		!getFirstParamTarget(entry.node) ||
		!entry.canAttachLeadingJsDoc
	) {
		return false;
	}

	const paramName = getFirstParamName(entry.node, 'param');
	if (entry.hasJsDocReturn) {
		addJsDocTag(entry, comments, `@param {string} ${paramName}`);
	} else {
		addJsDocTag(entry, comments, `@type {(${paramName}: string) => boolean}`);
	}
	return true;
}

function addJsDocTag(entry: ExportEntry, comments: Comments, tag: string): void {
	if (entry.leadingJsDoc) {
		if (entry.leadingJsDoc.value.includes('\n')) {
			entry.leadingJsDoc.value = entry.leadingJsDoc.value.replace(/\n[ \t]*$/, `\n * ${tag}\n `);
		} else {
			const existing = entry.leadingJsDoc.value.slice(1).trim();
			entry.leadingJsDoc.value = existing ? `*\n * ${existing}\n * ${tag}\n ` : `*\n * ${tag}\n `;
		}
		return;
	}

	comments.add(entry.statement, {
		type: 'Block',
		value: `*\n * ${tag}\n `
	});
}

function annotateTsRouteFile(
	exports: Map<string, ExportEntry>,
	routeKind: RouteFileKind,
	importRouteType: (typeName: string) => string
): boolean {
	let changed = false;
	const isServerRoute = routeKind === '+server';
	const isLayout = routeKind === '+layout' || routeKind === '+layout.server';

	// `load` (page and layout modules, not +server.ts)
	if (!isServerRoute) {
		const load = exports.get('load');
		const loadType = `${isLayout ? 'Layout' : 'Page'}${
			routeKind.includes('server') ? 'Server' : ''
		}Load`;

		if (
			(load?.kind === 'function-declaration' || load?.kind === 'function-variable') &&
			!load.hasTypeDefinition &&
			load.node.params.length === 1
		) {
			const target = getFirstParamTarget(load.node);
			if (target) {
				const typeName = importRouteType(`${loadType}Event`);
				target.typeAnnotation = createTypeAnnotation(typeName);
				changed = true;
			}
		} else if (load?.kind === 'var' && !load.hasTypeDefinition && load.declarator.init) {
			const typeName = importRouteType(loadType);
			load.declarator.init = {
				type: 'TSSatisfiesExpression',
				expression: load.declarator.init,
				typeAnnotation: parseTypeNode(typeName)
			};
			changed = true;
		}
	}

	// `entries` (pages and +server.ts, not layouts)
	if (!isLayout) {
		const entries = exports.get('entries');
		if (
			entries?.kind === 'function-variable' &&
			!entries.hasTypeDefinition &&
			entries.node.params.length === 0 &&
			!getReturnType(entries.node)
		) {
			const typeName = importRouteType('EntryGenerator');
			(entries.declarator.id as AstTypes.Identifier).typeAnnotation =
				createTypeAnnotation(typeName);
			changed = true;
		} else if (
			entries?.kind === 'function-declaration' &&
			!entries.hasTypeDefinition &&
			entries.node.params.length === 0 &&
			!getReturnType(entries.node)
		) {
			const typeName = importRouteType('EntryGenerator');
			const returnType = entries.node.async
				? `Promise<Awaited<ReturnType<${typeName}>>>`
				: `ReturnType<${typeName}>`;
			setReturnType(entries.node, createTypeAnnotation(returnType));
			changed = true;
		}
	}

	// `actions` (+page.server.ts)
	if (routeKind === '+page.server') {
		const actions = exports.get('actions');
		if (actions?.kind === 'var' && !actions.hasTypeDefinition && actions.declarator.init) {
			const typeName = importRouteType('Actions');
			actions.declarator.init = {
				type: 'TSSatisfiesExpression',
				expression: actions.declarator.init,
				typeAnnotation: parseTypeNode(typeName)
			};
			changed = true;
		}
	}

	// API route handlers (+server.ts)
	if (isServerRoute) {
		for (const method of API_METHODS) {
			const handler = exports.get(method);
			if (
				handler?.kind === 'function-variable' &&
				!handler.hasTypeDefinition &&
				handler.node.params.length === 1 &&
				getFirstParamTarget(handler.node)
			) {
				const typeName = importRouteType('RequestHandler');
				(handler.declarator.id as AstTypes.Identifier).typeAnnotation =
					createTypeAnnotation(typeName);
				changed = true;
			} else if (
				handler?.kind === 'function-declaration' &&
				!handler.hasTypeDefinition &&
				handler.node.params.length === 1
			) {
				const target = getFirstParamTarget(handler.node);
				if (target) {
					const typeName = importRouteType('RequestEvent');
					target.typeAnnotation = createTypeAnnotation(typeName);
					if (!getReturnType(handler.node)) {
						const returnType = handler.node.async
							? 'Promise<Response>'
							: 'Response | Promise<Response>';
						setReturnType(handler.node, createTypeAnnotation(returnType));
					}
					changed = true;
				}
			}
		}
	}

	return changed;
}

function annotateTsHookFunction(
	entry: ExportEntry | undefined,
	getHookTypeName: () => string
): boolean {
	if (
		entry?.kind === 'function-variable' &&
		!entry.hasTypeDefinition &&
		entry.node.params.length === 1 &&
		getFirstParamTarget(entry.node)
	) {
		const typeName = getHookTypeName();
		(entry.declarator.id as AstTypes.Identifier).typeAnnotation = createTypeAnnotation(typeName);
		return true;
	}

	if (
		entry?.kind === 'function-declaration' &&
		!entry.hasTypeDefinition &&
		entry.node.params.length === 1
	) {
		const target = getFirstParamTarget(entry.node);
		if (!target) return false;

		const typeName = getHookTypeName();
		target.typeAnnotation = createTypeAnnotation(`Parameters<${typeName}>[0]`);
		if (!getReturnType(entry.node)) {
			const returnType = entry.node.async
				? `Promise<Awaited<ReturnType<${typeName}>>>`
				: `ReturnType<${typeName}>`;
			setReturnType(entry.node, createTypeAnnotation(returnType));
		}
		return true;
	}

	return false;
}

function annotateTsMatchFunction(entry: ExportEntry | undefined): boolean {
	if (
		(entry?.kind !== 'function-declaration' && entry?.kind !== 'function-variable') ||
		entry.hasTypeDefinition ||
		entry.node.params.length !== 1
	) {
		return false;
	}

	const target = getFirstParamTarget(entry.node);
	if (!target) return false;

	target.typeAnnotation = createTypeAnnotation('string');
	if (!getReturnType(entry.node)) {
		setReturnType(entry.node, createTypeAnnotation('boolean'));
	}
	return true;
}

export function findExports(
	ast: AstTypes.Program,
	isTsFile: boolean,
	existingComments: readonly SvelteAst.JSComment[]
): Map<string, ExportEntry> {
	const exports = new Map<string, ExportEntry>();

	for (let i = 0; i < ast.body.length; i++) {
		const statement = ast.body[i];
		if (statement.type !== 'ExportNamedDeclaration' || !statement.declaration) continue;
		if ((statement as { exportKind?: string }).exportKind === 'type') continue;

		const prevEnd = i > 0 ? (ast.body[i - 1].end ?? 0) : 0;
		const stmtStart = statement.start ?? 0;
		const leadingComments = existingComments.filter(
			(comment) => comment.start >= prevEnd && comment.end <= stmtStart
		);
		const lastLeading = leadingComments.at(-1);
		const leadingJsDoc = lastLeading && isJsDocComment(lastLeading) ? lastLeading : undefined;
		const leadingJsDocs = leadingComments.filter(isJsDocComment);

		const { declaration } = statement;
		if (declaration.type === 'FunctionDeclaration' && declaration.id) {
			const jsDocHasType =
				!isTsFile &&
				(hasJsDocMatch(leadingJsDocs, JSDOC_FN_TYPE_TAG) ||
					hasInlineParamJsDocType(declaration, existingComments));
			exports.set(declaration.id.name, {
				kind: 'function-declaration',
				statement,
				leadingJsDoc,
				hasJsDocReturn: !isTsFile && hasJsDocMatch(leadingJsDocs, JSDOC_RETURN_TAG),
				canAttachLeadingJsDoc: true,
				node: declaration,
				hasTypeDefinition: hasTypedFirstParam(declaration) || jsDocHasType
			});
			continue;
		}

		if (declaration.type === 'VariableDeclaration') {
			const singleDeclarator = declaration.declarations.length === 1;
			for (const declarator of declaration.declarations) {
				if (declarator.id.type !== 'Identifier') continue;

				const initJsDocs = !isTsFile ? getInlineInitJsDocs(declarator, existingComments) : [];
				const allVarJsDocs = singleDeclarator ? [...leadingJsDocs, ...initJsDocs] : initJsDocs;

				const hasVarType =
					Boolean(declarator.id.typeAnnotation) ||
					isExplicitlyTypedExpression(declarator.init) ||
					(!isTsFile && hasJsDocMatch(allVarJsDocs, JSDOC_VAR_TYPE_TAG));
				const init = declarator.init;

				if (
					init &&
					(init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')
				) {
					const jsDocHasFnType =
						!isTsFile &&
						(hasJsDocMatch(allVarJsDocs, JSDOC_FN_TYPE_TAG) ||
							hasInlineParamJsDocType(init, existingComments));
					exports.set(declarator.id.name, {
						kind: 'function-variable',
						statement,
						leadingJsDoc: singleDeclarator ? leadingJsDoc : undefined,
						hasJsDocReturn: !isTsFile && hasJsDocMatch(allVarJsDocs, JSDOC_RETURN_TAG),
						canAttachLeadingJsDoc: singleDeclarator,
						declarator,
						node: init,
						hasTypeDefinition: hasVarType || hasTypedFirstParam(init) || jsDocHasFnType
					});
				} else {
					exports.set(declarator.id.name, {
						kind: 'var',
						statement,
						leadingJsDoc: singleDeclarator ? leadingJsDoc : undefined,
						hasJsDocReturn: false,
						canAttachLeadingJsDoc: singleDeclarator,
						declarator,
						hasTypeDefinition: hasVarType
					});
				}
			}
		}
	}

	return exports;
}

function isJsDocComment(comment: SvelteAst.JSComment): boolean {
	return comment.type === 'Block' && comment.value.startsWith('*');
}

function hasJsDocMatch(comments: readonly SvelteAst.JSComment[], pattern: RegExp): boolean {
	return comments.some((comment) => pattern.test(comment.value));
}

function getInlineInitJsDocs(
	declarator: AstTypes.VariableDeclarator,
	existingComments: readonly SvelteAst.JSComment[]
): SvelteAst.JSComment[] {
	const idEnd = declarator.id.end;
	const initStart = declarator.init?.start;
	if (idEnd === undefined || initStart === undefined) return [];
	return existingComments.filter(
		(comment) => isJsDocComment(comment) && comment.start >= idEnd && comment.end <= initStart
	);
}

function hasInlineParamJsDocType(
	fn: FunctionNode,
	existingComments: readonly SvelteAst.JSComment[]
): boolean {
	const first = fn.params[0];
	const fnStart = fn.start;
	const paramStart = first?.start;
	if (fnStart === undefined || paramStart === undefined) return false;
	return existingComments.some(
		(comment) =>
			isJsDocComment(comment) &&
			comment.start >= fnStart &&
			comment.end <= paramStart &&
			JSDOC_TYPE_TAG.test(comment.value)
	);
}

function isExplicitlyTypedExpression(node: AstTypes.Expression | null | undefined): boolean {
	if (!node) return false;
	if (node.type === 'TSSatisfiesExpression') return true;
	if (node.type === 'TSAsExpression') {
		const isConstAssertion =
			node.typeAnnotation.type === 'TSTypeReference' &&
			node.typeAnnotation.typeName.type === 'Identifier' &&
			node.typeAnnotation.typeName.name === 'const';
		return !isConstAssertion;
	}
	return false;
}

function getFirstParamTarget(fn: FunctionNode): TypedPattern | undefined {
	const first = fn.params[0];
	if (!first || first.type === 'RestElement') return undefined;
	if (first.type === 'AssignmentPattern') {
		return first.left.type === 'RestElement' ? undefined : (first.left as TypedPattern);
	}
	return first as TypedPattern;
}

function getFirstParamName(fn: FunctionNode, fallback: string): string {
	const target = getFirstParamTarget(fn);
	return target?.type === 'Identifier' ? target.name : fallback;
}

function hasTypedFirstParam(fn: FunctionNode): boolean {
	const first = fn.params[0];
	if (!first) return false;
	if (first.type === 'AssignmentPattern') {
		return Boolean((first.left as TypedPattern).typeAnnotation);
	}
	return Boolean((first as TypedPattern).typeAnnotation);
}

function getReturnType(fn: FunctionNode): AstTypes.TSTypeAnnotation | undefined {
	return (fn as TypedFunction).returnType;
}

function setReturnType(fn: FunctionNode, typeAnnotation: AstTypes.TSTypeAnnotation): void {
	(fn as TypedFunction).returnType = typeAnnotation;
}

function hasImportFrom(ast: AstTypes.Program, source: string): boolean {
	return ast.body.some(
		(statement) => statement.type === 'ImportDeclaration' && statement.source.value === source
	);
}

function parseTypeNode(typeCode: string): AstTypes.TSTypeAnnotation['typeAnnotation'] {
	const { ast } = parse.script(`type _ = ${typeCode};`);
	const declaration = ast.body[0] as unknown as {
		typeAnnotation: AstTypes.TSTypeAnnotation['typeAnnotation'];
	};
	stripPositions(declaration.typeAnnotation);
	return declaration.typeAnnotation;
}

function createTypeAnnotation(typeCode: string): AstTypes.TSTypeAnnotation {
	return {
		type: 'TSTypeAnnotation',
		typeAnnotation: parseTypeNode(typeCode)
	};
}

function stripPositions(node: unknown): void {
	if (!node || typeof node !== 'object') return;
	if (Array.isArray(node)) {
		for (const item of node) stripPositions(item);
		return;
	}
	const record = node as Record<string, unknown>;
	delete record.raw;
	delete record.loc;
	delete record.start;
	delete record.end;
	delete record.range;
	for (const value of Object.values(record)) stripPositions(value);
}
