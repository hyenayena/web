import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {afterEach, beforeEach, test} from 'node:test';
import {noopLog} from '../src/log.js';
import {configureAuth, configureWeb, registerRoute, registerUpgrade, resetWebForTests, webLink, webStatus} from '../src/registry.js';
import {WebAuth} from '../src/auth.js';
import {createServerControl, type ServerControl} from '../src/server.js';

let control: ServerControl | undefined;
let cookie = '';
const blockers: net.Server[] = [];

async function freePort(): Promise<number> {
	const s = net.createServer();
	await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
	const port = (s.address() as net.AddressInfo).port;
	await new Promise<void>(r => s.close(() => r()));
	return port;
}

const until = async (cond: () => boolean, ms = 3000): Promise<void> => {
	const end = Date.now() + ms;
	while (!cond()) {
		if (Date.now() > end) throw new Error('timeout');
		await new Promise(r => setTimeout(r, 10));
	}
};

function call(port: number, opts: {method?: string; path: string; body?: string; headers?: Record<string, string>}): Promise<{status: number; body: string; headers: http.IncomingHttpHeaders}> {
	return new Promise((resolve, reject) => {
		const req = http.request({host: '127.0.0.1', port, method: opts.method ?? 'GET', path: opts.path, headers: {Cookie: cookie, Origin: `http://127.0.0.1:${port}`, ...opts.headers}, agent: false}, res => {
			const chunks: Buffer[] = [];
			res.on('data', c => chunks.push(c));
			res.on('end', () => resolve({status: res.statusCode!, body: Buffer.concat(chunks).toString(), headers: res.headers}));
		});
		req.on('error', reject);
		req.end(opts.body);
	});
}

beforeEach(() => {
	resetWebForTests();
	const auth = new WebAuth(undefined);
	configureAuth(auth);
	cookie = `yena_web=${auth.redeem(auth.issueCode())}`;
	registerRoute({
		module: 'demo',
		endpoint: 'echo',
		methods: ['GET', 'POST'],
		maxBodyBytes: 100,
		handle: req => ({status: 200, type: 'text/plain; charset=utf-8', body: `${req.method}:${new TextDecoder().decode(req.body)}:${req.query.q ?? ''}`}),
	});
});

afterEach(async () => {
	control?.stop();
	control = undefined;
	for (const b of blockers.splice(0)) await new Promise<void>(r => b.close(() => r()));
});

const startOn = async (retryMs?: number): Promise<number> => {
	const port = await freePort();
	control = createServerControl({port, bind: '127.0.0.1', log: noopLog, ...(retryMs !== undefined && {retryMs})});
	control.start();
	await until(() => webStatus().state === 'running');
	return port;
};

test('a GET reaches the route with security headers', async () => {
	const port = await startOn();
	assert.equal(webStatus().baseUrl, `http://127.0.0.1:${port}`);
	const r = await call(port, {path: '/demo/echo?q=hi'});
	assert.equal(r.status, 200);
	assert.equal(r.body, 'GET::hi');
	assert.equal(r.headers['x-content-type-options'], 'nosniff');
	assert.equal(r.headers['cache-control'], 'no-store');
	assert.equal((await call(port, {path: '/nope'})).status, 404);
	assert.equal((await call(port, {path: '/demo/../x'})).status, 400);
	assert.equal((await call(port, {method: 'OPTIONS', path: '/demo/echo'})).status, 405);
});

test('a POST body within the cap is delivered', async () => {
	const port = await startOn();
	const r = await call(port, {method: 'POST', path: '/demo/echo', body: 'abc'});
	assert.equal(r.body, 'POST:abc:');
});

test('a body over the cap is 413 by content-length and when chunked', async () => {
	const port = await startOn();
	const big = 'x'.repeat(500);
	assert.equal((await call(port, {method: 'POST', path: '/demo/echo', body: big})).status, 413);
	const chunked = await new Promise<number>((resolve, reject) => {
		const req = http.request({host: '127.0.0.1', port, method: 'POST', path: '/demo/echo', agent: false, headers: {'Transfer-Encoding': 'chunked', Cookie: cookie, Origin: `http://127.0.0.1:${port}`}}, res => {
			res.resume();
			resolve(res.statusCode!);
		});
		req.on('error', reject);
		req.write(big);
		req.end();
	});
	assert.equal(chunked, 413);
});

test('a busy port is reported and the server takes it when released', async () => {
	const port = await freePort();
	const blocker = net.createServer();
	await new Promise<void>(r => blocker.listen(port, '127.0.0.1', r));
	blockers.push(blocker);
	control = createServerControl({port, bind: '127.0.0.1', log: noopLog, retryMs: 50});
	control.start();
	control.start();
	await until(() => webStatus().state === 'busy');
	await new Promise<void>(r => blocker.close(() => r()));
	await until(() => webStatus().state === 'running');
	assert.equal((await call(port, {path: '/demo/echo'})).status, 200);
});

test('stop closes the server and start never throws', async () => {
	const port = await startOn();
	control!.stop();
	assert.equal(webStatus().state, 'stopped');
	await assert.rejects(call(port, {path: '/demo/echo'}));
	const bad = createServerControl({port: -5, bind: '127.0.0.1', log: noopLog});
	assert.doesNotThrow(() => bad.start());
	await until(() => webStatus().state === 'failed');
	bad.stop();
});

