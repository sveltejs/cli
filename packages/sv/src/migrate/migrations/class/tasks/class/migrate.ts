import { Walker, parse, type SvelteAst } from '@sveltejs/sv-utils';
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

	function migrate({ attributes, start }: Element) {
		const directives = attributes.filter((attr) => attr.type === 'ClassDirective');
		if (!directives.length) return;

		const attribute = attributes.findLast(
			(attr) =>
				attr.type === 'SpreadAttribute' ||
				(attr.type === 'Attribute' && attr.name.toLowerCase() === 'class')
		);

		// A directive applies *after* all spreads and can even remove an existing class.
		// A class object in an array can only add classes.
		if (attribute?.type === 'SpreadAttribute') {
			return flag(start, 'merge the spread class value with the class: directives');
		}

		const existing = attribute?.type === 'Attribute' ? attribute : undefined;
		if (existing && overlaps(existing.value, new Set(directives.map((d) => d.name)))) {
			return flag(start, 'resolve overlapping classes before replacing the class: directives');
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
		const hasSpread = attributes.some((attr) => attr.type === 'SpreadAttribute');
		const base = existing && classValue(content, existing.value, hasSpread);
		const value = base ? `[${base}, ${object}]` : object;
		const target = existing ?? directives[0];
		edits.push({ start: target.start, end: target.end, text: `class={${value}}` });
		migrated = true;

		for (const directive of directives) {
			if (directive === target) continue;
			let from = directive.start;
			// Keep the newline terminating a // comment between attributes.
			while (/\s/.test(content[from - 1]) && !lineCommentEnds.has(from - 1)) from--;
			edits.push({ start: from, end: directive.end, text: '' });
		}
	}

	function flag(start: number, message: string) {
		const before = content.slice(0, start);
		if (before.trimEnd().endsWith(`${message} -->`)) return;
		// Adding a newline here would change the rendered text in e.g. <pre>.
		edits.push({ start, end: start, text: createMigrationTaskComment(message, 'svelte') });
	}
}

function quote(value: string) {
	return /['\\\r\n]/.test(value) ? JSON.stringify(value) : `'${value}'`;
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

function classValue(content: string, value: SvelteAst.Attribute['value'], hasSpread: boolean) {
	if (value === true) return "'true'";
	// With a spread, Svelte passes a lone quoted expression to clsx without stringifying it.
	if (
		hasSpread &&
		Array.isArray(value) &&
		value.length === 1 &&
		value[0].type === 'ExpressionTag'
	) {
		value = value[0];
	}
	if (!Array.isArray(value)) {
		// At the top level Svelte stringifies booleans and zero, but clsx drops them in arrays.
		const node = value.expression;
		if (node.type === 'Literal' && (typeof node.value === 'boolean' || node.value === 0)) {
			return quote(String(node.value));
		}
		return expression(content, value);
	}
	// Keep whitespace between utilities visible to source scanners like Tailwind.
	if (value.length === 1 && value[0].type === 'Text' && !/[\r\n\t]/.test(value[0].data)) {
		return value[0].data && quote(value[0].data);
	}

	// Quoted interpolations are strings, with null and undefined rendered as empty strings.
	let template = '`';
	for (const part of value) {
		if (part.type === 'Text') {
			template += part.data.replace(/`|\\|\$\{/g, '\\$&');
		} else {
			template += `\${(${expression(content, part)}) ?? ''}`;
		}
	}
	return template + '`';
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
