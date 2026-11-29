#!/usr/bin/env tsx
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { adminDatabaseConfig } from './create-admin-config';
import { getPlatformProxy } from 'wrangler';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../src/db';
import { adminUsers, authEmail, tokens } from '../src/db/schema';
import { hashPassword } from '../src/lib/password';
import { publicId } from '../src/lib/public-id';

const {
	positionals: [email, username, password, ...extra],
	values
} = parseArgs({
	allowPositionals: true,
	options: { remote: { type: 'boolean' }, env: { type: 'string' } }
});
const remote = values.remote ?? false;
if (
	!email ||
	!username ||
	!password ||
	extra.length ||
	(values.env !== undefined && (!remote || !['development', 'staging'].includes(values.env)))
) {
	throw new Error(
		'usage: pnpm create:admin <email> <username> <password> [--remote [--env development|staging]]'
	);
}
const config = adminDatabaseConfig(
	'wrangler.jsonc',
	remote,
	values.env,
	process.env.D1_DATABASE_ID
);

mkdirSync('.wrangler', { recursive: true });
const directory = mkdtempSync('.wrangler/admin-');
const configPath = join(directory, 'wrangler.json');
try {
	writeFileSync(configPath, JSON.stringify(config));
	const runtime = await getPlatformProxy<{ DB: D1Database }>({
		configPath,
		envFiles: [],
		persist: remote ? false : { path: resolve('.wrangler/state/v3') },
		remoteBindings: remote
	});
	try {
		const database = db(runtime.env.DB);
		const existing = await database.query.adminUsers.findFirst({
			where: and(eq(adminUsers.email, email), isNull(adminUsers.deletedAt))
		});
		const id = existing?.id ?? crypto.randomUUID().replaceAll('-', '').slice(0, 21);
		const pub = existing?.publicId ?? publicId('admin');
		const identity = await database.query.authEmail.findFirst({
			where: and(eq(authEmail.subjectType, 'admin'), eq(authEmail.subjectId, id))
		});
		const passwordHashed = await hashPassword(password);
		await database.batch([
			database
				.insert(adminUsers)
				.values({ id, publicId: pub, email, username, emailVerified: true })
				.onConflictDoNothing({ target: adminUsers.id }),
			identity
				? database
						.update(authEmail)
						.set({ passwordHashed, verified: true })
						.where(eq(authEmail.id, identity.id))
				: database
						.insert(authEmail)
						.values({ subjectType: 'admin', subjectId: id, email, passwordHashed, verified: true }),
			...(existing
				? [
						database
							.update(adminUsers)
							.set({ emailVerified: true, sessionVersion: sql`${adminUsers.sessionVersion} + 1` })
							.where(eq(adminUsers.id, id)),
						database.delete(tokens).where(eq(tokens.adminId, id))
					]
				: [])
		]);
		console.log(`publicId=${pub}`);
	} finally {
		await runtime.dispose();
	}
} finally {
	rmSync(directory, { recursive: true, force: true });
}
