/** `YENA_WEB_PROXY=cloudflare`: yena sits behind a Cloudflare Tunnel (or Cloudflare in front of a local proxy). */
export const PROXY_ENV = 'YENA_WEB_PROXY';
export type WebProxy = 'cloudflare';

// Only a connection from this machine or a private network (the tunnel, Docker's gateway) can be the proxy; anyone
// reaching the port directly from the internet has a public address, so a header they forge is ignored.
// (No node:net here: the public entry stays free of networking modules, so the checks are plain code.)
const V4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const V6 = /^[0-9a-f:]{2,39}$/i;

const isV4 = (ip: string): boolean => V4.test(ip);
const isV6 = (ip: string): boolean => V6.test(ip) && ip.includes(':') && (ip.match(/::/g) ?? []).length <= 1;
const isIp = (ip: string): boolean => isV4(ip) || isV6(ip);

let proxy: WebProxy | undefined;

export function readProxy(env: Readonly<Record<string, string | undefined>>): {proxy?: WebProxy} | {error: string} {
	const raw = env[PROXY_ENV];
	if (raw === undefined || raw === '') return {};
	if (raw === 'cloudflare') return {proxy: raw};
	return {error: `Invalid ${PROXY_ENV} (cloudflare, or unset)`};
}

export function configureProxy(p: WebProxy | undefined): void {
	proxy = p;
}

type Req = {headers: Readonly<Record<string, string | string[] | undefined>>; socket: {remoteAddress?: string}};

const peerOf = (req: Req): string => (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');

/** 127/8, 10/8, 172.16/12, 192.168/16, ::1 and fc00::/7. */
function near(ip: string): boolean {
	if (isV4(ip)) {
		const [a, b] = ip.split('.').map(Number) as [number, number];
		return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
	}
	if (!isV6(ip)) return false;
	const low = ip.toLowerCase();
	return low === '::1' || /^f[cd][0-9a-f]{0,2}:/.test(low);
}

const one = (v: string | string[] | undefined): string | undefined => (typeof v === 'string' ? v.trim() : undefined);

/** Did this request come through the configured proxy? */
export const fromProxy = (req: Req): boolean => proxy !== undefined && near(peerOf(req));

/** The client's address: the proxy's `CF-Connecting-IP` when the request came through it, else the socket's peer. */
export function clientAddress(req: Req): string {
	if (fromProxy(req)) {
		const ip = one(req.headers['cf-connecting-ip'])?.replace(/^::ffff:/, '');
		if (ip !== undefined && isIp(ip)) return ip;
	}
	return peerOf(req);
}

/** The browser reached yena over HTTPS (the proxy says so), so cookies may be marked Secure. */
export const viaHttps = (req: Req): boolean => fromProxy(req) && one(req.headers['x-forwarded-proto'])?.toLowerCase() === 'https';
