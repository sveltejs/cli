import { describe, expect, it } from 'vitest';
import * as transforms from '../tooling/transforms.ts';

describe('transforms', () => {
	describe('json', () => {
		it('roundtrip: parse -> mutate -> generateCode', () => {
			const input = '{"name":"old"}';
			const result = transforms.json(({ data }) => {
				data.name = 'new';
			})(input);
			expect(result).not.toBe(false);
			if (result === false) return;
			expect(JSON.parse(result)).toEqual({ name: 'new' });
		});

		it('abort: returns false if transform is cacelled', () => {
			const input = '{"name":"old"}';
			expect(transforms.json(() => false)(input)).toBe(false);
		});

		it('preserves trailing newline', () => {
			const input = '{"name":"old"}\n';
			const result = transforms.json(({ data }) => {
				data.name = 'new';
			})(input);

			expect(result).toBe('{\n\t"name": "new"\n}\n');
		});

		it('does not add a trailing newline when the source had none', () => {
			const input = '{"name":"old"}';
			const result = transforms.json(({ data }) => {
				data.name = 'new';
			})(input);

			expect(result).toBe('{\n\t"name": "new"\n}');
		});

		it('onError: calls handler and returns original content', () => {
			const input = 'not: json';
			let caught = false;
			const result = transforms.json(() => {}, {
				onError: () => {
					caught = true;
				}
			})(input);
			expect(result).toBe(input);
			expect(caught).toBe(true);
		});

		it('throws on parse error without onError', () => {
			expect(() => transforms.json(() => {})('not: json')).toThrow();
		});
	});

	describe('text', () => {
		it('transforms content', () => {
			expect(transforms.text(({ content }) => content + '\nappended')('line1')).toBe(
				'line1\nappended'
			);
		});

		it('abort: returns fals if transform is cacelled', () => {
			const input = 'original';
			expect(transforms.text(() => false)(input)).toBe(false);
		});
	});

	describe('script', () => {
		it('roundtrip: parse -> mutate -> generateCode', () => {
			const input = 'const x = 1;';
			const result = transforms.script(({ ast }) => {
				const decl = ast.body[0];
				if (decl.type === 'VariableDeclaration') {
					const declarator = decl.declarations[0];
					if (declarator.id.type === 'Identifier') {
						declarator.id.name = 'y';
					}
				}
			})(input);
			expect(result).toContain('const y = 1');
		});

		it('abort: returns fals if transform is cacelled', () => {
			const input = 'const x = 1;';
			expect(transforms.script(() => false)(input)).toBe(false);
		});

		it('onError: calls handler and returns original content', () => {
			let caught = false;
			const result = transforms.script(() => {}, {
				onError: () => {
					caught = true;
				}
			})('this is not valid {{{ js');
			expect(result).toBe('this is not valid {{{ js');
			expect(caught).toBe(true);
		});

		it('preserves the trailing newline of the source', () => {
			expect(transforms.script(() => {})('const x = 1;\n')).toBe('const x = 1;\n');
		});

		it('does not add a trailing newline the source lacks', () => {
			expect(transforms.script(() => {})('const x = 1;')).toBe('const x = 1;');
		});
	});

	describe('svelte', () => {
		it('roundtrip: parse -> mutate -> generateCode', () => {
			const input = '<p>hello</p>';
			const result = transforms.svelte(({ ast }) => {
				const node = ast.fragment.nodes[0];
				if (node.type === 'RegularElement') {
					const textNode = node.fragment.nodes[0];
					if (textNode.type === 'Text') {
						textNode.data = 'world';
						textNode.raw = 'world';
					}
				}
			})(input);
			expect(result).toContain('world');
		});

		it('preserves the trailing newline of the source', () => {
			expect(transforms.svelte(() => {})('<p>hello</p>\n')).toBe('<p>hello</p>\n');
		});

		it('does not add a trailing newline the source lacks', () => {
			expect(transforms.svelte(() => {})('<p>hello</p>')).toBe('<p>hello</p>');
		});

		it('preserves styles with a lang attribute', () => {
			const style = '\n\t.foo { color: red; } // SCSS comment\n';
			const input = `<style lang="scss">${style}</style>\n\n<p>hello</p>`;
			const result = transforms.svelte(({ ast }) => {
				const node = ast.fragment.nodes.find((node) => node.type === 'RegularElement');
				if (node?.type === 'RegularElement') {
					const textNode = node.fragment.nodes[0];
					if (textNode.type === 'Text') {
						textNode.data = 'world';
						textNode.raw = 'world';
					}
				}
			})(input);

			expect(result).toMatch(/<style\s+lang="scss"/);
			expect(result).toContain(style);
			expect(result).toContain('<p>world</p>');
		});

		it('keeps positions in line with the source after styles with a lang attribute', () => {
			const input =
				'<style lang="scss">\n\t.foo { color: red; } // SCSS comment\n</style >\n\n<p>hello</p>';

			transforms.svelte(({ ast, content }) => {
				const node = ast.fragment.nodes.find((node) => node.type === 'RegularElement');

				expect(content.slice(node?.start, node?.end)).toBe('<p>hello</p>');
			})(input);
		});

		it('abort: returns false if transform is cancelled', () => {
			const input = '<p>hello</p>';
			expect(transforms.svelte(() => false)(input)).toBe(false);
		});
	});

	describe('css', () => {
		it('roundtrip: parse -> mutate -> generateCode', () => {
			const input = 'body { color: red; }';
			const result = transforms.css(({ ast, css }) => {
				css.addAtRule(ast, { name: 'import', params: "'tailwindcss'", append: false });
			})(input);
			expect(result).toContain("@import 'tailwindcss'");
			expect(result).toContain('body');
		});

		it('abort: returns fals if transform is cacelled', () => {
			const input = 'body { color: red; }';
			expect(transforms.css(() => false)(input)).toBe(false);
		});
	});

	describe('html', () => {
		it('roundtrip: parse -> mutate -> generateCode', () => {
			const input = '<div>hello</div>';
			const result = transforms.html(({ ast }) => {
				const node = ast.nodes[0];
				if (node.type === 'RegularElement') {
					const textNode = node.fragment.nodes[0];
					if (textNode.type === 'Text') {
						textNode.data = 'world';
						textNode.raw = 'world';
					}
				}
			})(input);
			expect(result).toContain('world');
		});

		it('abort: returns fals if transform is cacelled', () => {
			const input = '<div>hello</div>';
			expect(transforms.html(() => false)(input)).toBe(false);
		});
	});

	describe('yaml', () => {
		it('roundtrip: parse -> mutate -> generateCode', () => {
			const input = 'name: old\n';
			const result = transforms.yaml(({ data }) => {
				data.set('name', 'new');
			})(input);
			expect(result).toContain('name: new');
		});

		it('abort: returns false if transform is cancelled', () => {
			const input = 'name: old\n';
			expect(transforms.yaml(() => false)(input)).toBe(false);
		});
	});

	describe('toml', () => {
		it('roundtrip: parse -> mutate -> generateCode', () => {
			const input = 'name = "old"\n';
			const result = transforms.toml(({ data }) => {
				data.name = 'new';
			})(input);
			expect(result).toContain('name = "new"');
		});

		it('abort: returns false if transform is cancelled', () => {
			const input = 'name = "old"\n';
			expect(transforms.toml(() => false)(input)).toBe(false);
		});
	});
});