test('a chunked body over the route cap is 413 and the handler is never called', async () => {
	let called = 0;
	registerRoute({module: 'demo', endpoint: 'small', methods: ['POST'], maxBodyBytes: 10, handle: () => (called++, {status: 200})});
	const port = await startOn();
	const status = await new Promise<number>((resolve, reject) => {
		const req = http.request({host: '127.0.0.1', port, method: 'POST', path: '/demo/small', agent: false, headers: {'Transfer-Encoding': 'chunked', Cookie: cookie, Origin: `http://127.0.0.1:${port}`}}, res => {
			res.resume();
			resolve(res.statusCode!);
		});
		req.on('error', reject);
		req.write('x'.repeat(8));
		req.write('y'.repeat(8));
		req.end();
	});
	assert.equal(status, 413);
	assert.equal(called, 0);
});

test('a GET to a route whose handler would throw gives a plain 500', async () => {
	registerRoute({module: 'demo', endpoint: 'boom', methods: ['GET'], handle: () => {
		throw new Error('secret detail');
	}});
	const port = await startOn();
	const r = await call(port, {path: '/demo/boom'});
	assert.equal(r.status, 500);
	assert.equal(r.body.includes('secret'), false);
});

test('a refused request never reaches the handler or reads the body', async () => {
	let called = 0;
	registerRoute({module: 'demo', endpoint: 'once', methods: ['POST'], handle: () => (called++, {status: 200})});
	const port = await startOn();
	assert.equal((await call(port, {method: 'POST', path: '/demo/once/%2e%2e%2f', body: 'a'})).status, 400);
	assert.equal((await call(port, {method: 'PUT', path: '/demo/once', body: 'a'})).status, 405);
	assert.equal((await call(port, {method: 'GET', path: '/demo/once'})).status, 405);
	assert.equal(called, 0);
});

test('pages need a session: 401 without it, a one-time link signs in and redirects', async () => {
	const port = await startOn();
	await until(() => webStatus().state === 'running');
	configureWeb({port});
	const none = await call(port, {path: '/demo/echo', headers: {Cookie: ''}});
	assert.equal(none.status, 401);
	assert.match(none.body, /web link/);
	const link = new URL(webLink('/demo/echo'));
	const signed = await call(port, {path: `${link.pathname}${link.search}`, headers: {Cookie: ''}});
	assert.equal(signed.status, 303);
	assert.equal(signed.headers.location, '/demo/echo');
	const set = String(signed.headers['set-cookie']);
	assert.match(set, /HttpOnly; SameSite=Strict/);
	const ok = await call(port, {path: '/demo/echo?q=1', headers: {Cookie: set.split(';')[0]!}});
	assert.equal(ok.status, 200);
	assert.equal((await call(port, {path: `${link.pathname}${link.search}`, headers: {Cookie: ''}})).status, 401, 'a link works once');
	const evil = new URL(webLink('/x'));
	evil.searchParams.set('next', '//evil.example/');
	assert.equal((await call(port, {path: `${evil.pathname}${evil.search}`, headers: {Cookie: ''}})).headers.location, '/', 'no open redirect');
});

test('an upgrade goes to its registered handler without the page sign-in; others get 404', async () => {
	let seen = '';
	registerUpgrade({module: 'doer', path: '/doer', handle: (req, socket) => {
		seen = req.url ?? '';
		socket.end('HTTP/1.1 418 Teapot\r\nContent-Length: 0\r\n\r\n');
	}});
	assert.throws(() => registerUpgrade({module: 'doer', path: '/other', handle: () => {}}), /Invalid upgrade path/);
	const port = await startOn();
	await until(() => webStatus().state === 'running');
	const raw = (path: string) =>
		new Promise<string>(resolve => {
			const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`));
			let out = '';
			s.on('data', d => (out += d.toString()));
			s.on('close', () => resolve(out));
		});
	assert.match(await raw('/doer'), /^HTTP\/1.1 418/);
	assert.equal(seen, '/doer');
	assert.match(await raw('/nope'), /^HTTP\/1.1 404/);
});

test('a POST from another origin is refused even with the cookie (another local port is the same site)', async () => {
	const port = await startOn();
	await until(() => webStatus().state === 'running');
	assert.equal((await call(port, {method: 'POST', path: '/demo/echo', body: 'x'})).status, 200);
	assert.equal((await call(port, {method: 'POST', path: '/demo/echo', body: 'x', headers: {Origin: 'http://127.0.0.1:3000'}})).status, 403);
	assert.equal((await call(port, {method: 'POST', path: '/demo/echo', body: 'x', headers: {Origin: 'http://evil.example'}})).status, 403);
	assert.equal((await call(port, {path: '/demo/echo', headers: {Origin: 'http://127.0.0.1:3000'}})).status, 200, 'GET has no side effects');
});

test('a public route is served without the sign-in, GET only; the registry refuses a public POST', async () => {
	registerRoute({module: 'pub', endpoint: 'file', methods: ['GET'], public: true, handle: () => ({status: 200, body: 'open'})});
	assert.throws(() => registerRoute({module: 'pub', endpoint: 'post', methods: ['POST'], public: true, handle: () => ({status: 200})}), /GET only/);
	const port = await startOn();
	await until(() => webStatus().state === 'running');
	const r = await call(port, {path: '/pub/file', headers: {Cookie: ''}});
	assert.equal(r.status, 200);
	assert.equal(r.body, 'open');
	assert.equal((await call(port, {path: '/demo/echo', headers: {Cookie: ''}})).status, 401, 'other routes still need it');
});
