import type { HandleServerError } from '@sveltejs/kit/hooks';

export const handleError: HandleServerError = (input) => {
	let { error, event } = input;

	let { status: code, message } = input.kind === 'unknown'
		? { status: 500, message: 'Internal Error' }
		: input.error;

	console.error(event.url, code, error);
	if (code === 404) message = 'Not found';
	return { message };
};

export function handle({ event, resolve }) {
	return resolve(event);
}
