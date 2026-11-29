import { unstable_readConfig } from 'wrangler';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const placeholder = /^00000000-/;

export function adminDatabaseConfig(
	path: string,
	remote: boolean,
	env?: string,
	fallback?: string
) {
	const config = unstable_readConfig({ config: path, env });
	if (env && !config.definedEnvironments?.includes(env))
		throw new Error('No Wrangler environment named ' + env + '.');

	const binding = config.d1_databases.find((entry) => entry.binding === 'DB');
	if (!binding) throw new Error('Expected a DB binding in the selected Wrangler configuration.');
	const base = {
		name: 'admin-bootstrap',
		compatibility_date: config.compatibility_date,
		account_id: remote ? config.account_id : undefined
	};
	if (!remote) return { ...base, d1_databases: [{ ...binding, remote: false }] };

	const configured = binding.database_id;
	if (configured && !uuid.test(configured))
		throw new Error('The Wrangler DB binding has an invalid database_id.');
	const id = configured && !placeholder.test(configured) ? configured : undefined;
	if (
		id &&
		fallback &&
		uuid.test(fallback) &&
		!placeholder.test(fallback) &&
		id.toLowerCase() !== fallback.toLowerCase()
	)
		throw new Error('D1_DATABASE_ID conflicts with the selected Wrangler DB binding.');
	const databaseId = id ?? fallback;
	if (!databaseId || !uuid.test(databaseId) || placeholder.test(databaseId))
		throw new Error('Set a real database_id on the Wrangler DB binding or supply D1_DATABASE_ID.');

	return {
		...base,
		d1_databases: [{ ...binding, database_id: databaseId, remote: true }]
	};
}
