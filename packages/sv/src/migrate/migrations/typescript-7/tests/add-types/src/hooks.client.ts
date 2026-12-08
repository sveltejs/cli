export const handleError = ({ error }) => {
	console.error(error);
	return { message: 'Client Error' };
};
