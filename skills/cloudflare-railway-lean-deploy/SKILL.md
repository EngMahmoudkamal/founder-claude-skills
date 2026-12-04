---
name: cloudflare-railway-lean-deploy
description: Ship and harden a lean Node.js + SQLite (WAL) web app on Railway behind Cloudflare's free plan. Use when putting a Railway service behind a custom domain on Cloudflare, choosing which DNS records to proxy, fixing redirect loops or SSL errors, adding a www-to-root redirect, reading the real visitor IP or country safely, keeping SQLite data durable across deploys, or writing a pre/post-deploy gate. Includes a DNS proxy checklist, Full (strict) SSL steps, a Cloudflare-aware client-IP module, SQLite WAL setup with online backups, and a predeploy-check script.
---

# Cloudflare + Railway lean deploy (Node.js + SQLite)

```
visitor ──TLS──> Cloudflare edge ──TLS──> Railway edge ──> Node app ──> SQLite on a volume (/data)
              (DNS, cache, WAF,        (custom domain,      (one replica)
               redirects, HSTS)         cert, healthcheck)
```

One small server, one database file, one replica. It is cheap and fast, and it stays reliable if the
four places below are set up right.

## 1. DNS: what to proxy (orange cloud) and what not (grey cloud)

| Record | Proxy? | Why |
|---|---|---|
| Apex `example.com` → Railway target (CNAME, flattened by Cloudflare) | **Proxied** | Web traffic: TLS, cache, WAF, redirects |
| `www` → `example.com` (CNAME) | **Proxied** | Needed so the www → root redirect rule can run |
| `MX` | DNS only (cannot be proxied) | Mail |
| Mail hosts (`mail.`, `smtp.`), email provider CNAMEs (DKIM `*._domainkey`, return-path / bounce subdomains) | **DNS only** | Mail and DKIM verification break behind the proxy |
| TXT: SPF, DMARC, site verification, platform domain verification | n/a (TXT is never proxied) | Keep them exact; one SPF record only |
| `_acme-challenge` CNAMEs, any non-HTTP service (SSH, DB, game, VPN) | **DNS only** | The proxy only carries HTTP(S) |

Checklist:
- [ ] Every record the email provider gave you is grey; their dashboard shows "verified".
- [ ] Only one SPF TXT record exists (`v=spf1 … -all` or `~all`); DMARC present (`_dmarc`).
- [ ] The Railway custom domain shows its certificate as issued.
- [ ] No leftover A/AAAA records for the same name pointing at an old host.

## 2. TLS: Full (strict), never Flexible

1. In Railway, add the custom domain(s) and create the DNS record Railway shows.
2. If Railway cannot finish issuing its certificate while the record is proxied, set that record to
   **DNS only** until Railway shows the certificate as active, then switch it back to **Proxied**.
3. Cloudflare → SSL/TLS → **Full (strict)**. *Flexible* makes Cloudflare talk HTTP to an origin that
   redirects to HTTPS: an endless redirect loop (`ERR_TOO_MANY_REDIRECTS`).
4. Edge Certificates: **Always Use HTTPS** on, **Minimum TLS 1.2**, **Automatic HTTPS Rewrites** on.
5. HSTS last, once every subdomain serves HTTPS: start with `max-age=86400`, raise to 6–12 months
   after a week. Add `includeSubDomains` only if every subdomain is HTTPS; `preload` is hard to undo.

## 3. `www` → root with a 301 that keeps path and query

Cloudflare → Rules → **Redirect Rules** (available on Free):
- When: `http.host eq "www.example.com"`
- Then: Dynamic redirect, expression `concat("https://example.com", http.request.uri.path)`,
  status **301**, **Preserve query string** on.

The `www` DNS record must exist and be proxied, or the rule never sees the request. Verify:

```bash
curl -sI "https://www.example.com/pricing?ref=x" | grep -iE "^(HTTP|location)"
# HTTP/2 301 / location: https://example.com/pricing?ref=x
```

