import { js, transforms, Walker, type AstTypes, type Comments } from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';
import { readKitFileSettings } from '../../typescript-7/tasks/add-types.ts';
import { classifyKitFile, findExports } from '../../typescript-7/tasks/add-types/migrate.ts';

export default defineMigrationTask({
	id: 'handle-error',
	description: 'Migrate status and message in handleError hooks',
	run: ({ sv, cwd }) => {
		const settings = readKitFileSettings(cwd);
		sv.files(
			{
				include: '**/*.{js,ts}',
				where: (content) => content.includes('handleError')
			},
			(content, file) => {
				const info = classifyKitFile(file, settings);
				if (info?.kind !== 'hooks.server' && info?.kind !== 'hooks.client') return false;
				return transforms.script(({ ast, comments }) =>
					migrateHandleError(ast, comments, info.language === 'ts')
				)(content);
			}
		);
	}
});

function migrateHandleError(
	ast: AstTypes.Program,
	comments: Comments,
	isTs: boolean
): false | void {
	const entry = findExports(ast, isTs, comments.list()).get('handleError');
	if (!entry) return false;
	let hook = entry.kind === 'var' ? entry.declarator.init : entry.node;
	while (hook?.type === 'TSSatisfiesExpression' || hook?.type === 'TSAsExpression') {
		hook = hook.expression;
	}
	if (
		hook?.type !== 'FunctionDeclaration' &&
		hook?.type !== 'ArrowFunctionExpression' &&
		hook?.type !== 'FunctionExpression'
	)
		return false;
	if (hook.params.length !== 1) return false;
	const param = hook.params[0];
	if (param.type === 'Identifier') {
		if (!migrateReferences(hook, param.name)) return false;
		return;
	}
	if (param.type !== 'ObjectPattern') return false;

	// Move the destructuring into the body so the discriminant narrows input.error.
	const input = js.identifiers.freeName([ast], 'input');
	const declarations = splitPattern(param, input);
	if (!declarations) return false;
	// A parameter may be redeclared with `var` or a function, but a `let` binding cannot.
	const names = js.scope.collectPatternNames(param);
	let redeclared = false;
	Walker.walk(hook.body as AstTypes.Node, null, {
		VariableDeclaration(node) {
			if (
				node.kind === 'var' &&
				node.declarations.some(({ id }) =>
					js.scope.collectPatternNames(id).some((name) => names.includes(name))
				)
			) {
				redeclared = true;
			}
		},
		FunctionDeclaration(node, { path }) {
			if (path.length === 1 && node.id && names.includes(node.id.name)) redeclared = true;
		},
		FunctionExpression() {},
		ArrowFunctionExpression() {}
	});
	if (redeclared) return false;
	// A destructured parameter can have any JSDoc name, but an identifier must match it.
	if (!isTs && entry.leadingJsDoc) {
		entry.leadingJsDoc.value = entry.leadingJsDoc.value.replace(
			/(@param\s+\{.*?\}\s+)[$\w]+/,
			`$1${input}`
		);
	}
	hook.params[0] = {
		...js.variables.createIdentifier(input),
		loc: param.loc, // Keep inline JSDoc types before the new parameter.
		typeAnnotation: (
			param as AstTypes.ObjectPattern & { typeAnnotation?: AstTypes.TSTypeAnnotation }
		).typeAnnotation
	};
	if (hook.body.type !== 'BlockStatement') {
		hook.body = {
			type: 'BlockStatement',
			body: [{ type: 'ReturnStatement', argument: hook.body }]
		};
		if (hook.type === 'ArrowFunctionExpression') hook.expression = false;
	}
	// Destructured parameters may be reassigned, e.g. to customize the message.
	hook.body.body.unshift(
		...declarations.map((declaration): AstTypes.VariableDeclaration => ({
			type: 'VariableDeclaration',
			kind: 'let',
			declarations: [declaration]
		}))
	);
}

type Hook =
	| AstTypes.FunctionDeclaration
	| AstTypes.ArrowFunctionExpression
	| AstTypes.FunctionExpression;

