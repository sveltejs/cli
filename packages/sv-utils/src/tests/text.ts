import { describe, expect, it } from 'vitest';
import { add, set } from '../tooling/text.ts';

describe('text.add', () => {
	describe('adding entries', () => {
		it('key+value on empty content', () => {
			expect(add('', 'DATABASE_URL', { value: 'file:local.db' })).toBe(
				'DATABASE_URL=file:local.db\n'
			);
		});

		it('key-only', () => {
			expect(add('', '*.db')).toBe('*.db\n');
		});

		it('handles content without trailing newline', () => {
			expect(add('FOO=bar', 'BAZ', { value: 'qux' })).toBe('FOO=bar\nBAZ=qux\n');
		});

		it('handles content with trailing newline', () => {
			expect(add('FOO=bar\n', 'BAZ', { value: 'qux' })).toBe('FOO=bar\nBAZ=qux\n');
		});

		it('appends with the content line ending', () => {
			expect(add('a\r\n', 'test-results')).toBe('a\r\ntest-results\r\n');
		});
	});

	describe('skipping existing entries', () => {
		it('skips existing key', () => {
			const content = 'DATABASE_URL=old\n';
			expect(add(content, 'DATABASE_URL', { value: 'new' })).toBe(content);
		});

		it('skips existing key with spaces around =', () => {
			const content = 'DATABASE_URL = old\n';
			expect(add(content, 'DATABASE_URL', { value: 'new' })).toBe(content);
		});

		it('skips existing key with leading whitespace', () => {
			const content = '  DATABASE_URL=old\n';
			expect(add(content, 'DATABASE_URL', { value: 'new' })).toBe(content);
		});

		it('skips duplicate key-only entry', () => {
			const content = '*.db\n';
			expect(add(content, '*.db')).toBe(content);
		});

		it('skips a duplicate key-only entry in the middle of the file', () => {
			const content = 'a\ntest-results\nb\n';
			expect(add(content, 'test-results')).toBe(content);
		});

		it('skips a duplicate key-only entry with CRLF line endings', () => {
			const content = 'a\r\ntest-results\r\n';
			expect(add(content, 'test-results')).toBe(content);
		});

		it('adds a key-only entry when it actually matches a key', () => {
			expect(add('# test-results\n', 'test-results')).toBe('# test-results\ntest-results\n');
			expect(add('test-results-old\n', 'test-results')).toBe('test-results-old\ntest-results\n');
			expect(add('test-results/\n', 'test-results')).toBe('test-results/\ntest-results\n');
		});
	});

	describe('comments', () => {
		it('with comment prefix', () => {
			expect(
				add('', 'DATABASE_URL', {
					value: '"libsql://..."',
					comment: 'Replace with your DB credentials!'
				})
			).toBe('# Replace with your DB credentials!\nDATABASE_URL="libsql://..."\n');
		});

		it('with comment after (mode: append)', () => {
			expect(
				add('', 'DATABASE_URL', {
					value: '"libsql://..."',
					comment: [{ text: 'adjust as needed', mode: 'append' }]
				})
			).toBe('DATABASE_URL="libsql://..."\n# adjust as needed\n');
		});

		it('with comment before and after', () => {
			expect(
				add('', 'DATABASE_URL', {
					value: '"libsql://..."',
					comment: ['before', { text: 'after', mode: 'append' }]
				})
			).toBe('# before\nDATABASE_URL="libsql://..."\n# after\n');
		});

		it('with comment as string array (all prepend)', () => {
			expect(
				add('', 'DATABASE_URL', {
					value: '"libsql://..."',
					comment: ['line 1', 'line 2']
				})
			).toBe('# line 1\n# line 2\nDATABASE_URL="libsql://..."\n');
		});
	});

	describe('separator', () => {
		it('with separator adds blank line before', () => {
			expect(add('FOO=bar\n', 'BAZ', { value: 'qux', separator: true })).toBe('FOO=bar\n\nBAZ=qux\n');
		});

		it('with separator on empty content does not add blank line', () => {
			expect(add('', 'FOO', { value: 'bar', separator: true })).toBe('FOO=bar\n');
		});

		it('with separator and comment', () => {
			expect(add('FOO=bar\n', 'BAZ', { value: 'qux', separator: true, comment: 'New section' })).toBe(
				'FOO=bar\n\n# New section\nBAZ=qux\n'
			);
		});
	});
});

describe('text.set', () => {
	it('replaces existing key value', () => {
		expect(set('# db\nDATABASE_URL=old\nFOO=bar\n', 'DATABASE_URL', { value: 'new' })).toBe(
			'# db\nDATABASE_URL=new\nFOO=bar\n'
		);
	});

	it('appends missing key', () => {
		expect(set('FOO=bar\n', 'BAZ', { value: 'qux' })).toBe('FOO=bar\nBAZ=qux\n');
	});

	it('preserves CRLF line endings', () => {
		expect(set('PORT=3000\r\nOTHER=1\r\n', 'PORT', { value: '5173' })).toBe(
			'PORT=5173\r\nOTHER=1\r\n'
		);
	});
});
