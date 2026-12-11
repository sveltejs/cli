import * as fs from 'node:fs';
import path from 'node:path';
import * as find from 'empathic/find';
import { expect, test } from 'vitest';
import { create } from '../index.ts';
import {
	detectPlaygroundDependencies,
	downloadPlaygroundData,
	parsePlaygroundUrl,
	setupPlaygroundProject,
	validatePlaygroundUrl
} from '../playground.ts';

const ROOT = path.dirname(find.up('pnpm-workspace.yaml', { cwd: import.meta.dirname })!);
const TEST_DIR = path.resolve(ROOT, 'packages', 'sv', '.test-output', 'playground');

test.for([
	{ input: 'https://svelte.dev/playground/628f435d787a465f9c1f1854134d6f70/', valid: true },
	{ input: 'https://svelte.dev/playground/hello-world', valid: true },
	{
		input:
			'https://svelte.dev/playground/a7aa9fd8daf445dcabd31b6aa6b1946f#H4sIAAAAAAAACm2Oz06EMBDGX2WcmCxEInKtQOLNdxAPhc5mm63Thg67moZ3NwU3e_H6_b5_CVl_ESp8J-c8XP3sDBRkrJApscKjdRRRfSSUn5B9WcDqlnoL4TleyEnWRh3pP33yLMQSUWEbp9kG6QcexJFAtkMHj1G0UHHY5g_l6w1PfmG585dM2vrewe2p6ffnKVetOpqHtj41O7QcFoHRslEX7RbqdhPU_cDtuIh4Bs-Ts9O5S0UJXf-3-NRBs24nNxgVpA2seX4P9gNjhULfgkrmhdbPCkVbd7VsUB21i7T-Akpv1IhdAQAA',
		valid: true
	},
	{ input: 'test', valid: false },
	{ input: 'google.com', valid: false },
	{ input: 'https://google.com', valid: false },
	{ input: 'https://google.com/playground/123', valid: false },
	{ input: 'https://svelte.dev/docs/cli', valid: false },
	{ input: 'https://svelte.dev/playground/hello-world?version=pr-16711', valid: true }
])('validate playground url $input', (data) => {
	const isValid = validatePlaygroundUrl(data.input);

	expect(isValid).toBe(data.valid);
});

test.for([
	{
		url: 'https://svelte.dev/playground/628f435d787a465f9c1f1854134d6f70/',
		expected: {
			playgroundId: '628f435d787a465f9c1f1854134d6f70',
			hash: undefined,
			version: undefined
		}
	},
	{
		url: 'https://svelte.dev/playground/hello-world',
		expected: { playgroundId: 'hello-world', hash: undefined, version: undefined }
	},
	{
		url: 'https://svelte.dev/playground/a7aa9fd8daf445dcabd31b6aa6b1946f#H4sIAAAAAAAACm2Oz06EMBDGX2WcmCxEInKtQOLNdxAPhc5mm63Thg67moZ3NwU3e_H6_b5_CVl_ESp8J-c8XP3sDBRkrJApscKjdRRRfSSUn5B9WcDqlnoL4TleyEnWRh3pP33yLMQSUWEbp9kG6QcexJFAtkMHj1G0UHHY5g_l6w1PfmG585dM2vrewe2p6ffnKVetOpqHtj41O7QcFoHRslEX7RbqdhPU_cDtuIh4Bs-Ts9O5S0UJXf-3-NRBs24nNxgVpA2seX4P9gNjhULfgkrmhdbPCkVbd7VsUB21i7T-Akpv1IhdAQAA',
		expected: {
			playgroundId: 'a7aa9fd8daf445dcabd31b6aa6b1946f',
			hash: 'H4sIAAAAAAAACm2Oz06EMBDGX2WcmCxEInKtQOLNdxAPhc5mm63Thg67moZ3NwU3e_H6_b5_CVl_ESp8J-c8XP3sDBRkrJApscKjdRRRfSSUn5B9WcDqlnoL4TleyEnWRh3pP33yLMQSUWEbp9kG6QcexJFAtkMHj1G0UHHY5g_l6w1PfmG585dM2vrewe2p6ffnKVetOpqHtj41O7QcFoHRslEX7RbqdhPU_cDtuIh4Bs-Ts9O5S0UJXf-3-NRBs24nNxgVpA2seX4P9gNjhULfgkrmhdbPCkVbd7VsUB21i7T-Akpv1IhdAQAA',
			version: undefined
		}
	},
	{
		url: 'https://svelte.dev/playground/hello-world?version=pr-16711',
		expected: { playgroundId: 'hello-world', hash: undefined, version: 'pr-16711' }
	},
	{
		url: 'https://svelte.dev/playground/hello-world?version=5.38.7',
		expected: { playgroundId: 'hello-world', hash: undefined, version: '5.38.7' }
	}
])('extract parts from playground url $url', (data) => {
	const { playgroundId, hash, svelteVersion } = parsePlaygroundUrl(data.url);

	expect(playgroundId).toBe(data.expected.playgroundId);
	expect(hash).toBe(data.expected.hash);
	expect(svelteVersion).toBe(data.expected.version);
});

