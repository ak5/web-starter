#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
	cpSync,
	existsSync,
	lstatSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { makeReplacer, walkReplace } from './branding.mjs';

for (const key of [
	'GIT_DIR',
	'GIT_WORK_TREE',
	'GIT_COMMON_DIR',
	'GIT_INDEX_FILE',
	'GIT_PREFIX',
	'GIT_OBJECT_DIRECTORY',
	'GIT_ALTERNATE_OBJECT_DIRECTORIES',
	'GIT_GRAFT_FILE',
	'GIT_SHALLOW_FILE'
])
	delete process.env[key];

const upstream = 'https://github.com/ak5/web-starter.git';
const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const parent = dirname(root);
const args = process.argv.slice(2);
const usage =
	'node my-app/scripts/init.mjs [--scope @company] [--slug myapp] [--mobile] [--no-oauth] [--ci none|github] [--cloudflare none|local|github] [--hosted-dev] [--staging] [--previews] [--non-interactive]';
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
	console.log(usage);
	process.exit(0);
}

function removeOAuthOverlay(ROOT) {
	rmSync(join(ROOT, 'packages/api/src/routes/oauth'), { recursive: true, force: true });
	rmSync(join(ROOT, 'packages/api/src/lib/oauth'), { recursive: true, force: true });
	const appPath = join(ROOT, 'packages/api/src/app.ts');
	if (existsSync(appPath)) {
		const out = readFileSync(appPath, 'utf8')
			.split('\n')
			.filter(
				(line) =>
					!line.includes('import { oauthRoutes }') &&
					!line.includes(".route('/oauth', oauthRoutes)")
			)
			.join('\n');
		writeFileSync(appPath, out);
	}
	const authOptionsPath = join(ROOT, 'packages/api/src/lib/auth-prelogin.ts');
	if (existsSync(authOptionsPath)) {
		const authOptions = readFileSync(authOptionsPath, 'utf8')
			.replace("import { isDiscordConfigured } from './discord-config';\n", '')
			.replace('discordEnabled: isDiscordConfigured(env),', 'discordEnabled: false,');
		writeFileSync(authOptionsPath, authOptions);
	}
	rmSync(join(ROOT, 'packages/api/src/lib/discord-config.ts'), { force: true });
	rmSync(join(ROOT, 'packages/web/src/lib/OAuthLogin.tsx'), { force: true });
	for (const page of [
		'packages/web/src/routes/login.tsx',
		'packages/web/src/routes/register.tsx'
	]) {
		const p = join(ROOT, page);
		if (!existsSync(p)) continue;
		const out = readFileSync(p, 'utf8')
			.split('\n')
			.filter((line) => !line.includes('OAuthLogin'))
			.join('\n');
		writeFileSync(p, out);
	}
}

function git(cwd, ...arguments_) {
	return execFileSync('git', arguments_, { cwd, encoding: 'utf8' }).trim();
}

function cleanClone(revision) {
	assert.ok(lstatSync(join(root, '.git')).isDirectory(), 'Use a standalone Git clone.');
	assert.equal(git(root, 'rev-parse', '--is-shallow-repository'), 'true', 'Clone with --depth=1.');
	assert.equal(git(root, 'symbolic-ref', '--short', 'HEAD'), 'main');
	assert.equal(git(root, 'rev-list', '--count', 'HEAD'), '1');
	assert.equal(git(root, 'rev-parse', 'HEAD'), revision);
	assert.equal(git(root, 'rev-parse', 'refs/remotes/origin/main'), revision);
	assert.equal(git(root, 'remote'), 'origin');
	assert.equal(
		git(root, 'for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/tags', 'refs/stash'),
		'refs/heads/main'
	);
	assert.equal(
		git(root, 'status', '--porcelain', '--untracked-files=all', '--ignored=matching'),
		'',
		'Use a fresh clone with no local files or changes.'
	);
}

