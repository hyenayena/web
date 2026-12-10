import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import plugin from '../src/index.js';
import {resetWebForTests, webBaseUrl, webStatus} from '../src/registry.js';
import {fakeServer} from './fake-server.js';

const host = (extra: Record<string, unknown> = {}) => ({dataDir: '/nonexistent', events: {emit() {}, on: () => () => {}}, ...extra}) as never;

beforeEach(() => resetWebForTests());

test('registers the web command, serves the requests and takes the state from the host server', async () => {
	const {server, state} = fakeServer({state: 'running', port: 8080}, 'https://api.example.com');
	const commands = await plugin(host({server}));
	assert.deepEqual(commands.map(c => c.name), ['web']);
	assert.equal(typeof state.handler, 'function');
	assert.equal(webStatus().state, 'running');
	assert.equal(webBaseUrl(), 'https://api.example.com');
});

test('a host without its own server is refused with the reason', async () => {
	await assert.rejects(async () => plugin(host()), /web 0\.3 needs a host with its own web server \(yenapi\)/);
});
