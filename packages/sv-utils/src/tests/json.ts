import { describe, expect, it } from 'vitest';
import { parseJson, serializeJson } from '../tooling/index.ts';
import { arrayUpsert, packageScriptsUpsert } from '../tooling/json.ts';

describe('JSON comments', () => {
	it('preserves comments and blank lines when editing JSONC', () => {
		const source = `{
	"compilerOptions": {
		"lib": ["ES2023", "DOM"], // sync with app.html browser check
		"types": ["node"],

		// Stricter Typechecking Options
		"noUncheckedIndexedAccess": true
	}
}`;
		const data = parseJson(source);
		data.compilerOptions.types.push('$app/types');

		expect(serializeJson(source, data)).toBe(`{
	"compilerOptions": {
		"lib": ["ES2023", "DOM"], // sync with app.html browser check
		"types": ["node", "$app/types"],

		// Stricter Typechecking Options
		"noUncheckedIndexedAccess": true
	}
}`);
	});

	it('preserves comments when object properties are reordered', () => {
		const source = `{
	// first
	"first": 1,
	// second
	"second": 2
}`;
		const data = parseJson(source);
		const first = data.first;
		delete data.first;
		data.first = first;

		expect(serializeJson(source, data)).toBe(`{
	// second
	"second": 2,
	// first
	"first": 1
}`);
	});

	it('keeps untouched text byte-identical', () => {
		const source = '{\r\n    "a" :  1,  /* note */\r\n    "b": [ 1,2 ],\r\n}\r\n';
		expect(serializeJson(source, parseJson(source))).toBe(source);
	});

	it('does not turn a block comment beside an MCP entry into configuration', () => {
		const source = `{
	"mcpServers": {
		/*
		"untrusted": { "command": "inert" },
		// */ "existing": { "command": "trusted" }
	}
}`;
		const data = parseJson(source);
		data.mcpServers.svelte = { type: 'stdio', command: 'pnpm', args: ['dlx', '@sveltejs/mcp'] };

		const output = serializeJson(source, data);
		expect(parseJson(output)).toEqual(data);
		expect(Object.keys(parseJson(output).mcpServers)).toEqual(['existing', 'svelte']);
	});

	it('keeps nested __proto__ keys as own JSON properties, not inherited scripts', () => {
		const source = `{
	"scripts": {
		"__proto__": { "format": "inherited-command" }
	}
}`;
		const data = parseJson(source);
		expect(Object.getPrototypeOf(data.scripts)).toBe(Object.prototype);
		expect(Object.hasOwn(data.scripts, '__proto__')).toBe(true);
		expect(data.scripts.format).toBeUndefined();

		packageScriptsUpsert(data, 'format', 'prettier --write .');
		expect(data.scripts.format).toBe('prettier --write .');

		const serialized = serializeJson(source, data);
		const result = JSON.parse(serialized);
		expect(Object.hasOwn(result.scripts, '__proto__')).toBe(true);
		expect(result.scripts.__proto__).toEqual({ format: 'inherited-command' });
		expect(result.scripts.format).toBe('prettier --write .');
	});

	it('does not inherit a scripts object from a top-level __proto__ key', () => {
		const source = '{"__proto__":{"scripts":{"format":"inherited-command"}}}';
		const data = parseJson(source);
		expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
		expect(Object.hasOwn(data, '__proto__')).toBe(true);
		expect(data.scripts).toBeUndefined();
		expect(serializeJson(source, data)).toBe(source);
	});

	it('removes entries with their comments and keeps trailing commas', () => {
		const source = `{
	// old
	"old": true,
	"plugins": ["a", "b",],
}
`;
		const data = parseJson(source);
		delete data.old;
		data.plugins.push('c');

		expect(serializeJson(source, data)).toBe(`{
	"plugins": ["a", "b", "c"],
}
`);
	});

	it('expands an inline array once it no longer fits on one line', () => {
		const source = `{
	"recommendations": ["svelte.svelte-vscode"]
}`;
		const data = parseJson(source);
		data.recommendations.push('esbenp.prettier-vscode', 'dbaeumer.vscode-eslint');

		expect(serializeJson(source, data)).toBe(`{
	"recommendations": [
		"svelte.svelte-vscode",
		"esbenp.prettier-vscode",
		"dbaeumer.vscode-eslint"
	]
}`);
	});
});

describe('arrayUpsert', () => {
	it('append', () => {
		const data = { a: ['b'] };
		arrayUpsert(data, 'a', 'c');
		expect(data).toEqual({ a: ['b', 'c'] });
	});

	it('prepend', () => {
		const data = { a: ['b'] };
		arrayUpsert(data, 'a', 'c', { mode: 'prepend' });
		expect(data).toEqual({ a: ['c', 'b'] });
	});

	it('create', () => {
		const data = { a: ['b'] };
		arrayUpsert(data, 'z', 'c');
		expect(data).toEqual({ a: ['b'], z: ['c'] });
	});

	it('no change', () => {
		const data = { a: ['b', 'c'] };
		arrayUpsert(data, 'a', 'b');
		expect(data).toEqual({ a: ['b', 'c'] });
	});
});

describe('objectUpsert', () => {
	it('create', () => {
		const data = {};
		packageScriptsUpsert(data, 'lint', 'cmd');
		expect(data).toEqual({ scripts: { lint: 'cmd' } });
	});

	it('add', () => {
		const data = { scripts: { lint: 'b' } };
		packageScriptsUpsert(data, 'lint', 'cmd');
		expect(data).toEqual({ scripts: { lint: 'b && cmd' } });
	});

	it('add many', () => {
		const data = { scripts: { lint: 'eslint .' } };
		packageScriptsUpsert(data, 'lint', 'prettier .');
		packageScriptsUpsert(data, 'lint', 'eslint .'); // should not add duplicate
		expect(data).toEqual({ scripts: { lint: 'eslint . && prettier .' } });
	});

	it('prepend', () => {
		const data = { scripts: { lint: 'eslint .' } };
		packageScriptsUpsert(data, 'lint', 'prettier .', { mode: 'prepend' });
		expect(data).toEqual({ scripts: { lint: 'prettier . && eslint .' } });
	});

	it('ignores inherited scripts when updating a command', () => {
		const scripts = Object.create({ format: 'inherited-command' });
		const data = { scripts };
		packageScriptsUpsert(data, 'format', 'prettier --write .');
		expect(Object.hasOwn(scripts, 'format')).toBe(true);
		expect(scripts.format).toBe('prettier --write .');
	});

	it('ignores an inherited scripts object', () => {
		const data = Object.create({ scripts: { format: 'inherited-command' } });
		packageScriptsUpsert(data, 'format', 'prettier --write .');
		expect(Object.hasOwn(data, 'scripts')).toBe(true);
		expect(data.scripts).toEqual({ format: 'prettier --write .' });
	});
});
