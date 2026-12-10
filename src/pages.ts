import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Logger} from '../../../src/api.js';
import {encodeBody, finalHeaders, invokeRoute, resolveRequest} from './dispatch.js';
import {authOf} from './registry.js';
import {cookieOf, safeNext, sameOrigin, sessionCookie, SIGN_IN_PAGE} from './auth.js';
import type {WebResponse} from './types.js';

export type PageDeps = {
	log: Logger;
	/** The proxy-aware client address and HTTPS check of the host server. */
	clientAddress(req: IncomingMessage): string;
	viaHttps(req: IncomingMessage): boolean;
};

function send(res: ServerResponse, resp: WebResponse, close: boolean): Promise<number> {
	const body = encodeBody(resp);
	const headers = finalHeaders(resp);
	headers['Content-Length'] = String(body.byteLength);
	if (close) headers.Connection = 'close';
	return new Promise(resolve => {
		res.once('close', () => resolve(body.byteLength));
		res.writeHead(resp.status, headers);
		res.end(body);
	});
}

function readBody(req: IncomingMessage, max: number): Promise<Uint8Array | 'too-large' | 'aborted'> {
	return new Promise(resolve => {
		const chunks: Buffer[] = [];
		let size = 0;
		let done = false;
		const finish = (value: Uint8Array | 'too-large' | 'aborted'): void => {
			if (done) return;
			done = true;
			req.off('data', onData);
			resolve(value);
		};
		const onData = (chunk: Buffer): void => {
			size += chunk.byteLength;
			if (size > max) return finish('too-large');
			chunks.push(chunk);
		};
		req.on('data', onData);
		req.once('end', () => finish(Buffer.concat(chunks)));
		req.once('error', () => finish('aborted'));
		req.once('aborted', () => finish('aborted'));
	});
}

/** Serves the module pages on the host's web server: the sign-in, then the routes. */
export function createPageHandler(deps: PageDeps): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
	const {log, clientAddress, viaHttps} = deps;

	const reject = async (req: IncomingMessage, res: ServerResponse, resp: WebResponse): Promise<number> => {
		const bytes = await send(res, resp, true);
		if (!req.complete) req.destroy();
		return bytes;
	};

	const signIn = async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
		const auth = authOf();
		const url = new URL(req.url ?? '/', 'http://local');
		if (url.pathname === '/login' && req.method === 'GET' && auth) {
			const session = auth.redeem(url.searchParams.get('code') ?? '');
			if (session) {
				log.info('web sign-in');
				await send(res, {status: 303, body: '', headers: {Location: safeNext(url.searchParams.get('next') ?? undefined), 'Set-Cookie': sessionCookie(session, viaHttps(req))}}, true);
			} else {
				await reject(req, res, {status: 401, type: 'text/html; charset=utf-8', body: SIGN_IN_PAGE.replace('This page needs a sign-in.', 'This sign-in link was used or has expired.')});
			}
			return false;
		}
		if (auth?.valid(cookieOf(req.headers.cookie))) {
			if (sameOrigin(req.method, req.headers)) return true;
			log.info('web cross-origin request refused', {method: req.method});
			await reject(req, res, {status: 403, body: 'Forbidden: this request did not come from a yena page'});
			return false;
		}
		await reject(req, res, {status: 401, type: 'text/html; charset=utf-8', body: SIGN_IN_PAGE});
		return false;
	};

	const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
		const started = Date.now();
		const resolved = resolveRequest({method: req.method ?? '', url: req.url ?? '', headers: req.headers});
		const open = resolved.ok && resolved.route.public === true && resolved.request.method === 'GET';
		if (!open && !(await signIn(req, res))) return;
		if (!resolved.ok) {
			await reject(req, res, resolved.response);
			return;
		}
		const {route, request, maxBody} = resolved;
		const declared = Number(req.headers['content-length'] ?? 0);
		if (declared > maxBody) {
			await reject(req, res, {status: 413, body: 'Payload too large'});
			return;
		}
		const body = await readBody(req, maxBody);
		if (body === 'aborted') return;
		if (body === 'too-large') {
			await reject(req, res, {status: 413, body: 'Payload too large'});
			return;
		}
		const remote = clientAddress(req);
		const resp = await invokeRoute(route, {...request, body, ...(remote && {remote})}, log);
		const bytes = await send(res, resp, false);
		log.debug('web request', {module: route.module, endpoint: route.endpoint, method: request.method, status: resp.status, ms: Date.now() - started, bytes});
	};

	return handle;
}
