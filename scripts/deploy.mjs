import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';

const [enabled, ...args] = process.argv.slice(2);
const {
	values,
	positionals: [target, ...extra]
} = parseArgs({
	args,
	allowPositionals: true,
	options: {
		sha: { type: 'string' },
		'env-file': { type: 'string' },
		confirm: { type: 'string' },
		receipt: { type: 'string' },
		demo: { type: 'boolean' },
		'check-only': { type: 'boolean' }
	}
});
const { sha } = values;
assert.ok(!values.demo || target === 'production', 'The demo uses the production target.');
assert.ok(
	!extra.length && enabled.split(',').includes(target),
	'Choose an enabled deployment target: ' + enabled
);
assert.match(sha ?? '', /^[a-f0-9]{40}$/, 'Provide --sha with a full commit SHA.');
if (values['env-file']) process.loadEnvFile(values['env-file']);
const env = {
	...process.env,
	TARGET: target,
	CLOUDFLARE_ENV: target === 'production' ? '' : target
};
for (const key of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'D1_DATABASE_ID']) {
	assert.ok(env[key]?.trim(), 'Missing ' + key);
}
assert.match(env.CLOUDFLARE_ACCOUNT_ID, /^[a-f0-9]{32}$/i, 'Invalid Cloudflare account ID.');
assert.match(
	env.D1_DATABASE_ID,
	/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,
	'Invalid D1 database ID.'
);
if (target === 'production')
	assert.match(
		env.PROD_DOMAIN ?? '',
		/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i,
		'Provide PROD_DOMAIN without a protocol.'
	);
const command = (cwd, program, ...arguments_) =>
	execFileSync(program, arguments_, { cwd, env, stdio: 'inherit' });
const revision = execFileSync('git', ['rev-parse', '--verify', sha + '^{commit}'], {
	encoding: 'utf8'
}).trim();
assert.equal(revision, sha);
const confirmation = target + ' ' + sha;
if (values.confirm !== confirmation) {
	assert.ok(
		process.stdin.isTTY,
		'Pass --confirm with the target and SHA after checking release qualification.'
	);
	const terminal = createInterface({ input: process.stdin, output: process.stdout });
	try {
		assert.equal(
			(await terminal.question('Type "' + confirmation + '" to deploy: ')).trim(),
			confirmation
		);
	} finally {
		terminal.close();
	}
}
const scratch = mkdtempSync(join(tmpdir(), 'starter-deploy-'));
const checkout = join(scratch, 'source');
const receipt = values.receipt && resolve(values.receipt);
const wenv = env.CLOUDFLARE_ENV ? ['--env', target] : [];
let added = false;
try {
	command(process.cwd(), 'git', 'worktree', 'add', '--detach', checkout, sha);
	added = true;
	const run = (program, ...argv) => command(checkout, program, ...argv);
	const buildEnv = { ...env };
	for (const key of [
		'CLOUDFLARE_API_TOKEN',
		'JWT_SECRET',
		'TOKEN_ENCRYPTION_KEY',
		'DISCORD_CLIENT_SECRET',
		'DEMO_API_WORKER',
		'DEMO_WEB_WORKER',
		'DEMO_ADMIN_WORKER'
	])
		delete buildEnv[key];
	// Use the caller's toolchain in the disposable checkout.
	rmSync(join(checkout, 'mise.toml'), { force: true });
	for (const app of ['api', 'web', 'admin']) {
		const file = join(checkout, 'packages', app, 'wrangler.jsonc');
		const config = JSON.parse(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
		const selected = wenv.length ? config.env[target] : config;
		if (values.demo) {
			const name = env['DEMO_' + app.toUpperCase() + '_WORKER'];
			assert.ok(
				/^[a-z0-9][a-z0-9-]{0,62}$/.test(name ?? ''),
				'Missing or invalid demo Worker name.'
			);
			selected.name = name;
			selected.workers_dev = false;
			selected.preview_urls = false;
			if (app !== 'api') {
				const api = selected.services.find(({ binding }) => binding === 'API');
				assert.ok(api, 'Expected an API service binding.');
				api.service = env.DEMO_API_WORKER;
			}
		}
		if (
			app === 'api' &&
			(values.demo ||
				env.PUBLIC_R2_BUCKET ||
				selected.r2_buckets?.some(({ bucket_name }) => bucket_name === 'starter-public-local'))
		) {
			const bucket = selected.r2_buckets?.find(({ binding }) => binding === 'R2');
			assert.ok(
				bucket && /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.PUBLIC_R2_BUCKET ?? ''),
				'Set PUBLIC_R2_BUCKET to the existing public assets bucket.'
			);
			bucket.bucket_name = env.PUBLIC_R2_BUCKET;
		}
		const rendered = JSON.stringify(config, null, '\t').replaceAll(
			'__PROD_DOMAIN__',
			env.PROD_DOMAIN ?? '__PROD_DOMAIN__'
		);
		assert.ok(
			!wenv.length || !JSON.stringify(selected).includes('__WORKERS_SUBDOMAIN__'),
			'Set this environment’s Worker URLs before deploying.'
		);
		writeFileSync(file, rendered + '\n');
	}
	if (values.demo)
		assert.equal(
			new Set([env.DEMO_API_WORKER, env.DEMO_WEB_WORKER, env.DEMO_ADMIN_WORKER]).size,
			3,
			'Use distinct demo Worker names.'
		);
	for (const name of ['d1', 'email-sender', 'private-attachments', 'asset-url', 'mcp'])
		run('node', 'scripts/configure-' + name + '.mjs');
	const config = JSON.parse(readFileSync(join(checkout, 'packages/web/wrangler.jsonc'), 'utf8'));
	const vars = wenv.length ? config.env[target].vars : config.vars;
	if (values['check-only']) {
		console.log('Deployment configuration validated. No remote changes were made.');
	} else {
		execFileSync('pnpm', ['install', '--frozen-lockfile'], {
			cwd: checkout,
			env: buildEnv,
			stdio: 'inherit'
		});
		execFileSync('pnpm', ['build:frontends'], { cwd: checkout, env: buildEnv, stdio: 'inherit' });
		run(
			'pnpm',
			'--filter',
			'@ak5/api',
			'exec',
			'wrangler',
			'd1',
			'migrations',
			'apply',
			'DB',
			'--remote',
			...wenv
		);
		for (const app of ['api', 'web', 'admin']) {
			run(
				'pnpm',
				'--filter',
				'@ak5/' + app,
				'exec',
				'wrangler',
				'deploy',
				...(app === 'api' ? wenv : [])
			);
		}
		run('bash', 'scripts/sync-cloudflare-worker-secrets.sh', ...wenv);
		run('node', 'scripts/check-frontend-runtime.mjs', vars.PUBLIC_APP_URL, vars.PUBLIC_ADMIN_URL);
		if (receipt) writeFileSync(receipt, JSON.stringify({ sha, target }) + '\n');
		console.log('Deployed ' + confirmation);
	}
} finally {
	try {
		if (added) command(process.cwd(), 'git', 'worktree', 'remove', '--force', checkout);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}
