export function handleError(input) {
	if (input?.status === 404) return { message: 'Not found' };
	const { status } = input;
	console.log(status, input.error, input.event);
	const report = (input) => console.log(input.message);
	report(input.error);
	return { message: input.message, code: input.status };
}
