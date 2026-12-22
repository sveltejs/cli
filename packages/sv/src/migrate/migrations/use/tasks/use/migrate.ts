import { js, parse, Walker, type AstTypes, type SvelteAst } from '@sveltejs/sv-utils';
import { createMigrationTaskComment } from '../../../../migration-task.ts';
import { usesRunes } from '../../../svelte.ts';

type Edit = { start: number; end: number; text: string };
const attachments = 'svelte/attachments';
const identifier = /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u;

export function migrateUseDirectives(
	source: string,
	canUseEnhance = () => true
): { code: string | false; migrated: boolean } {
	// The compiler strips the BOM before calculating offsets.
	const content = source.replace(/^\uFEFF/, '');
	const { ast } = parse.svelte(content);
	const directives: Array<{ node: SvelteAst.UseDirective; element: SvelteAst.BaseElement }> = [];
	const used = new Set<string>();
	const dynamic = new Set<string>();

	// A template binding can shadow either an action or an existing fromAction import.
	function bind(pattern: AstTypes.Pattern | null) {
		if (!pattern) return;
		for (const name of js.scope.collectPatternNames(pattern)) dynamic.add(name);
	}
	Walker.walk(ast as SvelteAst.SvelteNode, null, {
		UseDirective(node, { path, next }) {
			directives.push({ node, element: path.at(-1) as SvelteAst.BaseElement });
			used.add(node.name.split('.')[0]);
			next();
		},
		EachBlock(node, { next }) {
			bind(node.context);
			if (node.index) dynamic.add(node.index);
			next();
		},
		AwaitBlock(node, { next }) {
			bind(node.value);
			bind(node.error);
			next();
		},
		SnippetBlock(node, { next }) {
			bind(node.expression);
			node.parameters.forEach(bind);
			next();
		},
		LetDirective(node, { next }) {
			dynamic.add(node.name);
			next();
		},
		LabeledStatement(node, { next }) {
			// A legacy `$: action = ...` can declare a binding without a `let`.
			if (node.label.name === '$' && node.body.type === 'ExpressionStatement') {
				const expression = node.body.expression;
				if (expression.type === 'AssignmentExpression') bind(expression.left);
			}
			next();
		},
		VariableDeclaration(node, { path, next }) {
			const parent = path.at(-1)?.type;
			const template = parent === 'ConstTag' || parent === 'DeclarationTag';
			if (template || parent === 'Program' || parent === 'ExportNamedDeclaration') {
				for (const { id, init } of node.declarations) {
					if (template || node.kind !== 'const' || needsReview(init)) bind(id);
				}
			}
			next();
		},
		Identifier(node, { path }) {
			used.add(node.name);
			if (path.some((parent) => parent.type === 'LetDirective')) dynamic.add(node.name);
		}
	});
	if (!directives.length) return { code: false, migrated: false };

	for (const name of dynamic) used.add(name);
	const scripts = [ast.instance, ast.module].flatMap((s) => (s ? [s.content] : []));
	const instance = js.scope.topLevelBindings(ast.instance ? [ast.instance.content] : []);
	function visible(binding: js.imports.ImportBinding) {
		return (
			!binding.isType &&
			!dynamic.has(binding.local) &&
			!(ast.module?.content.body.includes(binding.declaration) && instance.has(binding.local))
		);
	}

	// Only Kit's enhance is an attachment factory, not arbitrary actions with the same name.
	const enhance = new Set<string>();
	for (const script of scripts) {
		for (const binding of js.imports.bindings(script, { from: '$app/forms' })) {
			if (!visible(binding)) continue;
			if (binding.imported === 'enhance') enhance.add(binding.local);
			if (binding.kind === 'namespace') enhance.add(`${binding.local}.enhance`);
		}
	}
	let adapter: { helper: string; edit?: Edit } | undefined;

	// In legacy mode Svelte can track even the references inside the getter of a
	// top-level call. Defer that call to mount if the component has potentially
	// reactive bindings or stores, including when a config forces runes: false.
	const legacy =
		(dynamic.size > 0 || [...used].some((name) => name.startsWith('$'))) &&
		!(ast.options?.runes ?? usesRunes(ast));
	const target = js.identifiers.uniqueName('node', used);
	const edits: Edit[] = [];
	const flagged = new Set<number>();
	let migrated = false;
	for (const { node, element } of directives) {
		const { start, end, name } = node;
		const parts = name.split('.');
		const reason = reviewReason(element, start, parts, dynamic);
		if (reason) {
			const position = element.start;
			if (flagged.has(position)) continue;
			flagged.add(position);
			if (content.slice(0, position).trimEnd().endsWith(`${reason} -->`)) continue;
			edits.push({
				start: position,
				end: position,
				text: createMigrationTaskComment(reason, 'svelte')
			});
			continue;
		}
		const value = node.expression ? parameter(content, node) : '';
		let attachment: string;
		if (enhance.has(name) && canUseEnhance()) {
			const argument = node.expression?.type === 'SequenceExpression' ? `(${value})` : value;
			attachment = `${name}(${argument})`;
		} else {
			adapter ??= fromActionImport(content, ast, scripts, used, visible);
			// Passing a method by itself would lose its receiver.
			const action = parts.length === 1 ? name : `${name}.bind(${parts.slice(0, -1).join('.')})`;
			const argument = node.expression?.type === 'Identifier' ? value : `(${value})`;
			const call = `${adapter.helper}(${action}${value ? `, () => ${argument}` : ''})`;
			attachment = legacy && value ? `${target} => ${call}(${target})` : call;
		}
		const space = /[\s>]/.test(content[end]) || content.startsWith('/>', end) ? '' : ' ';
		edits.push({ start, end, text: `{@attach ${attachment}}${space}` });
		migrated = true;
	}
	if (adapter?.edit) edits.push(adapter.edit);

	let code = source.slice(0, source.length - content.length);
	let offset = 0;
	for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
		code += content.slice(offset, start) + text;
		offset = end;
	}
	return { code: edits.length ? code + content.slice(offset) : false, migrated };
}