async function options() {
	const defaults = {
		scope: '@ak5',
		slug: 'ak5',
		ci: 'none',
		cloudflare: 'none',
		mobile: false,
		'no-oauth': false,
		'hosted-dev': false,
		staging: false,
		previews: false
	};
	const supplied = new Map();
	for (let index = 0; index < args.length; index++) {
		const key = args[index].slice(2);
		assert.ok(
			args[index].startsWith('--') && (Object.hasOwn(defaults, key) || key === 'non-interactive'),
			usage
		);
		assert.ok(!supplied.has(key), 'Duplicate option: ' + key);
		const value = typeof defaults[key] === 'string' ? args[++index] : true;
		assert.ok(value && !String(value).startsWith('--'), 'Missing value for --' + key);
		supplied.set(key, value);
	}
	const terminal =
		process.stdin.isTTY && process.stdout.isTTY && !supplied.has('non-interactive')
			? createInterface({ input: process.stdin, output: process.stdout })
			: null;
	try {
		for (const [key, initial] of Object.entries(defaults)) {
			if (supplied.has(key)) defaults[key] = supplied.get(key);
			else if (
				terminal &&
				(!['hosted-dev', 'staging', 'previews'].includes(key) || defaults.cloudflare !== 'none') &&
				(key !== 'previews' || (defaults.cloudflare === 'github' && defaults['hosted-dev']))
			) {
				const answer = (
					await terminal.question(
						(key === 'ci'
							? 'CI (none or github)'
							: key === 'cloudflare'
								? 'Cloudflare deployment (none, local or github)'
								: key === 'no-oauth'
									? 'Omit Discord sign-in'
									: key) +
							' [' +
							(typeof initial === 'boolean' ? 'y/N' : initial) +
							']: '
					)
				).trim();
				if (typeof initial === 'boolean') {
					assert.match(answer, /^(?:y|yes|n|no)?$/i);
					defaults[key] = /^y/i.test(answer);
				} else defaults[key] = answer || initial;
			}
		}
	} finally {
		terminal?.close();
	}
	assert.match(defaults.scope, /^@[a-z0-9][a-z0-9-]*$/);
	assert.match(defaults.slug, /^[a-z][a-z0-9]*$/);
	assert.ok(['none', 'github'].includes(defaults.ci), 'Choose --ci none or github.');
	assert.ok(
		['none', 'local', 'github'].includes(defaults.cloudflare),
		'Choose --cloudflare none, local or github.'
	);
	assert.ok(
		defaults.cloudflare !== 'github' || defaults.ci === 'github',
		'GitHub deployment requires GitHub CI.'
	);
	assert.ok(
		defaults.cloudflare !== 'none' ||
			!(defaults['hosted-dev'] || defaults.staging || defaults.previews),
		'Hosted options require Cloudflare deployment.'
	);
	assert.ok(
		!defaults.previews || (defaults.cloudflare === 'github' && defaults['hosted-dev']),
		'PR previews require GitHub deployment and hosted dev.'
	);
	return defaults;
}