test.for([
	{
		testName: 'playground id',
		playgroundId: 'hello-world',
		hash: undefined
	},
	{
		testName: 'hash',
		playgroundId: undefined,
		hash: 'H4sIAAAAAAAACm2OTU7DMBCFr2JGSG1FRMjW2JbYcQfCwnGmqlUztuJxC4pyd-SEqhu273t_M5D9QpDwjiFEcY1TGKGBow-YQX7MwD-p4ipAczO_pfScLxi4aoPN-J_uIjESZ5Cgspt8YtNTzwFZVLvQ4jGzZdzv1tXd4fWGXSzEd_5SiWrvHaROndkOz7VqeVDtqduIp1RYDJ5GebGhoN4cojU9qaEwRxKRXPDurOf9QWjzN_ekRbesD1eYpZhXsNTtLWh6ggYYvxkkTwWXzwbY-nD1NII82pBx-QXBqXEFUQEAAA=='
	}
])('download hello world playground from $testName', async (data) => {
	const playground = await downloadPlaygroundData({
		playgroundId: data.playgroundId,
		hash: data.hash
	});

	expect(playground.name).toBe('Hello world');
	expect(playground.files).toHaveLength(1);

	const file1 = playground.files[0];
	expect(file1.name).toBe('App.svelte');
	expect(file1.content).toContain('<h1>Hello {name}!</h1>');
});

test('detect dependencies from playground files', () => {
	const files = [
		{
			name: 'App.svelte',
			content: `<script>
				import { writable } from 'svelte/store';
				import changeCase from 'change-case';
				import CircleAlert from '@lucide/svelte/icons/circle-alert';
				import svelteCheck from 'svelte-check';
				import { onMount } from 'svelte';
				import Component from './Component.svelte';
				import { page } from '$app/stores';
				import { browser } from '$app/env';
				import utils from '#lib/utils.js';
			</script>`
		},
		{
			name: 'utils.js',
			content: `
				import lodash from 'lodash@1.0.0';
				import { tick } from 'svelte@5.38.7';
				import './local-file.js';
				import fs from 'node:fs';
				import { someUtil } from '#lib/utils.js';
				import kit from '@sveltejs/kit';
			`
		}
	];

	const dependencies = detectPlaygroundDependencies(files);

	// Should include external npm packages
	expect(dependencies).toContainEqual(['change-case', 'latest']);
	expect(dependencies).toContainEqual(['@lucide/svelte', 'latest']);
	expect(dependencies).toContainEqual(['lodash', '1.0.0']);
	expect(dependencies).toContainEqual(['svelte-check', 'latest']);

	// Should exclude relative imports
	expect(dependencies).not.toContainEqual(['./Component.svelte', 'latest']);
	expect(dependencies).not.toContainEqual(['./local-file.js', 'latest']);

	// Should exclude framework/built-in imports
	expect(dependencies).not.toContainEqual(['svelte/store', 'latest']);
	expect(dependencies).not.toContainEqual(['svelte', 'latest']);
	expect(dependencies).not.toContainEqual(['svelte', '5.38.7']);
	expect(dependencies).not.toContainEqual(['$app/stores', 'latest']);
	expect(dependencies).not.toContainEqual(['$app/env', 'latest']);
	expect(dependencies).not.toContainEqual(['#lib/utils', 'latest']);
	expect(dependencies).not.toContainEqual(['node:fs', 'latest']);
	expect(dependencies).not.toContainEqual(['@sveltejs/kit', 'latest']);

	// should work with array
	expect(Array.from(dependencies.keys()).length).toBe(4);
});

