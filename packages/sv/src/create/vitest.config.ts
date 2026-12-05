import { defineProject } from 'vitest/config';

export default defineProject({
	test: {
		name: 'create',
		include: ['tests/*.ts'],
		retry: 0
	}
});
