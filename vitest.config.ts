import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		projects: [
			'packages/sv/src/migrate/vitest.config.ts',
			'packages/sv/src/cli/vitest.config.ts',
			'packages/sv/src/core/vitest.config.ts',
			'packages/sv/src/addons/vitest.config.ts',
			'packages/sv/src/templates/vitest.config.ts',
			'packages/sv-utils/src/vitest.config.ts'
		]
	}
});
