# Deployment handoff

The app is deployable as one Node service plus PostgreSQL. It serves the built landing page and all three portals from the same origin; no separate frontend services, CORS exceptions or manager-only API process are needed.

## Any Node host

- Node 22.18+; build command `npm ci && npm run build`.
- Environment: DATABASE_URL, a fresh JWT_SECRET (32+ characters), NODE_ENV=production, PORT supplied by the host.
- For managed PostgreSQL: DB_SSL=true; leave DB_SSL_REJECT_UNAUTHORIZED=true. Use the provider's trusted CA configuration rather than disabling validation.
- Before serving a release: `node backend/dist/db/migrate.js`. The migration runner uses a database lock/checksums and does not rewrite applied migrations.
- Start: `npm start`. Health endpoint: `/api/health` (queries PostgreSQL).
- Root `/`, customer `/shop/`, staff `/warehouse/`, manager `/manager/`. Tokens are in-memory bearer tokens, not stored in browser localStorage. Roles/scopes reload from the database on each protected request.

Choose storage capacity from the **actual measured table/index totals** in evidence, plus room for WAL, temporary query work, backups and future growth. The assignment's 256 MB figure is a recommendation, not proof this lot-level ledger fits that capacity. Do not deploy a trimmed dataset while claiming the million-row requirement is met.

## Docker Compose

```sh
cp .env.example .env
# Set fresh hex POSTGRES_PASSWORD and JWT_SECRET in .env.
docker compose up --build -d
```

The database is internal to the compose network; only the app port is published. It has a health check and a persistent volume. The container builds the same production app, installs production dependencies, runs as the node user, and applies the unchanged migration chain before startup. Do not commit the filled .env. Container-image build/start still needs a running Docker daemon; consult final verification for what was actually run.

To load full data, run the Python generator from an environment that can reach the database (inside its network or a temporary admin connection). Do not publish PostgreSQL to the internet just to seed it. Set DATABASE_URL through your host's secret mechanism; avoid putting credentials in reports/commits. Use `--alerts 0 --recalls 0` so manager alerts come from actual risk scans. Keep a fixed --as-of/seed in the report. Append scenarios afterward with ALLOW_DEMO_SEED=true and DEMO_PASSWORD set, using the compiled `backend/dist/modules/manager/fixtures/demo.js` entry. These are fictional public-demo accounts, never personal accounts.

After loading, run ANALYZE, verify the row counts/inventory ledger and exercise all roles using a second machine. Run a manager risk check; the appended labeled scenes provide imbalance and batch-quality evidence without hard-coded alert rows. With the corrected generator, recent sales are present; MANAGER_AS_OF may still be pinned when deliberately demonstrating an older historical snapshot.

## Release checks

1. Health endpoint reaches the full database; `/shop/`, `/warehouse/`, `/manager/` assets load with correct paths.
2. Unauthenticated protected requests get 401, wrong roles 403, foreign customer orders 404, and staff cannot access unassigned warehouses.
3. A five-unit split order reserves atomically, staff dispatch both parts, customer tracking updates and returns require eligible delivery within 45 days.
4. Manager transfer approval reserves within the same transaction as its protection check. Staff dispatch/partial receipt never double-count in transit.
5. Quarantine blocks dispatch; reallocation preserves the customer's obligation; receipt stays unavailable until inspection. Only eligible units are restocked.
6. The deployed database itself has at least a million primary rows and matches the posted counts, sizes and evidence.
7. Publish the real URL and purpose-created role credentials only after the team verifies online access. Save the final project page for course submission.

December 5 update: the full PostgreSQL dataset is now loaded and verified on the team's Azure server. The selected application path is a free Render web service using that Azure database; follow [AZURE.md](AZURE.md). The public application is now [https://multiwarehouse.onrender.com](https://multiwarehouse.onrender.com), with external HTTPS API and browser checks passed for all three roles. See [public evidence](evidence/public-deployment.json). Retain the previous app image/commit and a database backup for rollback; do not undo additive migrations by editing the applied SQL file.
