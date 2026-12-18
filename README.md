# static-utilities

Small, single-page utility apps that run entirely in the browser: no accounts, no
tracking, nothing to install. Each folder is one app, served at its own subdomain.

| App | Folder |
|---|---|
| Stopwatch & Timer | [`stopwatch/`](stopwatch/) |

Games live in the sibling repo, **static-games**, which has the same shape.

## Run locally

```sh
python3 -m http.server 8000      # then open http://localhost:8000/stopwatch/
node --test test/*.test.js       # unit tests
CHROME_BIN=/path/to/chrome node dev/browser-test.mjs   # browser click-throughs
```

No build step and no dependencies: plain HTML, CSS and JavaScript, Node 22+ for the tests.
To use the apps on your own site, change `shared/site.js` (where "← All apps" points).

## Hosting

Every app folder is deployed to `$REMOTE_PATH/<folder>/` and served at
`https://<folder>.$APPS_DOMAIN/` by one wildcard nginx server block. Both repos deploy
into the same `$REMOTE_PATH`. The server files live in `server/` (this repo only).
`server/render.sh` fills them in from `.env` into `server/out/`.

One-time setup. A wildcard DNS record (`*.$APPS_DOMAIN`) must already point at the server.
1. `cp .env.example .env`, fill it in, then run `server/render.sh`.
2. Copy `server/out/` to the server. Then, with sudo, install:
   - `apps-common.conf` as `/etc/nginx/snippets/apps-common.conf`
   - `apps-http.conf` as `/etc/nginx/sites-available/apps.conf`, linked into `sites-enabled`
   - `__404.html` into `$REMOTE_PATH/_errors/`

   Then run `nginx -t && systemctl reload nginx`.
3. Deploy each repo: `./deploy.sh --dry-run`, then `./deploy.sh`.
4. Issue the certificate for every deployed app:
   `sudo bash add-certificate-names.sh $APPS_DOMAIN $REMOTE_PATH`.
5. Replace `apps.conf` with `apps-https.conf`, then run `nginx -t && systemctl reload nginx`
   and `certbot renew --dry-run`.

**Adding an app later:** deploy it, then run `add-certificate-names.sh` again. It rebuilds
the one certificate with every deployed app's name, and `deploy.sh` reminds you when one
is missing. Names that aren't on the certificate, including made-up ones, get a browser
TLS warning. Over HTTPS, any name on the certificate without an app shows the 404 page.

## License

MIT (see LICENSE). Third-party data bundled with an app is credited on that app's page.
