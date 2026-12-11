import fs from 'node:fs';
import path from 'node:path';
import { styleText } from 'node:util';

/**
 * Updates the dependency versions in the source files under `packages/sv/src/<sourceDir>`.
 * @param {string} sourceDir
 */
async function updateSourceDependencies(sourceDir) {
	const basePath = path.resolve('packages', 'sv', 'src', sourceDir);
	const sourceFiles = fs
		.readdirSync(basePath, { withFileTypes: true })
		.filter((item) => item.isFile())
		.map((item) => item.name)
		.filter((x) => x !== 'node_modules' && !x.startsWith('_'));

	for (const sourceFile of sourceFiles) {
		const filePath = path.join(basePath, sourceFile);
		if (!fs.existsSync(filePath)) continue;

		console.log(`Checking deps for ${styleText(['cyanBright', 'bold'], sourceFile)}`);

		let content = fs.readFileSync(filePath, { encoding: 'utf8' });

		// regex to extract package name and version from `sv.dependency` and `sv.devDependency`
		const svDepRegex = /sv\.(?:dependency|devDependency)\('([^']+)',\s*'([^']+)'\)/g;
		// regex to extract from object literal properties `{ package: '...', version: '...' }` (ex: tailwind add-on)
		const objectLiteralRegex = /package:\s*'([^']+)',\s*version:\s*'([^']+)'/g;
		// regex to extract from comments `/* update-deps: <package-name> */ '<version>'` (for any custom cases, ex: common constants)
		const commentRegex = /\/\*\s*update-deps:\s*(\S+)\s*\*\/\s*'([^']+)'/g;

		const svDepMatches = Array.from(content.matchAll(svDepRegex));
		const objectLiteralMatches = Array.from(content.matchAll(objectLiteralRegex));
		const commentMatches = Array.from(content.matchAll(commentRegex));

		content = await replaceDeps(content, svDepMatches);
		content = await replaceDeps(content, objectLiteralMatches);
		content = await replaceDeps(content, commentMatches);

		fs.writeFileSync(filePath, content);
	}
}

/**
 * Template definitions declare their dependencies on `base` as
 * `dependencies`/`devDependencies` records (and playground adds dynamic
 * `sv.dependency` calls), so they get the same treatment as add-on files.
 */
async function updateTemplateDependencies() {
	const templatesBasePath = path.resolve('packages', 'sv', 'src', 'templates');
	const templateFiles = fs
		.readdirSync(templatesBasePath, { withFileTypes: true })
		.filter((item) => item.isFile())
		.map((item) => item.name)
		.filter((x) => x.endsWith('.ts'));

	for (const templateFile of templateFiles) {
		const filePath = `${templatesBasePath}/${templateFile}`;

		console.log(`Checking deps for ${styleText(['cyanBright', 'bold'], templateFile)} template`);

		let content = fs.readFileSync(filePath, { encoding: 'utf8' });

		// regex to extract package name and version from `sv.dependency` and `sv.devDependency`
		const svDepRegex = /sv\.(?:dependency|devDependency)\('([^']+)',\s*'([^']+)'\)/g;
		// regex to extract from the `dependencies`/`devDependencies` records: `{ 'package': '^1.0.0' }`
		const depsRecordRegex = /'([^']+)':\s*'(\^\d[^']*)'/g;

		const svDepMatches = Array.from(content.matchAll(svDepRegex));
		const depsRecordMatches = Array.from(content.matchAll(depsRecordRegex));

		content = await replaceDeps(content, svDepMatches);
		content = await replaceDeps(content, depsRecordMatches);

		fs.writeFileSync(filePath, content);
	}
}

/**
 * Replaces the matched versions with their latest.
 * @param {string} content
 * @param {RegExpExecArray[]} matches
 * @returns {Promise<string>}
 */
async function replaceDeps(content, matches) {
	for (const match of matches) {
		const [fullMatch, name, version] = match;
		const newVersion = `^${await getLatestVersion(name)}`;
		const updatedMatch = fullMatch.replace(version, newVersion);
		if (fullMatch !== updatedMatch) {
			content = content.replace(fullMatch, updatedMatch);
			console.log(
				`  - ${styleText('blue', name + ':').padEnd(40)} ${styleText('red', version.padEnd(7))} -> ${styleText('green', newVersion)}`
			);
		}
	}
	return content;
}

/**
 * @param {string} basePath
 * @param {string} fileName
 * @param {string} type
 */
