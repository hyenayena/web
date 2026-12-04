import type {ModulePlugin} from '../../../src/api.js';
import {createWebCommand} from './commands.js';
import {baseUrlOf, BIND, readWebConfig} from './config.js';
import {noopLog} from './log.js';
import {configureAuth, configureWeb, setWebStatus} from './registry.js';
import {WebAuth} from './auth.js';
import {createServerControl, type ServerControl} from './server.js';
import {configureProxy, readProxy} from './proxy.js';

const plugin: ModulePlugin = host => {
	const log = (host.log ?? noopLog).child('web');
	const port = readWebConfig(process.env);
	const proxied = readProxy(process.env);
	const config = 'error' in proxied ? proxied : port;
	configureWeb(config);
	if (!('error' in proxied)) configureProxy(proxied.proxy, proxied.from);
	configureAuth(new WebAuth(host.dataDir));
	let created: ServerControl | undefined;
	const control: ServerControl = {
		start() {
			if ('error' in config) {
				setWebStatus({state: 'failed', error: config.error});
				return;
			}
			created ??= createServerControl({port: config.port, bind: BIND, baseUrl: baseUrlOf(config), log});
			created.start();
		},
		stop() {
			created?.stop();
		},
		status() {
			return created ? created.status() : {state: 'stopped'};
		},
	};
	log.debug('plugin loaded');
	return [createWebCommand({control, log})];
};

export default plugin;
