import process from 'node:process';
import * as p from '@clack/prompts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compatibleCommunityAddons, promptCommunityAddons } from '../community-addons.ts';

// ESM namespace exports can't be spied on
vi.mock('@clack/prompts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@clack/prompts')>();
	return { ...actual, autocompleteMultiselect: vi.fn(), isCancel: vi.fn(actual.isCancel) };
});

const autocomplete = vi.mocked(p.autocompleteMultiselect);
afterEach(() => {
	autocomplete.mockReset();
	vi.restoreAllMocks();
});

const list = [
	{ name: 'a', description: 'A', sv: '^1.2.0', downloads: 1200 },
	{ name: 'b', description: 'B', sv: '^0.9.0', downloads: 50 },
	{ name: 'c', description: 'C', sv: '*', downloads: 10 },
	{ name: 'd', description: 'D', sv: '>=1.0.0', downloads: 5 }
];

describe('compatibleCommunityAddons', () => {
	it('keeps entries matching the running sv major, in order', () => {
		expect(compatibleCommunityAddons(list, '1.7.0').map((a) => a.name)).toEqual(['a', 'd']);
	});

	it('hides unparseable sv ranges', () => {
		expect(compatibleCommunityAddons(list, '1.7.0').some((a) => a.name === 'c')).toBe(false);
	});

	it('returns empty when nothing matches', () => {
		expect(compatibleCommunityAddons(list, '2.0.0')).toEqual([]);
	});

	it('reads the baked list by default', () => {
		expect(Array.isArray(compatibleCommunityAddons())).toBe(true);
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
			{ name: 'csi', description: 'A\x1b[31mred\x1b[0m', sv: '^1.0.0', downloads: 1 },
			{
				name: 'osc',
				description: 'B\x1b]8;;https://evil.example\x07link\x1b]8;;\x07',
				sv: '^1.0.0',
				downloads: 2
			},
			{ name: 'osc-st', description: 'C\x1b]0;spoofed title\x1b\\D', sv: '^1.0.0', downloads: 3 },
			{ name: 'raw', description: 'E\x1b[F\x07G\x7fH\x85I', sv: '^1.0.0', downloads: 4 }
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
