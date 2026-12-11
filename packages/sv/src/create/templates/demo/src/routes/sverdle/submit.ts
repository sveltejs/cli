import type { SubmitFunction } from '$app/forms';

/**
 * Send the form to the actions in `+page.server.ts`
 * @param {(valid: boolean) => void} onresult called with whether the guess was a valid word
 * @returns {import('$app/forms').SubmitFunction}
 */
export function submit(onresult: (valid: boolean) => void): SubmitFunction {
	return () => {
		// prevent default callback from resetting the form
		return async ({ result, update }) => {
			onresult(result.type !== 'failure');
			await update({ reset: false });
		};
	};
}
