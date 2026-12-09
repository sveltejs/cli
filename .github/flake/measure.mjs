// temporary: rebuild every generated libsql project repeatedly, with and without
// preloading @libsql/client in the main thread, and count 0xC0000005 crashes
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = 'packages/sv/.test-output/addons';
const rounds = Number(process.env.ROUNDS ?? 15);
const dirs = [];
for (const addon of fs.readdirSync(root)) {
	for (const d of fs.readdirSync(path.join(root, addon))) {
		const p = path.join(root, addon, d, 'package.json');
		if (!fs.existsSync(p)) continue;
		const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
		if (pkg.dependencies?.['@libsql/client'] || pkg.devDependencies?.['@libsql/client'])
			dirs.push(path.dirname(p));
	}
}
console.log('projects:', dirs);

const build = (cwd, preload) =>
	new Promise((resolve) => {
		const env = { ...process.env };
		if (preload) env.NODE_OPTIONS = '--import=@libsql/client';
		else delete env.NODE_OPTIONS;
		const child = spawn('pnpm', ['build'], { cwd, env, shell: true, stdio: 'ignore' });
		child.on('exit', (code) => resolve(code));
	});

const stats = { plain: { runs: 0, crash: 0, other: 0 }, preload: { runs: 0, crash: 0, other: 0 } };
for (let i = 0; i < rounds; i++) {
	for (const variant of i % 2 ? ['preload', 'plain'] : ['plain', 'preload']) {
		// build all projects concurrently, like the test suite does
		const codes = await Promise.all(dirs.map((d) => build(d, variant === 'preload')));
		for (const code of codes) {
			stats[variant].runs++;
			if (code === 3221225477) stats[variant].crash++;
			else if (code !== 0) stats[variant].other++;
		}
		console.log(`round ${i + 1} ${variant}: ${codes.join(' ')}`);
	}
}
console.log(JSON.stringify(stats));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY ?? 'summary.md', `\n\`${JSON.stringify(stats)}\`\n`);