async function updatePackageFiles(basePath, fileName, type) {
	const fullBasePath = path.resolve(basePath);
	const folders = fs
		.readdirSync(fullBasePath, { withFileTypes: true })
		.filter((item) => item.isDirectory())
		.map((item) => item.name);

	for (const folder of folders) {
		const filePath = path.join(fullBasePath, folder, fileName);
		if (!fs.existsSync(filePath)) continue;

		console.log(`Checking deps for ${styleText(['cyanBright', 'bold'], folder)} ${type}`);

		const content = fs.readFileSync(filePath, { encoding: 'utf8' });
		/** @type {{ dependencies?: Record<string, string>, devDependencies?: Record<string, string> }} */
		const packageJson = JSON.parse(content);

		let hasUpdates = false;

		// Check dependencies
		if (packageJson.dependencies) {
			for (const [packageName, currentVersion] of Object.entries(packageJson.dependencies)) {
				// Skip if version doesn't start with ^ (not a caret range)
				if (!currentVersion.startsWith('^')) continue;

				const latestVersion = await getLatestVersion(packageName);
				const newVersion = `^${latestVersion}`;

				if (currentVersion !== newVersion) {
					packageJson.dependencies[packageName] = newVersion;
					hasUpdates = true;
					console.log(
						`  - ${styleText('blue', packageName + ':').padEnd(40)} ${styleText('red', currentVersion.padEnd(7))} -> ${styleText('green', newVersion)} (dependency)`
					);
				}
			}
		}

		// Check devDependencies
		if (packageJson.devDependencies) {
			for (const [packageName, currentVersion] of Object.entries(packageJson.devDependencies)) {
				// Skip if version doesn't start with ^ (not a caret range)
				if (!currentVersion.startsWith('^')) continue;

				const latestVersion = await getLatestVersion(packageName);
				const newVersion = `^${latestVersion}`;

				if (currentVersion !== newVersion) {
					packageJson.devDependencies[packageName] = newVersion;
					hasUpdates = true;
					console.log(
						`  - ${styleText('blue', packageName + ':').padEnd(40)} ${styleText('red', currentVersion.padEnd(7))} -> ${styleText('green', newVersion)} (devDependency)`
					);
				}
			}
		}

		if (!packageJson.dependencies && !packageJson.devDependencies) {
			console.log(`  - No dependencies or devDependencies found in ${folder}`);
			continue;
		}

		if (hasUpdates) {
			// Write back the updated package.json with proper formatting
			const updatedContent = JSON.stringify(packageJson, null, '\t') + '\n';
			fs.writeFileSync(filePath, updatedContent);
		}
	}
}

/**
 * Gets the latest version of given package from the npm registry.
 * `node@<major>` is resolved from the official dist index instead.
 * @param {string} name
 * @returns {Promise<string>}
 */
async function getLatestVersion(name) {
	if (name.startsWith('node@')) {
		const [, major] = name.split('@');
		const response = await fetch('https://nodejs.org/dist/index.json');
		const releases = await response.json();
		// the dist index is ordered newest-first
		const latest = releases.find((/** @type {{ version: string }} */ release) =>
			release.version.startsWith(`v${major}.`)
		);
		if (!latest) throw new Error(`No node release found for major ${major}`);
		return latest.version.slice(1);
	}
	const response = await fetch(`https://registry.npmjs.org/${name}/latest`);
	const json = await response.json();
	return json.version;
}

/**
 * Fetches a single file from a GitHub repo's default branch.
 * @param {string} repo ex: 'sveltejs/ai-tools'
 * @param {string} filePath path from the repo root, ex: 'tools/instructions/AGENTS.md'
 * @param {string} dest local file path to write to
 */
async function fetchGitHubFile(repo, filePath, dest) {
	const response = await fetch(`https://raw.githubusercontent.com/${repo}/main/${filePath}`);
	fs.mkdirSync(path.dirname(dest), { recursive: true });
	fs.writeFileSync(dest, await response.text());
}

/**
 * Mirrors a GitHub directory into a local one, recursing into subdirectories.
 * @param {string} repo ex: 'sveltejs/ai-tools'
 * @param {string} dir path from the repo root, ex: 'tools/skills'
 * @param {string} dest local directory to mirror into
 */
async function fetchGitHubDir(repo, dir, dest) {
	console.log(`Fetching ${styleText(['cyanBright', 'bold'], dir)} from ${repo}`);
	const stripPrefix = `${dir}/`;

	/**
	 * @param {string} apiUrl
	 */
	async function walk(apiUrl) {
		const entries = await (await fetch(apiUrl)).json();
		for (const entry of entries) {
			if (entry.type === 'dir') {
				await walk(entry.url);
				continue;
			}
			const relative = entry.path.replace(stripPrefix, '');
			console.log(`  - fetching: ${styleText('blue', relative)}`);
			await fetchGitHubFile(repo, entry.path, path.resolve(dest, relative));
		}
	}

	await walk(`https://api.github.com/repos/${repo}/contents/${dir}`);
}

async function main() {
	await updateSourceDependencies('addons');
	await updateSourceDependencies('core');
	await updateTemplateDependencies();

	// Update template package.json files
	await updatePackageFiles('packages/sv/src/templates', 'package.json', 'template');

	const aiToolsBase = path.resolve('packages', 'sv', 'src', 'addons', 'ai-tools');
	const aiToolsRepo = 'sveltejs/ai-tools';

	await fetchGitHubFile(
		aiToolsRepo,
		'tools/instructions/AGENTS.md',
		path.resolve(aiToolsBase, 'mcp/AGENTS.md')
	);
	await fetchGitHubDir(aiToolsRepo, 'tools/skills', path.resolve(aiToolsBase, 'skills'));
	await fetchGitHubDir(aiToolsRepo, 'tools/agents', path.resolve(aiToolsBase, 'agents'));
}

await main();
