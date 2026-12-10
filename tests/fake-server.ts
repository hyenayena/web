import type {ModuleServer, RequestHandler, ServerStatus} from '../../../src/api.js';

/** A stand-in for the host's server view: a settable status, the handler web gives it. */
export function fakeServer(status: ServerStatus = {state: 'stopped'}, baseUrl = 'http://127.0.0.1') {
	const state = {status, handler: undefined as RequestHandler | undefined};
	const server: ModuleServer = {
		registerUpgrade: () => () => {},
		handleRequests(handle) {
			state.handler = handle;
			return () => void (state.handler = undefined);
		},
		status: () => state.status,
		baseUrl: () => baseUrl,
		clientAddress: req => (req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''),
		viaHttps: () => false,
	};
	return {server, state};
}
