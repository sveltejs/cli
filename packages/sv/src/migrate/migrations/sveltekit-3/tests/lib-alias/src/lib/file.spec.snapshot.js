import { vi } from 'vitest';

vi.mock('#lib/file.js', () => import('#lib/ts.ts'));
vi.mock('#lib/index/index.js', () => ({ default: 'mocked' }));

const load = (name) => [import('#lib/' + name), import("#lib/file.js"), import('#lib/ts.ts')];
