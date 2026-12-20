import { Walker, parse, type AstTypes, type SvelteAst } from '@sveltejs/sv-utils';
import { createMigrationTaskComment } from '../../../../migration-task.ts';

type Element = SvelteAst.RegularElement | SvelteAst.SvelteElement;

/** Edit just the affected attributes, leaving the rest of the component as written. */
export function migrateClassDirectives(content: string): {
	code: string | false;
	migrated: boolean;
} {
	const { ast } = parse.svelte(content);
	const lineCommentEnds = new Set(ast.comments.filter((c) => c.type === 'Line').map((c) => c.end));
	const edits: Array<{ start: number; end: number; text: string }> = [];
	let migrated = false;

	Walker.walk(ast.fragment as SvelteAst.SvelteNode, null, {
		RegularElement(node, { next }) {
			migrate(node);
			next();
		},
		SvelteElement(node, { next }) {
			migrate(node);
			next();
		}
	});

	let code = '';
	let offset = 0;
	for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
		code += content.slice(offset, start) + text;
		offset = end;
	}

	return { code: edits.length ? code + content.slice(offset) : false, migrated };

	function migrate({ type, name, attributes, start }: Element) {
		const directives = attributes.filter((attr) => attr.type === 'ClassDirective');
		if (!directives.length) return;

		const candidates = attributes.filter(
			(attr) =>
				attr.type === 'SpreadAttribute' ||
				(attr.type === 'Attribute' && attr.name.toLowerCase() === 'class')
		);
		// A shorthand like {Class} can coexist with `class`, and on SVG it doesn't
		// override a lowercase class supplied by a spread.
		if (
			candidates.length > 1 &&
			candidates.some((attr) => attr.type === 'Attribute' && attr.name !== 'class')
		) {
			return flag(start, 'check differently cased class attributes before merging classes');
		}

		const attribute = candidates.at(-1);

		// A directive applies *after* all spreads and can even remove an existing class.
		// A class object in an array can only add classes.
		if (attribute?.type === 'SpreadAttribute') {
			return flag(start, 'merge the spread class value with the class: directives');
		}

		const existing = attribute?.type === 'Attribute' ? attribute : undefined;
		if (existing && overlaps(existing.value, new Set(directives.map((d) => d.name)))) {
			return flag(start, 'resolve overlapping classes before replacing the class: directives');
		}

		const hasSpread = candidates.some((attr) => attr.type === 'SpreadAttribute');
		// Without an explicit spread, dynamic elements use spread handling only on the
		// client and inputs with defaults only on the server. A lone quoted expression
		// then goes through clsx on one side and string coercion on the other.
		if (!hasSpread && existing && isQuotedExpression(existing.value)) {
			const inputWithDefault =
				name === 'input' &&
				attributes.some(
					(attr) =>
						attr.type === 'Attribute' &&
						(attr.name === 'defaultValue' || attr.name === 'defaultChecked')
				);
			if (type === 'SvelteElement' || inputWithDefault) {
				return flag(
					start,
					'check how the quoted class renders on the server and client before merging classes'
				);
			}
		}

		const parts = existing && existing.value !== true ? [existing.value].flat() : [];
		// Escaping backslashes in a JS string changes what source scanners like Tailwind see.
		if (
			directives.some((d) => d.name.includes('\\')) ||
			parts.some((part) => part.type === 'Text' && part.data.includes('\\'))
		) {
			return flag(start, 'preserve backslashes in class names for CSS source scanners');
		}

		// Combining separately tracked expressions can re-run calls on unrelated updates.
		const expressions = directives.map((d) => d.expression);
		for (const part of parts) {
			if (part.type === 'ExpressionTag') expressions.push(part.expression);
		}
		const dynamic = expressions.filter((expression) => expression.type !== 'Literal');
		if (dynamic.length > 1 && dynamic.some(needsSeparateTracking)) {
			return flag(
				start,
				'move calls and awaited class expressions into separate derived values before merging classes'
			);
		}

		const properties = directives.map((directive) => {
			const name: string = directive.name;
			const value = expression(content, directive);
			const identifier = /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u.test(name);
			if (identifier && directive.expression.type === 'Identifier' && name === value) return name;
			const key = name === '__proto__' ? "['__proto__']" : identifier ? name : quote(name);
			return `${key}: ${value}`;
		});

		const object = `{ ${properties.join(', ')} }`;
		const base = existing && classValue(content, existing.value, hasSpread);
		const value = base ? `[${base}, ${object}]` : object;
		const target = existing ?? directives[0];
		edits.push({
			start: target.start,
			end: target.end,
			text: `class={${value}}` + separator(target.end)
		});
		migrated = true;

		for (const directive of directives) {
			if (directive === target) continue;
			let from = directive.start;
			// Keep the newline terminating a // comment between attributes.
			while (/\s/.test(content[from - 1]) && !lineCommentEnds.has(from - 1)) from--;
			edits.push({ start: from, end: directive.end, text: separator(directive.end) });
		}
	}

	// Quoted attributes can abut the next attribute, but an unquoted expression would absorb it.
	function separator(end: number) {
		return /[\s>]/.test(content[end]) || content.startsWith('/>', end) ? '' : ' ';
	}

	function flag(start: number, message: string) {
		const before = content.slice(0, start);
		if (before.trimEnd().endsWith(`${message} -->`)) return;
		// Adding a newline here would change the rendered text in e.g. <pre>.
		edits.push({ start, end: start, text: createMigrationTaskComment(message, 'svelte') });
	}
}

