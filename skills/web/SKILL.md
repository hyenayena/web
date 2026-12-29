---
name: web
description: Open yena's pages in the user's browser and find out why a page does not open, with the web console command. Use when the user needs a link to a page of a module, is asked to sign in, or a page is unreachable.
commands: web
---

# Pages of yena

Console tool: `mcp__yena__run_command`.

- `web link [path]` makes a link that signs one browser in: once, within 5 minutes. It asks the user, and it is a key to
  their yena: give it only to them, here in the chat, and never put it in a file, a commit or a message to others.
- `web status` shows whether the server runs, its address and the pages there are.
- `web sign-out` ends every browser's sign-in. Only the user can run it.

## A page does not open
- The link was used or is older than 5 minutes: make a new one.
- The address in `web status` is not the one the user reaches yena by: the server's owner sets `YENA_WEB_URL`.
- The page is not in the list of `web status`: its module is not installed or did not load (`log problems`).
