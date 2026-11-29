import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const source = fileURLToPath(new URL('..', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function fixture(t) {
	const root = mkdtempSync(join(tmpdir(), 'starter-init-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const upstream = join(root, 'upstream');
	mkdirSync(upstream);
	const files = [
		'.implementation',
		'.github',
		'package.json',
		'pnpm-workspace.yaml',
		'mise.toml',
		'patches',
		'scripts/init.mjs',
		'scripts/branding.mjs',
		'scripts/mobile.mjs',
		'scripts/deploy.mjs',
		'packages/api/src/app.ts'
	];
	for (const file of files) {
		mkdirSync(dirname(join(upstream, file)), { recursive: true });
		cpSync(join(source, file), join(upstream, file), { recursive: true });
	}
	for (const dir of ['docs', 'packages/mobile', 'packages/api/src/routes/oauth'])
		mkdirSync(join(upstream, dir), { recursive: true });
	writeFileSync(join(upstream, 'docs/index.md'), '# Documentation\n');
	writeFileSync(join(upstream, 'packages/mobile/package.json'), '{}');
	writeFileSync(join(upstream, 'packages/api/src/routes/oauth/index.ts'), '');
	git(upstream, 'init', '-b', 'main');
	git(
		upstream,
		'-c',
		'user.name=Fixture',
		'-c',
		'user.email=test@example.test',
		'commit',
		'--allow-empty',
		'-m',
		'Older'
	);
	git(upstream, 'add', '-A');
	git(
		upstream,
		'-c',
		'user.name=Fixture',
		'-c',
		'user.email=test@example.test',
		'commit',
		'-m',
		'Latest'
	);
	const sha = git(upstream, 'rev-parse', 'HEAD');
	const app = join(root, 'app');
	git(root, 'clone', '--depth=1', pathToFileURL(upstream).href, app);
	git(app, 'remote', 'set-url', 'origin', 'https://github.com/ak5/web-starter.git');
	const bin = join(root, 'bin');
	mkdirSync(bin);
	writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit "\${FIXTURE_EXIT:-0}"\n', { mode: 0o755 });
	const run = (flags = [], exit = '0') =>
		spawnSync(process.execPath, [join(app, 'scripts/init.mjs'), '--non-interactive', ...flags], {
			cwd: root,
			env: {
				...process.env,
				PATH: bin + delimiter + process.env.PATH,
				FIXTURE_EXIT: exit,
				GIT_AUTHOR_NAME: 'Fixture',
				GIT_AUTHOR_EMAIL: 'test@example.test',
				GIT_COMMITTER_NAME: 'Fixture',
				GIT_COMMITTER_EMAIL: 'test@example.test'
			},
			encoding: 'utf8'
		});
	return { app, sha, run };
}

for (const [flags, mobile, deploy] of [
	[[], false, false],
	[['--no-oauth', '--cloudflare', 'local', '--staging'], false, true],
	[
		[
			'--mobile',
			'--ci',
			'github',
			'--cloudflare',
			'github',
			'--hosted-dev',
			'--staging',
			'--previews'
		],
		true,
		true
	]
]) {
	test('initializes a single independent commit: ' + flags.join(' '), (t) => {
		const { app, sha, run } = fixture(t);
		const result = run(flags);
		assert.equal(result.status, 0, result.stderr);
		assert.equal(git(app, 'rev-list', '--count', 'HEAD'), '1');
		assert.equal(git(app, 'remote'), '');
		assert.equal(git(app, 'status', '--porcelain'), '');
		assert.match(git(app, 'log', '-1', '--format=%B'), new RegExp('Starter-Revision: ' + sha));
		assert.match(git(app, 'log', '-1', '--format=%B'), /Starter-Repository: https:/);
		assert.equal(existsSync(join(app, 'packages/mobile')), mobile);
		assert.equal(existsSync(join(app, 'scripts/deploy.mjs')), deploy);
		assert.equal(
			existsSync(join(app, '.github/workflows/preview.yml')),
			flags.includes('--previews')
		);
		assert.equal(
			existsSync(join(app, 'packages/api/src/routes/oauth')),
			!flags.includes('--no-oauth')
		);
		assert.equal(existsSync(join(app, 'scripts/init.mjs')), false);
		assert.equal(existsSync(join(app, '.implementation')), false);
		assert.equal(existsSync(join(app, '.github/workflows/hosted-demo.yml')), false);
		assert.match(readFileSync(join(app, 'README.md'), 'utf8'), /Cloudflare:/);
	});
}

test('invalid choices and a failed setup preserve the clone', (t) => {
	const { app, sha, run } = fixture(t);
	assert.notEqual(run(['--previews']).status, 0);
	assert.notEqual(run([], '1').status, 0);
	assert.equal(git(app, 'rev-parse', 'HEAD'), sha);
	assert.equal(git(app, 'status', '--porcelain'), '');
	assert.equal(git(app, 'rev-parse', '--is-shallow-repository'), 'true');
});