function configure(root, profile, revision) {
	const path = (file) => join(root, file);
	const omit = (file) => rmSync(path(file), { recursive: true, force: true });
	const change = (file, edit) => writeFileSync(path(file), edit(readFileSync(path(file), 'utf8')));
	for (const name of ['README.md', 'AGENTS.md', 'CLAUDE.md'])
		cpSync(path('.implementation/' + name), path(name));
	const manifest = JSON.parse(readFileSync(path('package.json'), 'utf8'));
	const scripts = manifest.scripts;
	scripts['test:unit'] = scripts['test:unit']
		.replace(' scripts/init.test.mjs', '')
		.replace(' scripts/deploy.test.mjs', '');
	delete scripts.mobile;
	delete scripts.rebrand;
	const workflow = (name) => '.github/workflows/' + name + '.yml';
	omit(workflow('hosted-demo'));
	if (!profile.mobile) {
		omit('packages/mobile');
		const nativePatch =
			/^(?:  )['"]?(?:@livestore\/adapter-expo|@react-native\/gradle-plugin|expo-modules-autolinking|expo-modules-core)@/;
		change('pnpm-workspace.yaml', (content) =>
			content.replace(/^patchedDependencies:\n(?:^ +[^\n]*\n|\n)*/m, (section) => {
				const kept = section.split('\n').filter((line) => !nativePatch.test(line));
				return kept.some((line) => /^  [^#\s]/.test(line))
					? kept.join('\n')
					: 'patchedDependencies: {}\n\n';
			})
		);
		for (const name of readdirSync(path('patches'))) {
			if (
				/^(?:@livestore__adapter-expo|@react-native__gradle-plugin|expo-modules-autolinking|expo-modules-core)@/.test(
					name
				)
			)
				omit('patches/' + name);
		}
		change('mise.toml', (content) => content.replace(/^(?:ruby|java)\s*=.*\n/gm, ''));
		if (existsSync(path('.github/dependabot.yml')))
			change('.github/dependabot.yml', (content) =>
				content
					.split(/(?=^  - package-ecosystem:)/m)
					.filter((block) => !/directory:\s*['"]?\/packages\/mobile(?:[/'"\s]|$)/.test(block))
					.join('')
			);
		for (const name of [
			'dev:app',
			'app:ios',
			'app:android',
			'app:pods',
			'check:mobile',
			'build:mobile'
		])
			delete scripts[name];
		omit('scripts/mobile.mjs');
		scripts['test:unit'] = scripts['test:unit'].replace(
			' && node scripts/mobile.mjs run test:unit',
			''
		);
		function fixLinks(dir) {
			for (const entry of readdirSync(path(dir), { withFileTypes: true })) {
				const name = join(dir, entry.name);
				if (entry.isDirectory()) fixLinks(name);
				else if (name.endsWith('.md'))
					change(name, (content) =>
						content.replace(
							/(?<=\]\()(?:\.\.?\/)*packages\/mobile\//g,
							'https://github.com/ak5/web-starter/blob/' + revision + '/packages/mobile/'
						)
					);
			}
		}
		fixLinks('docs');
		for (const name of ['README.md', 'CLAUDE.md'])
			change(name, (content) =>
				content.replace(
					/(?<=\]\()packages\/mobile\//g,
					'https://github.com/ak5/web-starter/blob/' + revision + '/packages/mobile/'
				)
			);
	}
	if (profile['no-oauth']) removeOAuthOverlay(root);
	const github = profile.cloudflare === 'github';
	if (profile.ci === 'none') {
		omit('.github/workflows');
		omit('.github/dependabot.yml');
	} else {
		if (!github || !profile['hosted-dev'])
			change(workflow('development'), (content) => content.split('\n  deploy:')[0] + '\n');
		else
			change(workflow('development'), (content) =>
				content.replace("    if: vars.HOSTED_DEV != 'false'\n", '')
			);
		if (!github)
			for (const name of ['promote', 'deploy-workers', 'email-delivery']) omit(workflow(name));
		if (!profile.previews) for (const name of ['preview', 'preview-cleanup']) omit(workflow(name));
		else
			for (const name of ['preview', 'preview-cleanup'])
				change(workflow(name), (content) => content.replace(" && vars.HOSTED_DEV != 'false'", ''));
		if (github) {
			change(workflow('promote'), (content) =>
				content
					.replace(
						'options: [staging, production]',
						profile.staging ? 'options: [staging, production]' : 'options: [production]'
					)
					.replace(
						'HOSTED_DEV: ${{ vars.HOSTED_DEV }}',
						'HOSTED_DEV: "' + profile['hosted-dev'] + '"'
					)
					.replace(
						'ENABLE_STAGING: ${{ vars.ENABLE_STAGING }}',
						'ENABLE_STAGING: "' + profile.staging + '"'
					)
			);
			change(workflow('email-delivery'), (content) =>
				content
					.replace('default: Dev Cloudflare', 'default: Prod Cloudflare')
					.replace(profile['hosted-dev'] ? /$^/ : /^          - Dev Cloudflare\n/m, '')
					.replace(profile.staging ? /$^/ : /^          - Staging Cloudflare\n/m, '')
			);
		}
	}
	const targets = [
		...(profile['hosted-dev'] ? ['development'] : []),
		...(profile.staging ? ['staging'] : []),
		'production'
	];
	if (profile.cloudflare !== 'none')
		scripts.deploy = 'node scripts/deploy.mjs ' + targets.join(',');
	else omit('scripts/deploy.mjs');
	const summary = [
		'- Mobile: ' + (profile.mobile ? 'iOS and Android included.' : 'Web only.'),
		'- Discord sign-in: ' + (profile['no-oauth'] ? 'Omitted.' : 'Available when configured.'),
		'- GitHub CI: ' + (profile.ci === 'github' ? 'Checks on main and pull requests.' : 'Disabled.'),
		'- Cloudflare: ' +
			(profile.cloudflare === 'none'
				? 'Remote deployment disabled.'
				: targets.join(', ') +
					' via ' +
					(github ? 'GitHub Actions or the CLI.' : 'the operator CLI.')),
		'- PR previews: ' +
			(profile.previews
				? 'Enabled after provisioning hosted dev. Previews share development data.'
				: 'Disabled.')
	];
	if (profile.cloudflare !== 'none')
		summary.push(
			'',
			'Follow the [deployment checklist](docs/operations/deployment.md#project-deployment-setup) for credentials and environment configuration.'
		);
	change('README.md', (content) => content.replace('<!-- PROFILE -->', summary.join('\n')));
	if (existsSync(path('docs/operations/deployment.md'))) {
		change('docs/operations/deployment.md', (content) => {
			const section = '## Branch & environment model';
			const end = content.indexOf('### Environment banners');
			const previews = content.slice(content.indexOf('### Fully functional PR previews'), end);
			const promotion = content.slice(
				content.indexOf('### Manually promote a release'),
				content.indexOf('### Fully functional PR previews')
			);
			return (
				(github
					? content.slice(0, content.indexOf(section))
					: '# Deployment\n\n' +
						(profile.cloudflare === 'local'
							? 'Use the shared deploy command for operator-run Cloudflare releases.\n\n'
							: 'This project has no remote deployment configured.\n\n') +
						content.slice(content.indexOf('## One worker per surface'), content.indexOf(section))) +
				section +
				'\n\n' +
				summary.join('\n') +
				'\n\n' +
				(github
					? promotion.replace(
							/^(?:# Optional stable staging[^\n]*\n)?gh workflow run promote\.yml[^\n]*target=staging[^\n]*\n/gm,
							(example) => (profile.staging ? example : '')
						)
					: '') +
				(profile.previews ? previews : '') +
				content
					.slice(end)
					.replace(/^\| .(?:HOSTED_DEV|ENABLE_STAGING)[^\n]*\n/gm, '')
					.replace(
						/^4\. Set .HOSTED_DEV.[\s\S]*?(?=^5\.)/m,
						github
							? '4. Set DEPLOY_WORKERS=true after configuring the selected environments.\n'
							: '4. Load the settings for the target environment when invoking the deploy command.\n'
					)
			);
		});
	}
	for (const file of [
		'.implementation',
		'scripts/init.mjs',
		'scripts/init.test.mjs',
		'scripts/deploy.test.mjs',
		'scripts/branding.mjs'
	])
		omit(file);
	writeFileSync(path('package.json'), JSON.stringify(manifest, null, '	') + '\n');
	walkReplace(root, makeReplacer(profile.scope, profile.slug));
}

try {
	assert.equal(
		process.cwd(),
		parent,
		'Run the initializer from the parent directory of the clone.'
	);
	const profile = await options();
	const revision = git(root, 'rev-parse', 'HEAD');
	const remote = git(root, 'config', '--get', 'remote.origin.url');
	assert.ok(
		[upstream, upstream.slice(0, -4), 'git@github.com:ak5/web-starter.git'].includes(remote),
		'Use a clone of ak5/web-starter.'
	);
	cleanClone(revision);
	const scratch = mkdtempSync(join(parent, '.starter-setup-'));
	const generated = join(scratch, 'project');
	const original = join(scratch, 'original');
	let installed = false;
	try {
		cpSync(root, generated, { recursive: true, filter: (file) => file !== join(root, '.git') });
		git(generated, 'init', '--initial-branch=main');
		git(generated, 'var', 'GIT_AUTHOR_IDENT');
		git(generated, 'var', 'GIT_COMMITTER_IDENT');
		configure(generated, profile, revision);
		const mise = join(generated, 'mise.toml');
		const stagedMise = join(scratch, 'mise.toml');
		// Prepare the lockfile and formatting with the caller's tools.
		renameSync(mise, stagedMise);
		try {
			execFileSync('pnpm', ['install', '--no-frozen-lockfile', '--ignore-scripts'], {
				cwd: generated,
				stdio: 'inherit'
			});
			execFileSync('pnpm', ['format'], { cwd: generated, stdio: 'inherit' });
		} finally {
			renameSync(stagedMise, mise);
		}
		for (const dir of [
			generated,
			...readdirSync(join(generated, 'packages')).map((name) => join(generated, 'packages', name))
		]) {
			rmSync(join(dir, 'node_modules'), { recursive: true, force: true });
		}
		git(generated, 'add', '-A');
		git(
			generated,
			'commit',
			'-m',
			'Initialize project',
			'-m',
			'Starter-Repository: ' + upstream + '\nStarter-Revision: ' + revision
		);
		assert.equal(git(generated, 'status', '--porcelain'), '');
		cleanClone(revision);
		renameSync(root, original);
		try {
			renameSync(generated, root);
			installed = true;
		} catch (error) {
			renameSync(original, root);
			throw error;
		}
		console.log(
			'Initialized ' + basename(root) + ' from ' + revision + '. See README.md for setup.'
		);
	} finally {
		if (installed || !existsSync(original)) rmSync(scratch, { recursive: true, force: true });
		else console.error('Original clone recovery directory: ' + original);
	}
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