Also stop the Railway hostname (`*.up.railway.app`) from serving a second public copy: redirect
any request whose `Host` is not the canonical domain to it (skip the health path so Railway's
healthcheck still works), or accept it and make sure nothing trusts Cloudflare headers on it (next).

## 4. Real visitor IP and country, safely

`cf-connecting-ip` and `cf-ipcountry` are just request headers. Anyone who calls your origin
hostname directly can send them. Trust them **only** when the address that connected to Railway's
edge is a Cloudflare edge address. `templates/client-ip.mjs` does exactly that:

```js
import { clientInfo, refreshCloudflareRanges } from './client-ip.mjs';
await refreshCloudflareRanges();                 // optional; falls back to the bundled list
const { ip, country, viaCloudflare } = clientInfo(req);
// use `ip` for rate limits and audit logs, `country` (or null) for regional pricing/routing
```

- Do **not** use `app.set('trust proxy', true)` in Express with this setup: `req.ip` becomes the
  left-most `X-Forwarded-For` entry, which the client controls.
- Confirm once which header carries the platform peer: log headers on a debug route, request it
  through Cloudflare and directly, then remove the route.
- Rate limits keyed on a spoofable value are no limits. Key them on `clientInfo(req).ip`.

## 5. SQLite that survives deploys

`templates/db.mjs` (Node's built-in `node:sqlite`, same PRAGMAs for better-sqlite3):

- **The database lives on a Railway Volume** (`DATA_DIR`, e.g. `/data`). The container filesystem
  is wiped on every deploy. The template refuses to start without `DATA_DIR`.
- **`journal_mode=WAL`** (readers don't block the writer), `busy_timeout=5000`, `foreign_keys=ON`,
  `synchronous=NORMAL` (use `FULL` for money: no lost last transaction after a power cut).
- **One replica.** A volume attaches to one instance; two replicas writing one SQLite file is
  how data gets lost. Scale up (CPU/RAM), not out.
- **Backups with `VACUUM INTO`** (consistent while the app writes), followed by `integrity_check`,
  keep N, and copy them **off the volume** on a schedule. Never copy `app.db` alone: the newest
  data may still be in `app.db-wal`. Test a restore once.
- **Graceful shutdown:** on `SIGTERM`, stop accepting requests, `wal_checkpoint(TRUNCATE)`, close.
- **Migrations** in a `schema_migrations` table, applied at startup inside a transaction.

## 6. The deploy gate

```bash
node scripts/predeploy-check.mjs pre --test "npm test"        # in the repo, before deploying
# deploy (railway up / git push)
node scripts/predeploy-check.mjs post --url https://example.com --www \
     --origin https://myapp.up.railway.app --version-path /version.json --expect-version 1.4.2
```

`pre`: no tracked `.env` or database files, no secret patterns in tracked files, start script,
lockfile, tests pass. `post`: home 200, served through Cloudflare (`cf-ray`), HSTS, `nosniff`,
clickjacking protection, `/health` 200 and uncached, the version you just shipped is live,
HTTP → HTTPS, `www` → root 301 with path and query, origin host not serving a second copy.

Set a **Railway healthcheck path** (e.g. `/health` in `railway.json` → `deploy.healthcheckPath`) so
a build that fails to boot never receives traffic, and keep `/health` outside rate limits.

## Free-plan facts that bite

- **Upload limit:** request bodies over **100 MB** are rejected at Cloudflare's edge. Chunk large
  uploads or send them to object storage directly.
- **Timeouts:** an origin that takes longer than **100 s** to answer returns error **524**. Move
  long jobs to a background worker and poll.
- **HTML is not cached by default.** Cache hashed static assets hard
  (`Cache-Control: public, max-age=31536000, immutable`); `no-store` on API, auth and `/health`.
  Never "Cache Everything" on pages that show a signed-in user.

## Anti-patterns

- Flexible SSL; proxying mail records; two SPF records.
- Trusting `cf-*` or `X-Forwarded-For` headers without checking where the request came from.
- SQLite on the container filesystem, more than one replica, or file-copy backups during writes.
- Declaring a deploy done without checking that the live version matches what you built.
