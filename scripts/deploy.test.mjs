import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';

test('deploy uses the selected revision and records only successful deployments', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'starter-deploy-test-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
	const deploy = new URL('./deploy.mjs', import.meta.url);
	const env = { PATH: process.env.PATH, HOME: process.env.HOME };
	for (const app of ['api', 'web', 'admin']) {
		mkdirSync(join(root, 'packages', app), { recursive: true });
		writeFileSync(
			join(root, 'packages', app, 'wrangler.jsonc'),
			JSON.stringify({
				services: [{ binding: 'API', service: 'example-api' }],
				r2_buckets: [{ binding: 'R2', bucket_name: 'existing-public-bucket' }],
				vars: {
					PUBLIC_APP_URL: 'https://www.__PROD_DOMAIN__',
					PUBLIC_ADMIN_URL: 'https://admin.__PROD_DOMAIN__'
				}
			})
		);
	}
	git('init', '-b', 'main');
	git('add', '.');
	git(
		'-c',
		'user.name=Fixture',
		'-c',
		'user.email=fixture@example.test',
		'commit',
		'-m',
		'Fixture'
	);
	const sha = git('rev-parse', 'HEAD');
	const bin = join(root, 'bin');
	mkdirSync(bin);
	const log = join(root, 'commands');
	for (const command of ['node', 'pnpm', 'bash']) {
		writeFileSync(
			join(bin, command),
			'#!/bin/sh\nprintf "%s %s\\n" "' +
				command +
				'" "$*" >> "$DEPLOY_TEST_LOG"\ncase "$*" in *"wrangler deploy"*) exit "$DEPLOY_TEST_EXIT";; esac\n',
			{ mode: 0o755 }
		);
	}
	const run = (exit, confirm, ...flags) =>
		spawnSync(
			process.execPath,
			[
				deploy.pathname,
				'production',
				'production',
				'--sha',
				sha,
				'--confirm',
				confirm,
				'--receipt',
				'receipt.json',
				...flags
			],
			{
				cwd: root,
				env: {
					...env,
					PATH: bin + delimiter + env.PATH,
					DEPLOY_TEST_LOG: log,
					DEPLOY_TEST_EXIT: exit,
					CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
					CLOUDFLARE_API_TOKEN: 'fixture',
					PROD_DOMAIN: 'example.test',
					DEMO_API_WORKER: 'fixture-api',
					DEMO_WEB_WORKER: 'fixture-web',
					DEMO_ADMIN_WORKER: 'fixture-admin',
					D1_DATABASE_ID: '12345678-1234-1234-1234-123456789abc'
				},
				encoding: 'utf8'
			}
		);
	assert.notEqual(run('0', 'wrong').status, 0);
	assert.equal(existsSync(log), false);
	assert.notEqual(run('1', 'production ' + sha).status, 0);
	assert.equal(existsSync(join(root, 'receipt.json')), false);
	assert.doesNotMatch(readFileSync(log, 'utf8'), /sync-cloudflare-worker-secrets/);
	rmSync(log);
	const result = run('0', 'production ' + sha);
	assert.equal(result.status, 0, result.stderr);
	assert.deepEqual(JSON.parse(readFileSync(join(root, 'receipt.json'), 'utf8')), {
		sha,
		target: 'production'
	});
	assert.match(
		readFileSync(log, 'utf8'),
		/build:frontends\n.*migrations apply DB --remote\n.*@ak5\/api.*\n.*@ak5\/web.*\n.*@ak5\/admin.*\n.*sync-cloudflare-worker-secrets.*\n.*check-frontend-runtime.*www\.example\.test/
	);
	rmSync(log);
	rmSync(join(root, 'receipt.json'));
	const check = run('0', 'production ' + sha, '--check-only');
	assert.equal(check.status, 0, check.stderr);
	assert.doesNotMatch(readFileSync(log, 'utf8'), /migrations|wrangler deploy|secret/);
	assert.equal(existsSync(join(root, 'receipt.json')), false);
	assert.notEqual(run('0', 'production ' + sha, '--demo', '--check-only').status, 0);
	assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
});