function reviewReason(
	element: SvelteAst.BaseElement,
	start: number,
	parts: string[],
	dynamic: Set<string>
) {
	// use: calls its action once, with optional chaining. An attachment would
	// instead track a changing action and fromAction would throw on undefined.
	if (
		dynamic.has(parts[0]) ||
		parts[0].startsWith('$') ||
		!parts.every((part) => identifier.test(part))
	) {
		return 'check that the action is defined and stable before converting it to an attachment';
	}
	if (element.type !== 'RegularElement') return;

	// Only use: defers bindings and on: handlers so they run in directive order.
	if (
		element.attributes.some(
			(attr) =>
				attr.start > start &&
				(attr.type === 'OnDirective' || (attr.type === 'BindDirective' && attr.name !== 'this'))
		)
	) {
		return 'check the order of the action and subsequent bindings or event handlers';
	}

	// Unlike use:, an attachment alone does not tell Svelte to replay early events.
	if (
		/^(body|embed|iframe|img|link|object|script|style|track)$/.test(element.name) &&
		!element.attributes.some((attr) => attr.type === 'SpreadAttribute')
	) {
		return 'check whether the action needs load or error events fired before hydration';
	}
}

// Even a `const` can be reactive (e.g. $derived.by) or conditionally defined.
function needsReview(init: AstTypes.Expression | null | undefined) {
	while (init?.type === 'TSAsExpression' || init?.type === 'TSSatisfiesExpression') {
		init = init.expression;
	}
	if (init?.type === 'CallExpression') {
		const callee = init.callee.type === 'MemberExpression' ? init.callee.object : init.callee;
		return callee.type === 'Identifier' && callee.name.startsWith('$');
	}
	return (
		(init?.type === 'Identifier' && init.name === 'undefined') ||
		(init?.type === 'Literal' && init.value === null) ||
		init?.type === 'ConditionalExpression' ||
		init?.type === 'LogicalExpression' ||
		init?.type === 'ChainExpression'
	);
}

function fromActionImport(
	content: string,
	ast: SvelteAst.Root,
	scripts: AstTypes.Program[],
	used: Set<string>,
	visible: (binding: js.imports.ImportBinding) => boolean
): { helper: string; edit?: Edit } {
	const bindings = scripts.flatMap((script) => js.imports.bindings(script, { from: attachments }));
	for (const binding of bindings) {
		if (!visible(binding)) continue;
		if (binding.imported === 'fromAction') return { helper: binding.local };
		if (binding.kind === 'namespace') return { helper: `${binding.local}.fromAction` };
	}

	const helper = js.identifiers.uniqueName('fromAction', used);
	const specifier = helper === 'fromAction' ? helper : `fromAction as ${helper}`;
	const named = bindings.find((b) => b.kind === 'named' && b.declaration.importKind !== 'type');
	if (named) {
		const start = named.specifier.start!;
		return { helper, edit: { start, end: start, text: `${specifier}, ` } };
	}

	const statement = `import { ${specifier} } from '${attachments}';`;
	let start = scripts[0]?.start ?? 0;
	// File-level TypeScript directives have to precede the first statement.
	const first = scripts[0]?.body[0]?.start ?? start;
	for (const comment of ast.comments) {
		if (
			comment.start >= start &&
			comment.end <= first &&
			/^\s*@ts-(no)?check\b/.test(comment.value)
		) {
			start = comment.end;
		}
	}
	const eol = content.includes('\r\n') ? '\r\n' : '\n';
	const whitespace = /^(?:\r\n?|\n)[ \t]*/.exec(content.slice(start))?.[0];
	const text = scripts.length
		? (whitespace ?? ' ') + statement + (whitespace ? '' : ' ')
		: `<script>${eol}\t${statement}${eol}</script>${eol}${eol}`;
	return { helper, edit: { start, end: start, text } };
}

function parameter(content: string, node: SvelteAst.UseDirective) {
	// Keep comments and parentheses outside the expression's AST range, including
	// the newline that terminates a trailing line comment.
	const source = content.slice(node.start, node.end);
	let value = source.slice(source.indexOf('{') + 1, source.lastIndexOf('}'));
	if (!value.includes('//')) value = value.trim();
	return value;
}
