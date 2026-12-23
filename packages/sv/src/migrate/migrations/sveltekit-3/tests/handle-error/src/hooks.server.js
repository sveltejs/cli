/** @param {Parameters<import('@sveltejs/kit/hooks').HandleServerError>[0]} args */
export function handleError({ message }) {
	return { message };
}
