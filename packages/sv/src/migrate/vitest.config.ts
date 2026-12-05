import { defineProject } from 'vitest/config';

export default defineProject({
	test: {
		name: 'migrate',
		include: ['**/*.spec.ts'],
		retry: 0,
		expect: {
			requireAssertions: true
		}
	}
});