test('detect versioned scoped dependencies from playground files', () => {
	const files = [
		{
			name: 'App.svelte',
			content: `<script>
				import { QueryClient } from '@tanstack/svelte-query@5.0.0';
				import CircleAlert from '@lucide/svelte@0.500.0/icons/circle-alert';
			</script>`
		}
	];

	const dependencies = detectPlaygroundDependencies(files);

	expect(Array.from(dependencies)).toEqual([
		['@tanstack/svelte-query', '5.0.0'],
		['@lucide/svelte', '0.500.0']
	]);
});

test('download and convert playground e2e (svelte async)', async () => {
	const directory = path.join(TEST_DIR, 'playground-e2e-svelte-async');
	if (fs.existsSync(directory)) {
		fs.rmSync(directory, { recursive: true });
	}

	create({
		cwd: directory,
		name: 'playground-e2e-svelte-async',
		template: 'minimal',
		types: 'typescript'
	});

	const playground = await downloadPlaygroundData({
		playgroundId: '770bbef086034b9f8e337bab57efe8d8',
		hash: undefined,
		svelteVersion: '5.38.7'
	});

	setupPlaygroundProject(
		'https://svelte.dev/playground/770bbef086034b9f8e337bab57efe8d8',
		playground,
		directory,
		true
	);

	const pageFilePath = path.join(directory, 'src/routes/+page.svelte');
	const pageContent = fs.readFileSync(pageFilePath, 'utf-8');
	expect(pageContent).toContain('<App />');
	expect(pageContent).toContain('<PlaygroundLayout>');

	const playgroundLayoutPath = path.join(directory, 'src/lib/PlaygroundLayout.svelte');
	const playgroundLayoutContent = fs.readFileSync(playgroundLayoutPath, 'utf-8');
	expect(playgroundLayoutContent).toContain('localStorage.getItem');
	expect(playgroundLayoutContent).toContain('sv:theme');
	expect(playgroundLayoutContent).toContain('770bbef086034b9f8e337bab57efe8d8');
	// parse & print issue
	expect(playgroundLayoutContent).not.toContain('"{()"');
	expect(playgroundLayoutContent).not.toContain('&gt;');
	expect(playgroundLayoutContent).not.toContain('onclick="{switchTheme}"');
	expect(playgroundLayoutContent).toContain('onclick={switchTheme}');

	const packageJsonPath = path.join(directory, 'package.json');
	const packageJsonContent = fs.readFileSync(packageJsonPath, 'utf-8');
	expect(packageJsonContent).toContain('"change-case": "latest"');
	expect(packageJsonContent).toContain('"svelte": "5.38.7"');

	const viteConfigPath = path.join(directory, 'vite.config.ts');
	const viteConfigContent = fs.readFileSync(viteConfigPath, 'utf-8');
	expect(viteConfigContent).toContain('experimental: { async: true }');
});

test('download and convert playground e2e (pre svelte async)', async () => {
	const directory = path.join(TEST_DIR, 'playground-e2e-pre-svelte-async');
	if (fs.existsSync(directory)) {
		fs.rmSync(directory, { recursive: true });
	}

	create({
		cwd: directory,
		name: 'playground-e2e-pre-svelte-async',
		template: 'minimal',
		types: 'typescript'
	});

	const playground = await downloadPlaygroundData({
		playgroundId: '770bbef086034b9f8e337bab57efe8d8',
		hash: undefined,
		svelteVersion: '5.0.5'
	});

	setupPlaygroundProject(
		'https://svelte.dev/playground/770bbef086034b9f8e337bab57efe8d8',
		playground,
		directory,
		true
	);

	const packageJsonPath = path.join(directory, 'package.json');
	const packageJsonContent = fs.readFileSync(packageJsonPath, 'utf-8');
	expect(packageJsonContent).toContain('"svelte": "5.0.5"');

	const viteConfigPath = path.join(directory, 'vite.config.ts');
	const viteConfigContent = fs.readFileSync(viteConfigPath, 'utf-8');
	expect(viteConfigContent).not.toContain('experimental: { async: true }');
});
