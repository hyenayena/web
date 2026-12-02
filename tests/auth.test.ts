import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, statSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {cookieOf, safeNext, sameOrigin, WebAuth} from '../src/auth.js';

test('only a plain path on this server is a place to go after signing in', () => {
	for (const ok of ['/', '/interact/graph/abc', '/a?b=c']) assert.equal(safeNext(ok), ok);
	for (const bad of ['//evil.example', '/\t/evil.example', '/\n/evil.example', '/\\evil.example', '\\\\evil', 'http://evil.example', 'evil', '/ /x', `/${'a'.repeat(600)}`]) {
		assert.equal(safeNext(bad), '/', JSON.stringify(bad));
	}
	assert.equal(safeNext(undefined), '/');
});

test('requests that change something must come from the same origin', () => {
	assert.ok(sameOrigin('GET', {host: '127.0.0.1', origin: 'http://evil.example'}));
	assert.ok(sameOrigin('POST', {host: '127.0.0.1', origin: 'http://127.0.0.1'}));
	assert.ok(sameOrigin('POST', {host: '127.0.0.1:8090', origin: 'http://127.0.0.1:8090'}));
	assert.ok(!sameOrigin('POST', {host: '127.0.0.1', origin: 'http://127.0.0.1:3000'}));
	assert.ok(!sameOrigin('POST', {host: '127.0.0.1', origin: 'null'}));
	assert.ok(!sameOrigin('POST', {host: '127.0.0.1'}), 'no Origin and no Sec-Fetch-Site');
	assert.ok(sameOrigin('POST', {host: '127.0.0.1', 'sec-fetch-site': 'same-origin'}));
	assert.ok(!sameOrigin('POST', {host: '127.0.0.1', 'sec-fetch-site': 'same-site'}));
});

test('codes work once and expire; sessions expire; only hashes are stored', () => {
	const dir = mkdtempSync(path.join(tmpdir(), 'web-auth-'));
	let now = 1_000_000;
	const a = new WebAuth(dir, () => now);
	const code = a.issueCode();
	const session = a.redeem(code)!;
	assert.ok(a.valid(session));
	assert.equal(a.redeem(code), undefined, 'single use');
	const late = a.issueCode();
	now += 6 * 60_000;
	assert.equal(a.redeem(late), undefined, 'five minutes');
	const file = readFileSync(path.join(dir, 'sessions.json'), 'utf8');
	assert.ok(!file.includes(session) && !file.includes(code), 'hashes only');
	assert.equal(statSync(path.join(dir, 'sessions.json')).mode & 0o777, 0o600);
	assert.ok(new WebAuth(dir, () => now).valid(session), 'survives a restart');
	now += 31 * 24 * 60 * 60_000;
	assert.ok(!a.valid(session), 'thirty days');
	assert.ok(!a.valid('x'.repeat(200)) && !a.valid(undefined) && !a.valid(''));
	assert.equal(cookieOf('a=1; yena_web=abc; b=2'), 'abc');
	assert.equal(cookieOf('yena_webx=abc'), undefined);
	const other = mkdtempSync(path.join(tmpdir(), 'web-auth-link-'));
	symlinkSync(path.join(dir, 'sessions.json'), path.join(other, 'sessions.json'));
	assert.ok(!new WebAuth(other, () => 1_000_000).valid(session), 'a symlinked file is not read');
	rmSync(dir, {recursive: true, force: true});
	rmSync(other, {recursive: true, force: true});
});

test('sign-out ends every session', () => {
	const a = new WebAuth(undefined);
	const s1 = a.redeem(a.issueCode())!;
	const s2 = a.redeem(a.issueCode())!;
	assert.equal(a.signOutAll(), 2);
	assert.ok(!a.valid(s1) && !a.valid(s2));
});
