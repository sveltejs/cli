import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = ({ error }) => {
	console.error(error);
	return { message: 'Client Error' };
};
