import process from 'node:process';

/**
 * The CLI prints through clack, which writes directly to `process.stdout`.
 * Vitest's `--silent` only intercepts `console.*`, so in-process invocations
 * would otherwise leak CLI output (prompt trees, spinners, ANSI cursor codes)
 * into the test logs. Silence it while the invocation runs and only surface
 * the captured output if it fails.
 */
export async function silenceOutput<T>(fn: () => Promise<T>): Promise<T> {
	const originalStdout = process.stdout.write;
	const originalStderr = process.stderr.write;
	const captured: string[] = [];
	const stub = (chunk: Uint8Array | string): boolean => {
		captured.push(chunk.toString());
		return true;
	};
	process.stdout.write = stub;
	process.stderr.write = stub;
	try {
		return await fn();
	} catch (error) {
		const output = captured.join('');
		if (output.length > 0) {
			(error as Error).message += `\n\n--- captured CLI output ---\n${output}`;
		}
		throw error;
	} finally {
		process.stdout.write = originalStdout;
		process.stderr.write = originalStderr;
	}
}