// Mirror Kit's safe defaults. An unknown thrown value can contain a private error message.
const defaults = { status: '500', message: "'Internal Error'" };

function splitPattern(
	pattern: AstTypes.ObjectPattern,
	input: string
): AstTypes.VariableDeclarator[] | undefined {
	// TypeScript checks the fallback literal for excess properties against the pattern.
	const fallback = new Set<string>();
	const removed = pattern.properties.filter((prop) => {
		const name = prop.type === 'Property' && js.object.propertyName(prop);
		if (name !== 'status' && name !== 'message') return false;
		fallback.add(`${name}: ${defaults[name]}`);
		return true;
	});
	if (!removed.length) return;
	const kept = pattern.properties.filter((prop) => !removed.includes(prop));
	const declarations: AstTypes.VariableDeclarator[] = [];
	if (kept.length) {
		declarations.push({
			type: 'VariableDeclarator',
			id: { type: 'ObjectPattern', properties: kept },
			init: js.variables.createIdentifier(input)
		});
	}
	declarations.push({
		type: 'VariableDeclarator',
		id: { type: 'ObjectPattern', properties: removed },
		init: js.common.parseExpression(
			`${input}.kind === 'unknown' ? { ${[...fallback].join(', ')} } : ${input}.error`
		)
	});
	return declarations;
}

function migrateReferences(hook: Hook, input: string): boolean {
	// Start at the body: only nested bindings shadow the hook parameter.
	const body = hook.body;
	const root: AstTypes.Program = {
		type: 'Program',
		sourceType: 'module',
		body: [
			body.type === 'BlockStatement'
				? body
				: js.common.createExpressionStatement({ expression: body })
		]
	};
	const shadowed = js.scope.findShadowedIdentifiers([root], [input]);
	const isInput = (node: AstTypes.Node | null | undefined) =>
		node?.type === 'Identifier' && node.name === input && !shadowed.has(node);
	let changed = false;
	Walker.walk(hook as AstTypes.Node, null, {
		VariableDeclaration(node, { next }) {
			node.declarations = node.declarations.flatMap((decl) => {
				if (decl.id.type !== 'ObjectPattern' || !isInput(decl.init)) return decl;
				const declarations = splitPattern(decl.id, input);
				if (!declarations) return decl;
				changed = true;
				return declarations;
			});
			next();
		},
		MemberExpression(node, { path, next, stop }) {
			if (!isInput(node.object)) return next();
			const name =
				!node.computed && node.property.type === 'Identifier'
					? node.property.name
					: node.property.type === 'Literal'
						? node.property.value
						: undefined;
			if (name !== 'status' && name !== 'message') return next();
			// Writes need manual review. Replacing just the reads would ignore the new value.
			if (isWrite(node, path)) {
				changed = false;
				return stop();
			}
			// Replace the optional chain itself so the printer sees the conditional's precedence.
			const parent = path[path.length - 1];
			const chain = parent.type === 'ChainExpression';
			js.common.replaceChild(
				chain ? path[path.length - 2] : parent,
				chain ? parent : node,
				js.common.parseExpression(
					`${input}.kind === 'unknown' ? ${defaults[name]} : ${input}.error.${name}`
				)
			);
			changed = true;
		}
	});
	return changed;
}

/** Only the assignment target is a write, not e.g. `input.status` in `counts[input.status]++`. */
function isWrite(node: AstTypes.MemberExpression, path: AstTypes.Node[]): boolean {
	const i = path.findLastIndex((p) => p.type !== 'ChainExpression' && !p.type.startsWith('TS'));
	const parent = path[i];
	const target = path[i + 1] ?? node;
	switch (parent.type) {
		case 'AssignmentExpression':
		case 'AssignmentPattern':
		case 'ForInStatement':
		case 'ForOfStatement':
			return parent.left === target;
		case 'Property':
			return path[i - 1].type === 'ObjectPattern' && parent.value === target;
		case 'UnaryExpression':
			return parent.operator === 'delete';
		default:
			return (
				parent.type === 'UpdateExpression' ||
				parent.type === 'ArrayPattern' ||
				parent.type === 'RestElement'
			);
	}
}
