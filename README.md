# web

One local web server for module pages. Modules register routes; web serves them on a single port that is reachable only from your machine.

## Commands
| Command | What it does |
|---|---|
| `web status` | Shows the server state, its address and the registered routes |

The server starts when the yena app opens (the command runs once at UI start) and never in a headless run. See `help web`.

## Environment
| Variable | Meaning |
|---|---|
| `YENA_WEB_PORT` | Port of the server, 1 to 65535 (default 80: module pages and WebSocket endpoints such as /doer). Set it before `./yena rebuild`: compose publishes the same port on the host's `127.0.0.1`. An invalid value is reported by `web status` and nothing listens. |
| `YENA_WEB_URL` | The address people and doers reach yena at, e.g. `https://yena.example.com` behind a Cloudflare Tunnel: `web link`, interact's page links and `web status` use it instead of `http://127.0.0.1`. Only `http(s)://<host>[:port]`; anything else is a config error (`web status`, nothing listens). |
| `YENA_WEB_PROXY` | `cloudflare` when yena sits behind a Cloudflare Tunnel: on a connection from this machine or a private network (the tunnel, Docker's gateway) the client address comes from `CF-Connecting-IP` (rate limits, `WebRequest.remote`, doer blocks), and with `X-Forwarded-Proto: https` the session cookie gets `Secure`. A direct client from a public address cannot forge either. Unset: the socket's peer, never a header. Another value: `web status` reports it and nothing listens. |
| `YENA_WEB_PROXY_FROM` | Only these addresses are the proxy: IPs or IPv4 CIDRs, comma-separated (e.g. `172.30.0.0/29`, a Docker network holding only the proxy and yena). Unset: any private address counts, so another container on the proxy's network could forge `CF-Connecting-IP` and `X-Forwarded-Proto`. Needs `YENA_WEB_PROXY`; an invalid value is reported by `web status` and nothing listens. |

## Routes API
A module registers pages through web's public entry `src/public.ts` (through its own adapter `src/deps/web.ts`):

```ts
const off = registerRoute({module: 'demo', endpoint: 'page', methods: ['GET'], handle: req => ({status: 200, type: 'text/html; charset=utf-8', body: '<p>Hi</p>'})});
```

- A route is `/<module>/<endpoint>`; `endpoint` has 1 to 8 segments, each 1 to 64 characters of `[a-z0-9._-]` that start with a letter or digit. A `prefix` route also takes deeper paths; the remainder arrives as `req.rest`.
- Methods are `GET` and `POST`. Everything else (`OPTIONS` included) is answered 405 with no CORS headers.
- `maxBodyBytes` is at most 1 MiB (`MAX_BODY_BYTES`, default 64 KiB). A larger body is answered 413.
- At most 64 routes; a duplicate module and endpoint is refused. `registerRoute` returns an idempotent unregister function.
- `webBaseUrl()` gives `http://127.0.0.1:<port>` (without `:80`); `webStatus()` the server state; `webRoutes()` the registered routes.
- A handler that throws is answered 500 `Internal error` (the error text is only logged). A status outside 100 to 599 is also 500.
- Every response carries fixed security headers (`nosniff`, `no-referrer`, `no-store`, `X-Frame-Options: DENY`, `Cross-Origin-Resource-Policy: same-origin`, a strict `Content-Security-Policy` without inline scripts). They win over a handler's own headers; `Access-Control-*` headers from handlers are dropped, and so are their `Content-Length`, `Content-Type`, `Transfer-Encoding` and `Connection` (the content type goes in `type`).

## Data
None.

## Events
None.

## Dependencies
`core` (the text kit, for the command's output).

## Limits and known risks
- Pages need a sign-in: run `web link` and open the printed link once (5 minutes); the browser keeps a session cookie for 30 days; `web sign-out` ends every session. Compose publishes the port on every interface (`YENA_WEB_BIND=127.0.0.1` keeps it local). WebSocket endpoints (`registerUpgrade`) are not behind the sign-in and authenticate themselves.
- Inside the container the server binds all interfaces (`0.0.0.0`) so the published port works; do not publish it differently in `compose.yaml`.
- URLs over 2048 characters, encoded slashes or `..` segments, more than 32 query keys, more than 64 connections and slow requests (15 s) are refused.
- When the port is busy the server retries every 30 s and `web status` says so.

## Development
`dev check web` (run inside the yena tree; `tsc` and `tsx` come from `/app/node_modules`).
