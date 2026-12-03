import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {sessionCookie} from '../src/auth.js';
import {clientAddress, configureProxy, fromProxy, readProxy, viaHttps} from '../src/proxy.js';

const req = (peer: string, headers: Record<string, string> = {}) => ({headers, socket: {remoteAddress: peer}});
const cf = {'cf-connecting-ip': '203.0.113.7', 'x-forwarded-proto': 'https'};

afterEach(() => configureProxy(undefined));

test('YENA_WEB_PROXY takes cloudflare or nothing', () => {
	assert.deepEqual(readProxy({}), {});
	assert.deepEqual(readProxy({YENA_WEB_PROXY: ''}), {});
	assert.deepEqual(readProxy({YENA_WEB_PROXY: 'cloudflare'}), {proxy: 'cloudflare'});
	assert.ok('error' in readProxy({YENA_WEB_PROXY: 'nginx'}));
});

test('without a proxy the headers are ignored and the socket peer counts', () => {
	assert.equal(clientAddress(req('::ffff:172.17.0.1', cf)), '172.17.0.1');
	assert.equal(viaHttps(req('127.0.0.1', cf)), false);
});

test('behind cloudflare the header counts only on a connection from this machine or a private network', () => {
	configureProxy('cloudflare');
	for (const peer of ['127.0.0.1', '::ffff:172.17.0.1', '192.168.65.1', '10.1.2.3', '::1', 'fd00::5']) {
		assert.equal(clientAddress(req(peer, cf)), '203.0.113.7', peer);
		assert.equal(viaHttps(req(peer, cf)), true, peer);
	}
	assert.equal(clientAddress(req('198.51.100.9', cf)), '198.51.100.9', 'a direct client cannot forge its address');
	assert.equal(viaHttps(req('198.51.100.9', cf)), false);
	assert.equal(fromProxy(req('8.8.8.8')), false);
	assert.equal(clientAddress(req('127.0.0.1', {'cf-connecting-ip': 'not an ip'})), '127.0.0.1');
	assert.equal(clientAddress(req('127.0.0.1')), '127.0.0.1');
	assert.equal(clientAddress(req('127.0.0.1', {'cf-connecting-ip': '2001:db8::1'})), '2001:db8::1');
	assert.equal(clientAddress(req('172.32.0.1', cf)), '172.32.0.1', '172.32/16 is not private');
	assert.equal(clientAddress(req('fe80::1', cf)), 'fe80::1', 'link-local is not the proxy');
	assert.equal(viaHttps(req('127.0.0.1', {'x-forwarded-proto': 'http'})), false);
});

test('the session cookie is Secure only when asked', () => {
	assert.doesNotMatch(sessionCookie('s'), /Secure/);
	assert.match(sessionCookie('s', true), /; HttpOnly; Secure; SameSite=Strict;/);
});
