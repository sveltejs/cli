import process from 'node:process';
import * as p from '@clack/prompts';
import { downloadJson } from '@sveltejs/sv-utils';
import { stripControlChars } from './common.ts';
import type { AddonInput } from './config.ts';
import { getBlocklist, isBlocklisted, REGEX_NPM_NAME } from './npm-registry.ts';
import { stripAnsi } from './vendor/strip-ansi.js';

/** `downloads` is weekly. */
export type CommunityAddon = { name: string; description: string; downloads: number };

// some packages publish their README's HTML as the description
const REGEX_HTML_TAG = /<[^<>]*>/g;

// fetched at runtime, so a newly published add-on shows up without an `sv` release
const SEARCH_URL = 'https://registry.npmjs.org/-/v1/search?text=keywords:sv-add&size=250';

type SearchResponse = {
	objects: Array<{
		package: { name?: unknown; description?: unknown };
		downloads?: { weekly?: number };
	}>;
};

const compact = new Intl.NumberFormat('en', { notation: 'compact' });

// community descriptions are untrusted npm metadata, so sanitize them before
// they reach the terminal
function sanitizeDescription(description: string): string {
	return stripControlChars(stripAnsi(description)).trim();
}

/**
 * Live list from the npm registry. It carries no compatibility metadata, so
 * `sv`-version, deprecation and peer-dependency checks happen later, when the
 * selected add-on's package metadata is fetched.
 */
export async function fetchCommunityAddons(): Promise<CommunityAddon[]> {
	const [search, blocklist] = await Promise.all([
		downloadJson(SEARCH_URL) as Promise<SearchResponse>,
		getBlocklist()
	]);

	return search.objects
		.filter(({ package: pkg }) => {
			return (
				typeof pkg.name === 'string' &&
				REGEX_NPM_NAME.test(pkg.name) &&
				!isBlocklisted(blocklist, pkg.name)
			);
		})
		.map(({ package: pkg, downloads }) => ({
			name: pkg.name as string,
			description: (typeof pkg.description === 'string' ? pkg.description : '')
				.replaceAll(REGEX_HTML_TAG, '')
				.trim(),
			downloads: downloads?.weekly ?? 0
		}))
		.sort((a, b) => b.downloads - a.downloads);
}

export async function promptCommunityAddons(list: CommunityAddon[]): Promise<AddonInput[]> {
	const selected = await p.autocompleteMultiselect({
		message: 'Which community add-ons would you like to add?',
		options: list.map(({ name, description, downloads }) => ({
			value: name,
			label: name,
			hint: `${sanitizeDescription(description)} · ${compact.format(downloads)}/wk`
		})),
		required: false
	});
	if (p.isCancel(selected)) {
		p.cancel('Operation cancelled.');
		process.exit(1);
	}
	return selected.map((specifier) => ({ specifier, options: [] }));
}
