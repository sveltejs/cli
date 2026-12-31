/** @param {Parameters<import('@sveltejs/kit/hooks').HandleServerError>[0]} input */
export function handleError(input) {
	let { message } = input.kind === 'unknown' ? { message: 'Internal Error' } : input.error;

	return { message };
}
