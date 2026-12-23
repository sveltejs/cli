import type { HandleServerError } from '@sveltejs/kit/hooks';

export const handleError: HandleServerError = ({ error, event, status: code, message }) => {
	console.error(event.url, code, error);
	if (code === 404) message = 'Not found';
	return { message };
};

export function handle({ event, resolve }) {
	return resolve(event);
}