function needsSeparateTracking(expression: AstTypes.Expression) {
	let found = false;
	function mark(_: AstTypes.Node, { stop }: Walker.Context<AstTypes.Node, null>) {
		found = true;
		stop();
	}
	Walker.walk<AstTypes.Node, null>(expression, null, {
		AwaitExpression: mark,
		CallExpression: mark,
		TaggedTemplateExpression: mark,
		// Svelte also memoizes spreads, which can call an iterator.
		SpreadElement: mark,
		ArrowFunctionExpression() {},
		FunctionExpression() {}
	});
	return found;
}

function quote(value: string) {
	// Keep whitespace between utilities visible to source scanners like Tailwind.
	if (/[\r\n\t]/.test(value)) return '`' + value.replace(/`|\$\{/g, '\\$&') + '`';
	return value.includes("'") ? JSON.stringify(value) : `'${value}'`;
}

function expression(content: string, node: SvelteAst.ExpressionTag | SvelteAst.ClassDirective) {
	const source = content.slice(node.start, node.end);
	const open = source.indexOf('{');
	if (open === -1) return node.type === 'ClassDirective' ? node.name : source;

	// Keep parentheses and comments outside the expression's AST range, including the
	// newline after a trailing line comment. A bare sequence must stay a single value.
	let value = source.slice(open + 1, source.lastIndexOf('}'));
	if (!value.includes('//')) value = value.trim();
	return node.expression.type === 'SequenceExpression' ? `(${value})` : value;
}

function isQuotedExpression(
	value: SvelteAst.Attribute['value']
): value is [SvelteAst.ExpressionTag] {
	return Array.isArray(value) && value.length === 1 && value[0].type === 'ExpressionTag';
}

function classValue(content: string, value: SvelteAst.Attribute['value'], hasSpread: boolean) {
	if (value === true) return "'true'";
	// With a spread, Svelte passes a lone quoted expression to clsx without stringifying it.
	if (hasSpread && isQuotedExpression(value)) value = value[0];
	if (!Array.isArray(value)) {
		// At the top level Svelte stringifies booleans and zero, but clsx drops them in arrays.
		const node = value.expression;
		if (node.type === 'Literal' && (typeof node.value === 'boolean' || node.value === 0)) {
			return quote(String(node.value));
		}
		return expression(content, value);
	}
	if (value.length === 1 && value[0].type === 'Text') {
		return value[0].data && quote(value[0].data);
	}

	// join('') stringifies interpolations and renders null and undefined as empty strings
	// without generating `?? ''` fallbacks that TypeScript can reject as unreachable.
	const parts = value.map((part) =>
		part.type === 'Text' ? quote(part.data) : expression(content, part)
	);
	return `[${parts.join(', ')}].join('')`;
}

function overlaps(value: SvelteAst.Attribute['value'], names: Set<string>) {
	if (value === true) return names.has('true');
	const matches = (text: string) => text.split(/\s+/).some((name) => names.has(name));
	if (Array.isArray(value)) {
		return value.some((part) =>
			part.type === 'Text' ? matches(part.data) : check(part.expression)
		);
	}

	function check(node: SvelteAst.ExpressionTag['expression']): boolean {
		switch (node.type) {
			case 'Literal':
				return matches(String(node.value));
			case 'TemplateLiteral':
				return node.quasis.some((part) => matches(part.value.cooked ?? part.value.raw));
			case 'ArrayExpression':
				return node.elements.some((item) => item && item.type !== 'SpreadElement' && check(item));
			case 'ObjectExpression':
				return node.properties.some(
					(prop) =>
						prop.type === 'Property' &&
						((prop.key.type === 'Identifier' && !prop.computed && matches(prop.key.name)) ||
							(prop.key.type === 'Literal' && matches(String(prop.key.value))))
				);
			case 'ConditionalExpression':
				return check(node.consequent) || check(node.alternate);
			case 'LogicalExpression':
				return check(node.left) || check(node.right);
			default:
				return false;
		}
	}
	return check(value.expression);
}
