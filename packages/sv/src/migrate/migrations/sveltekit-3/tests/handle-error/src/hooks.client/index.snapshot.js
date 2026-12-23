export function handleError(
	/** @type {Parameters<import('@sveltejs/kit/hooks').HandleClientError>[0]} */ input
) {
	let { status } = input.kind === 'unknown' ? { status: 500 } : input.error;

	if (status === 404) return { message: 'Not found' };
}
