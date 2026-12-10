# web

Module pages behind a sign-in, on the yenapi host's web server (`host.server`; port, address and proxy settings are the host's: yenapi's README, § Web server). Modules register routes; web serves them. WebSocket endpoints are not web's: a module registers its own through `host.server.registerUpgrade`.

## Commands
| Command | What it does |
|---|---|
| `web status` | Shows the server state, its address, the sign-ins and the registered routes |
| `web link [path]` | Prints a link that signs a browser in (once, 5 minutes) |
| `web sign-out` | Ends every browser session (only you can run it) |

The command runs in the yenapi service. On a host without its own server (the old yena) web 0.3 refuses to load and says why.

## Routes API
A module registers pages through web's public entry `src/public.ts` (through its own adapter `src/deps/web.ts`):

```ts
const off = registerRoute({module: 'demo', endpoint: 'page', methods: ['GET'], handle: req => ({status: 200, type: 'text/html; charset=utf-8', body: '<p>Hi</p>'})});
```

- A route is `/<module>/<endpoint>`; `endpoint` has 1 to 8 segments, each 1 to 64 characters of `[a-z0-9._-]` that start with a letter or digit. A `prefix` route also takes deeper paths; the remainder arrives as `req.rest`.
- Methods are `GET` and `POST`. Everything else (`OPTIONS` included) is answered 405 with no CORS headers.
- `maxBodyBytes` is at most 1 MiB (`MAX_BODY_BYTES`, default 64 KiB). A larger body is answered 413.
- At most 64 routes; a duplicate module and endpoint is refused. `registerRoute` returns an idempotent unregister function.
- `webBaseUrl()` gives the host's address (`YENA_WEB_URL`, else `http://127.0.0.1:<port>` without `:80`); `webStatus()` the host server's state; `webRoutes()` the registered routes; `clientAddress(req)` the host's proxy-aware client address.
- A handler that throws is answered 500 `Internal error` (the error text is only logged). A status outside 100 to 599 is also 500.
- Every response carries fixed security headers (`nosniff`, `no-referrer`, `no-store`, `X-Frame-Options: DENY`, `Cross-Origin-Resource-Policy: same-origin`, a strict `Content-Security-Policy` without inline scripts). They win over a handler's own headers; `Access-Control-*` headers from handlers are dropped, and so are their `Content-Length`, `Content-Type`, `Transfer-Encoding` and `Connection` (the content type goes in `type`).

## Data
None.

## Events
None.

## Dependencies
`core` (the text kit, for the command's output); the yenapi host (`host.server`).

## Limits and known risks
- Pages need a sign-in: run `web link` and open the printed link once (5 minutes); the browser keeps a session cookie for 30 days; `web sign-out` ends every session. The cookie is `Secure` when the host's proxy says the browser came over HTTPS.
- URLs over 2048 characters, encoded slashes or `..` segments and more than 32 query keys are refused; the connection limits are the host server's.

## Development
`dev check web` (run inside the yenapi tree; `tsc` and `tsx` come from `/app/node_modules`).
