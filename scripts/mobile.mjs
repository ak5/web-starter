import { spawnSync } from 'node:child_process';

const [, , action, script, ...args] = process.argv;
if (action !== 'run' || !script) throw new Error('Usage: node scripts/mobile.mjs run <script>');
const result = spawnSync('pnpm', ['run', script, ...args], {
	cwd: new URL('../packages/mobile/', import.meta.url),
	stdio: 'inherit'
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
