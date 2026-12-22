import { Walker, parse, type SvelteAst } from '@sveltejs/sv-utils';
import { usesRunes } from '../../../svelte.ts';

/**
 * Turns the `{@const x = y}` tags of a component into `{const x = $derived(y)}` declaration tags.
 *
 * Declaration tags only exist in runes mode, and adding a `$derived` to a component that isn't
 * using runes yet would switch it to runes mode, so components in legacy mode are left alone.
 *
 * The tags are edited in place rather than reprinting the component, so nothing else changes.
 *
 * @param runes the project's `compilerOptions.runes` for this component
 * @returns the migrated component, or `false` when there is nothing to migrate
 */
export function migrateConstTags(content: string, runes: boolean | undefined): string | false {
	const { ast } = parse.svelte(content);

	// the same order of precedence as the compiler
	if (!(ast.options?.runes ?? runes ?? usesRunes(ast))) return false;

	const tags: SvelteAst.ConstTag[] = [];
	Walker.walk(ast.fragment as SvelteAst.SvelteNode, null, {
		ConstTag(node) {
			tags.push(node);
		}
	});
	if (tags.length === 0) return false;

	tags.sort((a, b) => a.start - b.start);

	let code = '';
	let offset = 0;

	for (const tag of tags) {
		if (!content.startsWith('{@const', tag.start)) {
			// editing at the wrong position would corrupt the component, so don't try
			throw new Error(`Expected a {@const ...} tag at position ${tag.start}`);
		}

		// positions are optional in the types, but parsed nodes always have them
		const declarator = tag.declaration.declarations[0];
		const start = declarator.init.start!;
		let end = declarator.end!;

		// A declaration tag can't have a comment after the declaration, so trailing comments
		// move inside the call. One that ends the line would swallow a `)` that directly follows it
		if (content.slice(declarator.init.end!, end).includes('//')) end = tag.end - 1;

		// `(a, b)` has to stay a single value; the parentheses aren't part of the expression
		const sequence = declarator.init.type === 'SequenceExpression';

		code +=
			content.slice(offset, tag.start) +
			'{const' +
			content.slice(tag.start + '{@const'.length, start) +
			(sequence ? '$derived((' : '$derived(') +
			content.slice(start, end) +
			(sequence ? '))' : ')');

		offset = end;
	}

	return code + content.slice(offset);
}
