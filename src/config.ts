// One port for module pages (behind a sign-in) and WebSocket endpoints such as /doer.
export const DEFAULT_PORT = 80;
export const PORT_ENV = 'YENA_WEB_PORT';
/** The address people and doers reach yena at, e.g. https://yena.example.com behind a Cloudflare Tunnel. */
export const URL_ENV = 'YENA_WEB_URL';
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/;
// Inside the container; compose decides which host interfaces publish it.
export const BIND = '0.0.0.0';

export function originFor(port: number): string {
	return port === 80 ? 'http://127.0.0.1' : `http://127.0.0.1:${port}`;
}

export type WebConfig = {port: number; url?: string};

/** `YENA_WEB_URL`: http(s)://<host>[:port], no path, query or user; the host lowercased, a trailing slash dropped. */
export function readUrl(raw: string | undefined): {url?: string} | {error: string} {
	if (raw === undefined || raw === '') return {};
	const m = /^(https?):\/\/([^/?#@\s]+)\/?$/i.exec(raw.trim());
	const host = m?.[2]?.toLowerCase();
	if (!m || host === undefined || !HOST.test(host)) return {error: `Invalid ${URL_ENV} (http(s)://<host>[:port], no path)`};
	return {url: `${(m[1] as string).toLowerCase()}://${host}`};
}

export function readWebConfig(env: Readonly<Record<string, string | undefined>>): WebConfig | {error: string} {
	const u = readUrl(env[URL_ENV]);
	if ('error' in u) return u;
	const raw = env[PORT_ENV];
	if (raw === undefined || raw === '') return {port: DEFAULT_PORT, ...u};
	if (/^\d{1,5}$/.test(raw)) {
		const port = Number(raw);
		if (port >= 1 && port <= 65535) return {port, ...u};
	}
	return {error: `Invalid ${PORT_ENV} (a port from 1 to 65535)`};
}

/** Where links point: YENA_WEB_URL when set, else this machine's loopback address. */
export const baseUrlOf = (c: WebConfig): string => c.url ?? originFor(c.port);
