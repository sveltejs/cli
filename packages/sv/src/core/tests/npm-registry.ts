import { describe, expect, it } from 'vitest';
import {
	npmPackageUrl,
	parseImportPath,
	parseNpmSpecifier,
	registryPackageUrl
} from '../npm-registry.ts';

describe('parseNpmSpecifier', () => {
	it.each([
		// [specifier, packageName, tag]
		['name', 'name', 'latest'],
		['name@1.2.3', 'name', '1.2.3'],
		['name@beta', 'name', 'beta'],
		['@scope', '@scope/sv', 'latest'],
		['@scope/name', '@scope/name', 'latest'],
		['@scope/name@1.2.3', '@scope/name', '1.2.3']
	])('parses %s', (specifier, packageName, tag) => {
		expect(parseNpmSpecifier(specifier)).toEqual({ packageName, tag });
	});
});

describe('parseImportPath', () => {
	it.each([
		// [importPath, packageName, tag]
		['name', 'name', 'latest'],
		['name/subpath', 'name', 'latest'],
		['name@1.2.3/subpath', 'name', '1.2.3'],
		['@scope/name', '@scope/name', 'latest'],
		['@scope/name/subpath', '@scope/name', 'latest'],
		['@scope/name@1.2.3/subpath', '@scope/name', '1.2.3']
	])('parses %s', (importPath, packageName, tag) => {
		expect(parseImportPath(importPath)).toEqual({ packageName, tag });
	});
});

describe('url builders', () => {
	it('builds npm and registry urls', () => {
		expect(npmPackageUrl('@scope/name')).toBe('https://www.npmjs.com/package/@scope/name');
		expect(registryPackageUrl('@scope/name', '1.2.3')).toBe(
			'https://registry.npmjs.org/@scope/name/1.2.3'
		);
	});
});
