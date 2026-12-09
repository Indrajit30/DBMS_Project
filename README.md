# Multiwarehouse Order Fulfillment and Returns

One fictional retailer, exactly three warehouses, and three server-enforced roles. Customers reserve orders without overselling and follow split shipments; warehouse employees fulfill assigned work and inspect returns; managers find operational risks and take traceable action.

The integrated application uses **one Express/TypeScript API, one PostgreSQL database through pg/parameterized SQL, and one React/TypeScript/Vite build**. Production serves all role portals from the same Node process:

- `/` — application home.
- `/shop/` — customer catalog, bag, checkout, own orders, tracking, cancellation and return requests.
- `/warehouse/` — assigned warehouse queues, packing/dispatch, simulated tracking, transfer receiving and return inspection.
- `/manager/` — evidence-driven stock/quality alerts, safe transfer approval, quarantine/reallocation, reassessment and audit.

Payments and carrier events are simulated. All demo data and accounts are fictional.

## Live application

**[https://multiwarehouse.onrender.com](https://multiwarehouse.onrender.com)** — free Render web service connected to the full Azure PostgreSQL database.

| Portal | URL | Fictional demo account |
|---|---|---|
| Customer | [Shop](https://multiwarehouse.onrender.com/shop/) | `customer@demo.test` |
| Warehouse employee | [Warehouse](https://multiwarehouse.onrender.com/warehouse/) | `staff@demo.test` |
| Manager | [Manager](https://multiwarehouse.onrender.com/manager/) | `manager@demo.test` |

Purpose-created demo password: `LocalDemo!2026`. The customer can also register a fictional account. These are shared course-demo accounts; do not enter personal customer data. The free web service can sleep when idle, so the first request may take longer. Actual public API/role/browser verification is recorded in [public deployment evidence](docs/final/evidence/public-deployment.json); full Azure counts are recorded separately in [Azure evidence](docs/final/evidence/azure-counts.json).

## Quick local demonstration

Requirements: Node **22.18+**, npm, and PostgreSQL tools (`initdb`, `pg_ctl`, `createdb`, `psql`) on PATH. Do not run initdb as root. From the repository root:

```sh
npm ci
npm run demo
```

The command builds the production app, creates a temporary isolated database, loads a coherent three-warehouse scenario, and prints one URL. The database is removed when the command stops; this is a disposable preview, not persistence or deployment.

| Role | Purpose-created demo sign-in |
|---|---|
| Customer | `customer@demo.test` |
| Warehouse employee (A and B only) | `staff@demo.test` |
| Manager (all warehouses) | `manager@demo.test` |

Local password for these fictional accounts: `LocalDemo!2026`. Set DEMO_PASSWORD when preparing persistent scenarios to choose another purpose-created password. The staff account cannot access Warehouse C; a second manager is available as `manager2@demo.test`.

## Persistent local development

Create an empty PostgreSQL database, copy `backend/.env.example` to `backend/.env`, and set its DATABASE_URL and a fresh JWT_SECRET of at least 32 characters. Then:

```sh
npm ci
npm run db:migrate
# Fictional scenarios; allow appending only to your intended demo database.
ALLOW_DEMO_SEED=true npm run db:scenarios
npm run dev
```

Vite prints the frontend URL (normally http://127.0.0.1:5173), proxies `/api` to the shared API on port 3000, and serves all three portals. `npm run db:seed` remains Member 1's simpler local reference seed, with its original `@local.test` accounts. The two seeds reuse an existing three-warehouse network; they do not create six warehouses. Do not seed reference/demo data before a scale load; the generator requires empty application tables.

## Checks

```sh
npm run typecheck
npm test
npm run build
npm run test:integration
npm run test:browser
```

`npm test` runs unit/adapter checks and labels database suites skipped without their opt-in URLs. `test:integration` creates and removes isolated customer/manager test databases and runs all module suites and real workflow/race checks. `test:browser` needs a production build and Google Chrome (`npx playwright install chrome` if absent); it tests all roles on one production server, not three preview servers. Browser screenshots go to ignored `artifacts/browser/`.

The old `node --test src` script has been replaced with portable recursive test-file discovery. CI configuration is in `.github/workflows/checks.yml`. Actual executed results, environment and limits are in [final verification](docs/final/VERIFICATION.md).

## Data and performance

The primary scale target is **at least 1,000,000 order_items rows**, generated with skewed customers/products and realistic timing. Buying five units on one line is still one row.

```sh
python3 -m venv data-generation/.venv
# Windows activation/interpreter paths differ.
data-generation/.venv/bin/python -m pip install -e ./data-generation
data-generation/.venv/bin/python -m unittest discover -s data-generation -p 'test_*.py'
# Disposable local full load and actual EXPLAIN/size evidence:
npm run test:scale
```

For a persistent target, apply migrations to an empty database and run the generator with DATABASE_URL set, `--alerts 0 --recalls 0 --as-of <fixed UTC timestamp>` and `--report <path>`. Then append the labeled demo scenarios; this creates credible imbalance/quality cases without inventing detected evidence. No application data is silently truncated or deleted. Generator load results and actual plans are under `docs/final/evidence/`; the scale check's temporary database is removed, so those results do not imply deployment.

## Production

For the team's full Azure PostgreSQL database plus a free Render application, follow [the Azure/Render setup guide](docs/final/AZURE.md). Root `render.yaml` contains only the free app service; connection secrets are supplied privately.

`npm run build` builds every portal and compiles the backend. Set DATABASE_URL, JWT_SECRET, NODE_ENV=production and PORT, run `node backend/dist/db/migrate.js`, then `npm start`. All browser assets and API routes share the same origin. Managed PostgreSQL TLS options are in `backend/.env.example`; keep certificate verification enabled.

Alternatively, copy root `.env.example` to `.env`, set fresh URL-safe database/password secrets and run `docker compose up --build`. The app migrates on startup and the database uses a persistent volume. No dataset or demo credentials are automatically loaded into the container; see [deployment](docs/final/DEPLOYMENT.md).

## Final handoff

For the December 10 presentation, see the [recent demo orders and store refresh](docs/final/DECEMBER_10_DEMO.md) and [proposed scope expansion](docs/final/NEXT_LEVEL.md). The scope expansion is a roadmap, not an implemented feature claim.

- [Integration and verification](docs/final/VERIFICATION.md), [release checklist](docs/final/HANDOFF.md), and [12-minute team pitch](docs/final/PITCH_SCRIPT.md).
- [Customer guide](docs/final/guides/customer.md), [warehouse guide](docs/final/guides/warehouse.md), [manager guide](docs/final/guides/manager.md).
- [Project page material](docs/final/PROJECT_PAGE.md), [deployment instructions](docs/final/DEPLOYMENT.md).
- [Shared API/database contract](docs/INTEGRATION_CONTRACT.md), [typed schema and ER model](docs/midterm/ER_SCHEMA.md).

The source branches retain each member's work. Integration changes are prepared for review on `integration/final`; main is not merged automatically. The public Render/Azure application and fictional role accounts are now published above. PR review/merge, team rehearsal and course submission remain team actions.

Connected operations: [warehouse tasks, manager control center, supplier purchasing, customer updates and optional Gemini setup](docs/final/OPERATIONS_UPGRADE.md).
