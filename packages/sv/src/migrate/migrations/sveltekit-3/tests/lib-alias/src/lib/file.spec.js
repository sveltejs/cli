import { vi } from 'vitest';

vi.mock('$lib/file', () => import('$lib/ts'));
vi.mock('$lib/index', () => ({ default: 'mocked' }));

const load = (name) => [import('$lib/' + name), import("$lib/file"), import('$lib/ts')];
