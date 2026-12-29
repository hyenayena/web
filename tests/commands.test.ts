import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {createWebCommand} from '../src/commands.js';
import {noopLog} from '../src/deps/host.js';
import {configureServer, registerRoute, resetWebForTests} from '../src/registry.js';
import type {ServerStatus} from '../../../src/api.js';
import {fakeServer} from './fake-server.js';

const setWebStatus = (status: ServerStatus): void => configureServer(fakeServer(status).server);

const ctx = (extra: Record<string, unknown> = {}) => {
	const out: string[] = [];
	let help = 0;
	return {
		out,
		helps: () => help,
		value: {
			print: (t: string) => out.push(t),
			printStyled: (blocks: unknown[]) => out.push(JSON.stringify(blocks)),
			showHelp: () => help++,
			...extra,
		} as never,
	};
};

beforeEach(() => resetWebForTests());

test('metadata and policies', () => {
	const cmd = createWebCommand({log: noopLog});
	assert.equal(cmd.name, 'web');
	assert.equal(cmd.autostart, undefined);
	assert.equal(cmd.service, true);
	assert.equal(cmd.agent, 'safe');
	assert.deepEqual(cmd.subcommands?.map(s => [s.name, s.agent]), [['status', 'safe'], ['link', 'confirm'], ['sign-out', 'deny']]);
});

test('a run without arguments shows help, with a fallback', async () => {
	const cmd = createWebCommand({log: noopLog});
	const c = ctx();
	await cmd.run([], c.value);
	assert.equal(c.helps(), 1);
	const d = ctx({showHelp: undefined});
	await cmd.run([], d.value);
	assert.deepEqual(d.out, ['web <subcommand>']);
});

test('a headless run reports the server as not in this process', async () => {
	setWebStatus({state: 'running', port: 80});
	const c = ctx({headless: true});
	await createWebCommand({log: noopLog}).run(['status'], c.value);
	assert.match(c.out.join(''), /not running in this process; it runs in the yenapi service/);
});

test('status shows each state', async () => {
	const cmd = createWebCommand({log: noopLog});
	const show = async () => {
		const c = ctx();
		await cmd.run(['status'], c.value);
		return c.out.join('');
	};
	setWebStatus({state: 'running', port: 8080, baseUrl: 'http://127.0.0.1:8080'});
	assert.match(await show(), /running.*http:\/\/127\.0\.0\.1:8080.*8080.*No module has registered a page/s);
	setWebStatus({state: 'starting', port: 8080});
	assert.match(await show(), /starting/);
	setWebStatus({state: 'busy', port: 8080});
	assert.match(await show(), /port 8080 is busy.*retrying every 30 s/);
	setWebStatus({state: 'failed', port: 8080, error: 'EACCES'});
	assert.match(await show(), /failed: EACCES/);
	setWebStatus({state: 'stopped'});
	assert.match(await show(), /not running in this process/);
});

test('status lists the routes', async () => {
	registerRoute({module: 'demo', endpoint: 'graph', methods: ['GET', 'POST'], prefix: true, handle: () => ({status: 200})});
	const cmd = createWebCommand({log: noopLog});
	const c = ctx();
	await cmd.run(['status'], c.value);
	assert.match(c.out.join(''), /\/demo\/graph\/…/);
	assert.match(c.out.join(''), /GET, POST/);
});

test('usage errors carry the usage kind', async () => {
	const cmd = createWebCommand({log: noopLog});
	await assert.rejects(async () => cmd.run(['status', 'x'], ctx().value), (e: Error & {kind?: string}) => e.kind === 'usage');
	await assert.rejects(async () => cmd.run(['nope'], ctx().value), (e: Error & {kind?: string}) => e.kind === 'usage' && /Unknown subcommand: nope/.test(e.message));
});

test('a busy status in headless mode still reports not running', async () => {
	setWebStatus({state: 'busy', port: 8080});
	const c = ctx({headless: true});
	await createWebCommand({log: noopLog}).run(['status'], c.value);
	assert.match(c.out.join(''), /not running in this process/);
	assert.doesNotMatch(c.out.join(''), /busy/);
});

test('status refuses extra words', async () => {
	const cmd = createWebCommand({log: noopLog});
	await assert.rejects(async () => cmd.run(['status', 'x'], ctx().value), (e: Error & {kind?: string}) => e.kind === 'usage');
});
