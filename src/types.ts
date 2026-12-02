import type {Duplex} from 'node:stream';

export type WebMethod = 'GET' | 'POST';

export type WebRequest = {
	method: WebMethod;
	module: string;
	endpoint: string;
	rest: readonly string[];
	query: Readonly<Record<string, string>>;
	headers: Readonly<Record<string, string>>;
	body: Uint8Array;
};

export type WebResponse = {
	status: number;
	type?: string;
	body?: string | Uint8Array;
	headers?: Readonly<Record<string, string>>;
};

export type WebRoute = {
	module: string;
	endpoint: string;
	methods: readonly WebMethod[];
	prefix?: boolean;
	maxBodyBytes?: number;
	handle(req: WebRequest): WebResponse | Promise<WebResponse>;
};

export type WebState = 'stopped' | 'starting' | 'running' | 'busy' | 'failed';

export type WebStatus = {state: WebState; port?: number; baseUrl?: string; error?: string; since?: number};

/** A WebSocket endpoint at an exact path; it brings its own authentication (no page cookie is checked). */
export type WebUpgradeRequest = {
	method?: string;
	url?: string;
	headers: Readonly<Record<string, string | string[] | undefined>>;
	socket: {remoteAddress?: string};
};

export type WebUpgrade = {
	module: string;
	path: string;
	handle(req: WebUpgradeRequest, socket: Duplex, head: Buffer): void;
};

/** What the registry needs of the sign-in store (auth.ts). */
export type WebAuthStore = {issueCode(): string; redeem(code: string): string | undefined; valid(session: string | undefined): boolean; count(): number; signOutAll(): number};

export type WebRouteInfo = {module: string; endpoint: string; methods: readonly WebMethod[]; prefix: boolean};
