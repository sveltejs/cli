import type { AstTypes } from '../../../../tooling/index.ts';
import { common, variables } from '../../../../tooling/js/index.ts';

export function run(ast: AstTypes.Program): void {
	ast.body.push(
		variables.declaration(ast, {
			kind: 'const',
			name: 'key',
			value: common.parseExpression('(name: string) => `${name}_monthly`')
		})
	);
}
