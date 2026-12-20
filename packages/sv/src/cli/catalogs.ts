import process from 'node:process';
import * as p from '@clack/prompts';
import { Option } from 'commander';
import type { ConfirmCatalogUpdates } from '../core/catalogs.ts';
import { assertPrompt } from '../core/common.ts';

export const updateCatalogsOption = new Option(
	'--update-catalogs',
	'allow updating shared dependency catalogs'
);

export function catalogConfirmation(
	command: 'migrate' | 'add',
	updateCatalogs = false
): ConfirmCatalogUpdates {
	return async ({ file, changes }) => {
		p.note([file, ...changes].join('\n'), 'Catalog updates', { format: (line) => line });
		p.log.warn('These changes affect all workspace packages using these entries.');
		if (updateCatalogs) return true;

		const message = 'Update the shared catalog and proceed?';
		const flags = command === 'migrate' ? '--confirm --update-catalogs' : '--update-catalogs';
		assertPrompt(message, `Rerun with ${flags} to skip the confirmation.`);
		const proceed = await p.confirm({ message, initialValue: false });
		if (proceed !== true) {
			p.cancel('Operation cancelled.');
			process.exit(1);
		}
		return true;
	};
}
