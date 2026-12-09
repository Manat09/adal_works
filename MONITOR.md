# Koktem Monitor — web version

The same monitor as the desktop app, as a static site (GitHub Pages or any host).
The site opens without sign-in. It carries its own read-only, revocable access code
(the same kind as the desktop activation token). Codes are stored only as SHA-256
hashes in `public.koktem_monitor_clients`; set `enabled = false` to revoke one.

- Do not edit `renderer.mjs`, `model.mjs`, `registry.mjs`, `styles.css` or
  `index.html` here: change `desktop/src/` and run `node scripts/sync-site.mjs`.
- Web-only files: `web-client.mjs` (fetch + sign-in), `web.css`.
- Needs the `koktem-monitor` Edge Function version with CORS headers.
