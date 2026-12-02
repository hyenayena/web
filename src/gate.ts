import type {WebResponse} from './types.js';

export type GateInput = {method: string; module: string; endpoint: string; headers: Readonly<Record<string, string>>};

export function admitRequest(_req: GateInput): WebResponse | undefined {
	// The page sign-in (auth.ts) runs before this; per-route checks go here.
	return undefined;
}
