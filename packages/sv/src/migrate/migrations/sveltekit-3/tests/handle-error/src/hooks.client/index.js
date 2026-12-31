export function handleError(
	/** @type {Parameters<import('@sveltejs/kit/hooks').HandleClientError>[0]} */ { status }
) {
	if (status === 404) return { message: 'Not found' };
}
