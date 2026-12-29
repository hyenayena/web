import type {ModulePlugin} from '../../../src/api.js';
import {createWebCommand} from './commands.js';
import {noopLog} from './deps/host.js';
import {configureAuth, configureServer} from './registry.js';
import {WebAuth} from './auth.js';
import {createPageHandler} from './pages.js';

const plugin: ModulePlugin = host => {
	const log = (host.log ?? noopLog).child('web');
	const server = host.server;
	if (!server) throw new Error('web 0.3 needs a host with its own web server (yenapi)');
	configureServer(server);
	configureAuth(new WebAuth(host.dataDir, Date.now, log));
	server.handleRequests(createPageHandler({log, clientAddress: req => server.clientAddress(req), viaHttps: req => server.viaHttps(req)}));
	log.debug('plugin loaded');
	return [createWebCommand({log})];
};

export default plugin;
