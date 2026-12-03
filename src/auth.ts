import {createHash, randomBytes} from 'node:crypto';
import {lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import path from 'node:path';

export const COOKIE = 'yena_web';
export const CODE_MS = 5 * 60_000;
export const SESSION_MS = 30 * 24 * 60 * 60_000;
const MAX_SESSIONS = 64;
const MAX_CODES = 32;
const FILE = 'sessions.json';

const hash = (token: string): string => createHash('sha256').update(token).digest('hex');
const token = (): string => randomBytes(32).toString('base64url');

/**
 * Who may open module pages: a one-time code (from "web link") becomes a session cookie.
 * Only hashes are kept, in memory and in <data>/sessions.json (0600), so a leaked file opens nothing.
 */
export class WebAuth {
	readonly #codes = new Map<string, number>();
	#sessions = new Map<string, number>();
	readonly #file: string | undefined;
	readonly #now: () => number;

	constructor(dataDir: string | undefined, now: () => number = Date.now) {
		this.#file = dataDir === undefined ? undefined : path.join(dataDir, FILE);
		this.#now = now;
		this.#load();
	}

	#load(): void {
		if (!this.#file) return;
		try {
			const st = lstatSync(this.#file);
			if (!st.isFile() || st.size > 64 * 1024) return;
			const raw = JSON.parse(readFileSync(this.#file, 'utf8')) as {v?: number; sessions?: Record<string, number>};
			if (raw.v !== 1 || typeof raw.sessions !== 'object' || raw.sessions === null) return;
			for (const [h, exp] of Object.entries(raw.sessions)) if (/^[0-9a-f]{64}$/.test(h) && typeof exp === 'number' && exp > this.#now()) this.#sessions.set(h, exp);
		} catch {
			// No file yet, or a damaged one: nobody is signed in.
		}
	}

	#save(): void {
		if (!this.#file) return;
		try {
			mkdirSync(path.dirname(this.#file), {recursive: true, mode: 0o700});
			const tmp = `${this.#file}.${randomBytes(6).toString('hex')}.tmp`;
			writeFileSync(tmp, JSON.stringify({v: 1, sessions: Object.fromEntries(this.#sessions)}), {mode: 0o600, flag: 'wx'});
			renameSync(tmp, this.#file);
		} catch {
			// Sessions stay valid in memory; they are lost on the next restart.
		}
	}

	#prune(): void {
		const now = this.#now();
		for (const [k, exp] of this.#codes) if (exp <= now) this.#codes.delete(k);
		for (const [k, exp] of this.#sessions) if (exp <= now) this.#sessions.delete(k);
	}

	/** A one-time sign-in code, valid 5 minutes. */
	issueCode(): string {
		this.#prune();
		if (this.#codes.size >= MAX_CODES) this.#codes.delete(this.#codes.keys().next().value as string);
		const code = token();
		this.#codes.set(hash(code), this.#now() + CODE_MS);
		return code;
	}

	/** Burns a code and returns a new session token, or undefined. */
	redeem(code: string): string | undefined {
		this.#prune();
		const h = hash(code);
		if (!this.#codes.has(h)) return undefined;
		this.#codes.delete(h);
		if (this.#sessions.size >= MAX_SESSIONS) {
			const oldest = [...this.#sessions].sort((a, b) => a[1] - b[1])[0];
			if (oldest) this.#sessions.delete(oldest[0]);
		}
		const session = token();
		this.#sessions.set(hash(session), this.#now() + SESSION_MS);
		this.#save();
		return session;
	}

	valid(session: string | undefined): boolean {
		if (!session || session.length > 128) return false;
		const exp = this.#sessions.get(hash(session));
		return exp !== undefined && exp > this.#now();
	}

	count(): number {
		this.#prune();
		return this.#sessions.size;
	}

	signOutAll(): number {
		const n = this.#sessions.size;
		this.#sessions = new Map();
		this.#codes.clear();
		this.#save();
		return n;
	}
}

export function cookieOf(header: string | undefined): string | undefined {
	if (!header) return undefined;
	for (const part of header.split(';')) {
		const [k, ...v] = part.trim().split('=');
		if (k === COOKIE) return v.join('=');
	}
	return undefined;
}

/** Secure when the browser came over HTTPS (behind the configured proxy), so the cookie never travels in plain HTTP. */
export const sessionCookie = (session: string, secure = false): string =>
	`${COOKIE}=${session}; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`;

/**
 * Only a plain path on this server is a valid place to go after signing in. Browsers drop tabs and newlines from a
 * URL, so "/<tab>/evil.example" would become "//evil.example": any control character, space or backslash is refused.
 */
export const safeNext = (next: string | undefined): string =>
	next !== undefined && /^\/(?!\/)[\x21-\x7e]{0,511}$/.test(next) && !next.includes('\\') ? next : '/';

/**
 * Cookies are not split by port, so a page from another local server (http://127.0.0.1:3000) counts as the same site
 * and SameSite=Strict lets it send yena's cookie. A request that changes something must come from yena's own origin.
 */
export function sameOrigin(method: string | undefined, headers: Readonly<Record<string, string | string[] | undefined>>): boolean {
	if (method === 'GET' || method === 'HEAD') return true;
	const origin = headers['origin'];
	const host = headers['host'];
	if (typeof host !== 'string' || host === '') return false;
	if (typeof origin === 'string') return origin === `http://${host}` || origin === `https://${host}`;
	return headers['sec-fetch-site'] === 'same-origin';
}

export const SIGN_IN_PAGE = `<!doctype html><meta charset="utf-8"><title>yena</title><body style="font-family:system-ui;max-width:36em;margin:4em auto;padding:0 1em">
<h1>Sign in to yena's pages</h1><p>This page needs a sign-in. In yena, run <code>web link</code> and open the link it prints (it works once, for 5 minutes).</p></body>`;
