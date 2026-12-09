import process from 'node:process';
import * as p from '@clack/prompts';
import * as svUtils from '@sveltejs/sv-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCommunityAddons, promptCommunityAddons } from '../community-addons.ts';
import { getBlocklist } from '../npm-registry.ts';

// ESM namespace exports can't be spied on
vi.mock('@sveltejs/sv-utils', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@sveltejs/sv-utils')>();
	return { ...actual, downloadJson: vi.fn() };
});

vi.mock('@clack/prompts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@clack/prompts')>();
	return { ...actual, autocompleteMultiselect: vi.fn(), isCancel: vi.fn(actual.isCancel) };
});

vi.mock('../npm-registry.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../npm-registry.ts')>();
	return { ...actual, getBlocklist: vi.fn() };
});

const downloadJson = vi.mocked(svUtils.downloadJson);
const blocklist = vi.mocked(getBlocklist);
const autocomplete = vi.mocked(p.autocompleteMultiselect);
afterEach(() => {
	downloadJson.mockReset();
	blocklist.mockReset();
	autocomplete.mockReset();
	vi.restoreAllMocks();
});

// the blocklist is fetched from GitHub, the search from the npm registry
function mockRegistry(objects: unknown[], blocked: string[] = []) {
	blocklist.mockResolvedValue({ npm_names: blocked });
	downloadJson.mockResolvedValue({ objects });
}

const list = [
	{ name: 'a', description: 'A', downloads: 1200 },
	{ name: 'b', description: 'B', downloads: 50 },
	{ name: 'c', description: 'C', downloads: 10 }
];

describe('fetchCommunityAddons', () => {
	it('sorts by weekly downloads and strips HTML from descriptions', async () => {
		mockRegistry([
			{ package: { name: 'b', description: 'B<href>html' }, downloads: { weekly: 5 } },
			{ package: { name: 'a', description: 'A' }, downloads: { weekly: 1200 } }
		]);
		expect(await fetchCommunityAddons()).toEqual([
			{ name: 'a', description: 'A', downloads: 1200 },
			{ name: 'b', description: 'Bhtml', downloads: 5 }
		]);
	});

	it('drops invalid npm names and blocklisted packages', async () => {
		mockRegistry(
			[
				{ package: { name: '-leading-flag', description: 'A' }, downloads: { weekly: 9 } },
				{ package: { name: 'not an npm name', description: 'B' }, downloads: { weekly: 8 } },
				{ package: { description: 'C' }, downloads: { weekly: 7 } },
				{ package: { name: 'blocked', description: 'D' }, downloads: { weekly: 6 } },
				{ package: { name: 'kept', description: 'E' }, downloads: { weekly: 1 } }
			],
			['blocked']
		);
		expect(await fetchCommunityAddons()).toEqual([
			{ name: 'kept', description: 'E', downloads: 1 }
		]);
	});

	it('defaults missing downloads and descriptions', async () => {
		mockRegistry([{ package: { name: 'bare' } }]);
		expect(await fetchCommunityAddons()).toEqual([{ name: 'bare', description: '', downloads: 0 }]);
	});
});

describe('promptCommunityAddons', () => {
	it('prompts with download hints and returns add-on inputs', async () => {
		autocomplete.mockResolvedValue(['a']);
		expect(await promptCommunityAddons(list.slice(0, 1))).toEqual([
			{ specifier: 'a', options: [] }
		]);
		const [{ options }] = autocomplete.mock.calls[0];
		expect(Array.isArray(options) && options[0]).toMatchObject({
			value: 'a',
			label: 'a',
			hint: 'A · 1.2K/wk'
		});
	});

	it('strips terminal escapes and control characters from hints', async () => {
		const malicious = [
			{ name: 'csi', description: 'A\x1b[31mred\x1b[0m', downloads: 1 },
			{
				name: 'osc',
				description: 'B\x1b]8;;https://evil.example\x07link\x1b]8;;\x07',
				downloads: 2
			},
			{ name: 'osc-st', description: 'C\x1b]0;spoofed title\x1b\\D', downloads: 3 },
			{ name: 'raw', description: 'E\x1b[F\x07G\x7fH\x85I', downloads: 4 }
		];
		autocomplete.mockResolvedValue([]);
		await promptCommunityAddons(malicious);

		const [{ options }] = autocomplete.mock.calls[0];
		expect(Array.isArray(options)).toBe(true);
		const hints = (options as Array<{ hint?: string }>).map((o) => o.hint);
		expect(hints).toEqual(['Ared · 1/wk', 'Blink · 2/wk', 'CD · 3/wk', 'EGHI · 4/wk']);
		for (const hint of hints) {
			// eslint-disable-next-line no-control-regex -- verifying control characters were stripped
			expect(hint).not.toMatch(/[\x00-\x1f\x7f\x80-\x9f]/);
		}
	});

	it('exits on cancel', async () => {
		autocomplete.mockResolvedValue([]);
		vi.mocked(p.isCancel).mockReturnValueOnce(true);
		const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
		await promptCommunityAddons(list);
		expect(exit).toHaveBeenCalledWith(1);
	});
});
