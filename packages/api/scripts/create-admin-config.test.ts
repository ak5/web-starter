import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { adminDatabaseConfig } from './create-admin-config';

test('admin bootstrap resolves the selected Wrangler D1 binding and account', (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'admin-d1-config-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const path = join(directory, 'wrangler.jsonc');
	const top = '12345678-1234-1234-1234-123456789abc';
	const development = 'abcdef00-1234-1234-1234-123456789abc';
	const placeholder = '00000000-0000-0000-0000-000000000002';
	const account = 'a'.repeat(32);
	const devAccount = 'b'.repeat(32);
	const binding = (database_id: string) => [
		{ binding: 'DB', database_name: 'fixture', database_id }
	];
	writeFileSync(
		path,
		'// Fixture with comments\n' +
			JSON.stringify({
				name: 'fixture',
				compatibility_date: '2026-10-23',
				account_id: account,
				d1_databases: binding(top),
				env: {
					development: { account_id: devAccount, d1_databases: binding(development) },
					staging: { d1_databases: binding(placeholder) },
					unbound: { d1_databases: [] }
				}
			})
	);

	const production = adminDatabaseConfig(path, true);
	assert.equal(production.account_id, account);
	assert.equal(production.d1_databases[0].database_id, top);
	const dev = adminDatabaseConfig(path, true, 'development');
	assert.equal(dev.account_id, devAccount);
	assert.equal(dev.d1_databases[0].database_id, development);
	assert.equal(dev.d1_databases[0].remote, true);
	assert.equal(adminDatabaseConfig(path, true, 'staging', top).d1_databases[0].database_id, top);
	assert.throws(() => adminDatabaseConfig(path, true, 'staging'), /real database_id/);
	assert.throws(() => adminDatabaseConfig(path, true, 'development', top), /conflicts/);
	assert.throws(() => adminDatabaseConfig(path, true, 'unbound', top), /DB binding/);
	const local = adminDatabaseConfig(path, false, undefined, development);
	assert.equal(local.d1_databases[0].database_id, top);
	assert.equal(local.d1_databases[0].remote, false);
});
