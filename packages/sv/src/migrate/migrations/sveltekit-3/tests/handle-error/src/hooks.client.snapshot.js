export function handleError(input) {
	if ((input.kind === 'unknown' ? 500 : input.error.status) === 404) return { message: 'Not found' };

	const { status } = input.kind === 'unknown'
		? { status: 500, message: 'Internal Error' }
		: input.error;

	console.log(status, input.error, input.event);
	const report = (input) => console.log(input.message);
	report(input.error);

	return {
		message: input.kind === 'unknown' ? 'Internal Error' : input.error.message,
		code: input.kind === 'unknown' ? 500 : input.error.status
	};
}
