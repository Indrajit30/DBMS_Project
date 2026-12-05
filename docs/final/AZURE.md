# Azure PostgreSQL connection setup

The current team server is `multiwarehouse-indrajit.postgres.database.azure.com`, with administrator `multiwarehouse`, PostgreSQL 17 and 32 GiB storage. The Azure firewall must allow the computer running setup. This page records configuration, not verification that the account receives a free allowance.

From the integrated repository root on the configured Mac:

```sh
node scripts/configure-azure.mjs
```

The script asks for the database administrator password with terminal echo disabled. It verifies TLS with certificate verification enabled, creates an empty database named `multiwarehouse` if absent, and saves its connection URL and a newly generated application JWT secret in root `.env.azure`. The file is git-ignored and created with owner-only permissions. Existing configuration files are not overwritten, and existing database contents are preserved. No migrations or synthetic data are loaded by this command. Do not paste the file or password into chat or commit it.

After setup succeeds, migrations can use that file without printing its contents:

```sh
DOTENV_CONFIG_PATH="$PWD/.env.azure" npm run db:migrate
```

Do not run the simple local seed before the full generator: generation requires empty application tables. The full load and actual Azure counts/storage must be verified separately before publishing a full-data deployment claim. The application host still needs to be configured and allowed by the database firewall; allowing the developer's IP alone does not grant access to the future host.

## Full synthetic load

After applying migrations to the empty application database, run `node scripts/load-azure.mjs` from the repository root. It uses the private `.env.azure` configuration, verifies the target server/database, bulk-loads a million order items, appends role/demo scenarios, runs ANALYZE and checks warehouse counts and inventory bounds. Actual Azure evidence is saved separately as `azure-generator-load.json` and `azure-counts.json` in `docs/final/evidence/`. Never rerun it against an occupied database; it refuses rather than deleting existing orders. The Python virtual environment/dependencies from the root README must already be installed.

## Free Render application with the full Azure database

The root `render.yaml` defines one free Docker web service that serves all three portals plus the API. It does not create a Render database or load/reload data on each release. Its startup only applies pending shared migrations. Future deploys wait for successful repository checks. Render generates the JWT secret, and DATABASE_URL is supplied privately at setup; it never appears in the blueprint.

1. In Render, create a Blueprint from this repository and select the branch containing the integrated app (`integration/final`, or `main` after PR #6 is merged).
2. Confirm the web service plan is **Free**. For DATABASE_URL, run `node scripts/copy-azure-url.mjs` in your Mac Terminal, then paste into Render's private environment-variable field. This helper copies the parsed value to the clipboard without printing credentials. Do not paste it into chat.
3. Find the service's documented outbound IP ranges in Render's **Connect → Outbound** panel. Add only those ranges to Azure PostgreSQL Networking firewall rules, alongside the developer's existing rule. If Render supplies CIDR ranges, convert them to start/end addresses for Azure; never use the all-addresses shortcut. Region choices and outbound ranges are service-specific.
4. Deploy and wait for health to pass, then test `/shop/`, `/warehouse/`, and `/manager/` using the fictional role guides. Keep DB_SSL and certificate verification enabled.

Deployment update: https://multiwarehouse.onrender.com is live, and external API/browser checks passed for all three roles; evidence is in `docs/final/evidence/public-deployment.json`. Azure data loading and public application verification are recorded separately. Free app sleep/startup and the account's service limits still apply; Azure charges/allowances are those shown in the user's own subscription.

References: [Render Blueprint](https://render.com/docs/blueprint-spec), [Render outbound IPs](https://render.com/docs/outbound-ip-addresses), [Azure firewall rules](https://learn.microsoft.com/en-us/azure/postgresql/network/how-to-networking-servers-deployed-public-access-add-firewall-rules).

## Production API verification against Azure

After the data load and a production build, `node scripts/verify-azure.mjs` starts a temporary local production server connected to Azure. It checks health, all three portal pages, actual role-account logins and customer/staff/manager access boundaries. Its evidence explicitly labels this as local application verification with a real Azure database, not a publicly reachable app. It makes no order or inventory mutations.
