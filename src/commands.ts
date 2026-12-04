import type {Command, CommandContext, Logger} from '../../../src/api.js';
import {commandError, line, printStyled, span, table} from './deps/core.js';
import {authOf, webLink, webRoutes, webUpgrades} from './registry.js';
import type {ServerControl} from './server.js';
import type {WebStatus} from './types.js';

const RETRY_SECONDS = 30;
const NOT_RUNNING = 'not running in this process; it runs while the yena app is open';

export type WebCommandDeps = {control: ServerControl; log: Logger};

function serverText(status: WebStatus, headless: boolean): string {
	if (headless) return NOT_RUNNING;
	switch (status.state) {
		case 'running':
			return 'running';
		case 'starting':
			return 'starting';
		case 'busy':
			return `port ${status.port} is busy (another program or yena uses it); retrying every ${RETRY_SECONDS} s`;
		case 'failed':
			return `failed: ${status.error ?? 'unknown error'}`;
		default:
			return NOT_RUNNING;
	}
}

function printStatus(ctx: CommandContext, status: WebStatus): void {
	const headless = ctx.headless === true;
	const shown = headless ? ({state: 'stopped'} as WebStatus) : status;
	const tone = shown.state === 'running' ? 'ok' : shown.state === 'failed' ? 'error' : shown.state === 'busy' ? 'warn' : 'muted';
	const blocks = [
		line(span('Server   ', {tone: 'muted'}), span(serverText(status, headless), {tone})),
		line(span('Address  ', {tone: 'muted'}), shown.baseUrl ?? '-'),
		line(span('Port     ', {tone: 'muted'}), shown.port === undefined ? '-' : String(shown.port)),
	];
	const sessions = authOf()?.count() ?? 0;
	blocks.push(line(span('Sign-in  ', {tone: 'muted'}), `${sessions} browser session${sessions === 1 ? '' : 's'} (web link signs one in, web sign-out ends all)`));
	const ws = webUpgrades();
	if (ws.length > 0) blocks.push(line(span('Sockets  ', {tone: 'muted'}), `${ws.join(', ')} (their own authentication)`));
	const routes = webRoutes();
	if (routes.length === 0) {
		printStyled(ctx, [...blocks, line(span('No module has registered a page.', {tone: 'muted'}))]);
		return;
	}
	const rows = routes.map(r => [r.module, `/${r.module}/${r.endpoint}${r.prefix ? '/…' : ''}`, `${r.methods.join(', ')}${r.public ? ' (public)' : ''}`]);
	printStyled(ctx, [...blocks, line(''), table(rows, {head: ['Module', 'Path', 'Methods']})]);
}

export function createWebCommand(deps: WebCommandDeps): Command {
	let exitHooked = false;
	let autostarted = false;
	return {
		name: 'web',
		description: 'The local web server that serves module pages',
		usage: 'web <subcommand>',
		args: [{name: 'subcommand', description: 'status'}],
		autostart: true,
		// Runs in the background service when one runs (host Command.service): one per container, shared by every window.
		service: true,
		agent: 'safe',
		subcommands: [
			{name: 'status', usage: 'web status', description: 'Show the server state, its address, sign-ins and the routes', agent: 'safe'},
			{
				name: 'link',
				usage: 'web link [path]',
				description: 'Print a link that signs a browser in to the module pages (works once, for 5 minutes)',
				agent: 'confirm',
				args: [{name: 'path', description: 'The page to open after signing in, e.g. /interact/graph/<id> (default /)'}],
			},
			{name: 'sign-out', usage: 'web sign-out', description: 'End every browser session (only you can run it)', agent: 'deny'},
		],
		async run(args, ctx) {
			if (ctx.headless !== true) {
				deps.control.start();
				if (!exitHooked) {
					exitHooked = true;
					process.once('exit', deps.control.stop);
				}
			}
			const [sub, ...rest] = args;
			if (sub === undefined) {
				if (!autostarted) {
					autostarted = true;
					return;
				}
				if (ctx.showHelp) ctx.showHelp();
				else ctx.print('web <subcommand>');
				return;
			}
			autostarted = true;
			if (sub === 'link') {
				if (rest.length > 1) throw commandError('usage', 'Usage: web link [path]');
				const p = rest[0] ?? '/';
				if (!/^\/?[A-Za-z0-9._~/-]{0,256}$/.test(p) || p.includes('//')) throw commandError('invalid', 'The path is a page path such as /interact/graph/<id>');
				ctx.print(`Open in a browser on this machine (once, within 5 minutes): ${webLink(p)}`);
				return;
			}
			if (sub === 'sign-out') {
				if (rest.length > 0) throw commandError('usage', 'Usage: web sign-out');
				if (ctx.signal) throw commandError('failed', '"web sign-out" is only for you to run in the console, never for an assistant');
				const n = authOf()?.signOutAll() ?? 0;
				deps.log.info('web sign-out', {sessions: n});
				ctx.print(`Signed out ${n} browser session${n === 1 ? '' : 's'}`);
				return;
			}
			if (sub !== 'status') throw commandError('usage', `Unknown subcommand: ${sub.slice(0, 64)}. See "web help"`);
			if (rest.length > 0) throw commandError('usage', 'Usage: web status');
			printStatus(ctx, deps.control.status());
		},
	};
}
