# Baresto API

Run `bun run migrate` before starting the updated API. Migration 0006 adds dining rooms, table assignments and branding URLs. Restaurant owners manage layout, menus, and branding through `/api/v2/dining`. Sign in with the restaurant name, username and password.


This directory is a standalone Bun 1.3.14 project. Use PostgreSQL 17, its client utilities and Redis 8. Copy .env.example to .env and set DATABASE_URL and REDIS_URL for local use. Set a long random URL-safe POSTGRES_PASSWORD for Compose.

Run bun install --frozen-lockfile, bun run check, bun run build and bun run start. For source development use bun run dev. The default API listens on loopback port 3309. Run docker compose up --build -d for a new isolated installation. Its one-shot migration service runs Drizzle after PostgreSQL initializes the compatibility schema. Terminate TLS at the reverse proxy and forward WebSocket upgrades. The database and Redis remain private.

For an empty external database, load database/legacy.sql once with psql -X -v ON_ERROR_STOP=1 --single-transaction before bun run migrate. Never load this baseline over existing data. Django migration history is separate. Existing Django installations require the rehearsal and financial comparisons before any switch. Use bun run test with an isolated PostgreSQL role allowed to create and remove temporary databases and a dedicated test Redis instance. This builds a new fixture database and removes it at exit. Avoid using production credentials.

Run bun run contracts to generate docs/openapi-v2.json. Publish it as a versioned build artifact for consumers. API operations use /api/v2. Connect over WSS to /api/v2/events and send a JSON object containing token within five seconds. Connected and subsequent messages carry id and topic. Deduplicate by id, invalidate relevant queries and refetch authoritative state on reconnect. Never put credentials in URLs.

The Django migration tools and v1 source remain in the original migration checkout. This standalone server serves only v2. Never run both versions as production writers. A fresh database starts without accounts.

## V2 platform operator

Apply Drizzle migration 0003 before starting this version, including for staff login. Leave the three PLATFORM variables unset to disable operator access. Configure a single named operator through the deployment secret store. Set PLATFORM_ORIGIN to the exact HTTPS admin origin without a trailing slash. Local development accepts http://127.0.0.1:5174. Route /api/v2/platform/ through the same origin and preserve the browser Origin header.

Set PLATFORM_USER to the operator name. Generate PLATFORM_HASH locally from a unique password using the following Bash commands in a private terminal. Store only the Argon2id output. Use single quotes around the hash in Compose env files to preserve dollar signs.

```bash
read -r -s -p 'Operator password ' operator_password
printf '%s' "$operator_password" | bun -e 'const p=await Bun.stdin.text(); if(p.length<16 || p.length>256) throw Error("Use 16 to 256 characters"); console.log(await Bun.password.hash(p,{algorithm:"argon2id"}))'
unset operator_password
```

Operator sign-in requires only a username and password. Keep the password and hash out of source control, frontend variables, tickets and logs. Rotate credentials and restart every API instance to invalidate existing operator sessions. Sessions expire after 30 minutes. PostgreSQL limits attempts per direct peer per minute. Behind a proxy, peers can share a limit. Configure trusted ingress limits before public deployment.

Provision a pending workspace, deliver its temporary credentials securely, and let the owner change the password and submit the business and primary branch details. Activation is a separate audited decision. The first branch defaults to Asia/Kathmandu and zero tax. Verify the business configuration before trading.

## Restaurant browser and deployment

Configure RESTAURANT_ORIGIN to match the restaurant browser exactly, including scheme and non-default port. Local development uses http://127.0.0.1:5173. In production use HTTPS. Forward /api/v2/ through the restaurant origin, including upgrades for /api/v2/events. Preserve Origin. Platform and restaurant hosts must be distinct. Keep the Bun listener private. Browser sign-in, rotation and logout under /api/v2/browser require the configured origin. The rotating refresh credential uses a path-scoped HttpOnly cookie. Access tokens stay in browser memory.

For backups use PostgreSQL 17 client utilities. Set PGHOST, PGPORT, PGUSER, PGDATABASE and a protected PGPASSFILE. Set BACKUP_DIR outside the checkout. Schedule scripts/backup.sh daily, transfer backups to encrypted off-host storage and monitor successful completion. Test recovery into a new empty database using pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d restore_test FILE.dump. Verify tenant counts, invoice totals and payment aggregates before switching writers. Revoke old sessions after a disaster recovery. Database dumps do not include external media.

This build still depends on the compatibility schema. It lacks full management, reporting, refund, storage and notification coverage. Do not cut over production data until a fresh read-only migration rehearsal, reconciliation and rollback test succeed.
## Branch settings, layout and menu

Back up PostgreSQL before upgrading. Apply migrations 0004 through 0006 with bun run migrate before deploying the API or clients. Do not reload the compatibility schema. Session branch selection uses a tenant-consistent composite foreign key. After POST /api/v2/account/branch refresh the session immediately. The previous access credential expires and other devices keep their own branch.

Restaurant-wide admins edit the business, opening hours and tax, categories, shared dish definitions and modifiers. Branch managers and admins can edit their floor plan and branch menu overrides. Layout coordinates are percentages. Floor and table writes require the revision returned by the current read. Occupancy follows live service. Archive referenced data to preserve past receipts. Use only disposable test databases for the fixture suite.


## Related private repositories

[API](https://github.com/bishalbaniya/restaurant-backend) · [Staff web](https://github.com/bishalbaniya/restaurant-web) · [Super admin](https://github.com/bishalbaniya/restaurant-admin) · [Expo app](https://github.com/bishalbaniya/restaurant-mobile)

Each project installs and builds independently. Apply the API migrations before updating clients.
