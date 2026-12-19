# M365 Graph Lab

Three small Microsoft developer tools for Node.js 22 or later.

- Generate a searchable, offline OneDrive storage report with `node index.mjs --demo`. Open `reports/demo.html` to inspect synthetic examples.
- Check Microsoft Graph v1.0 field declarations with `node tools/graph-schema-check/check.mjs`.
- Check Azure public cloud and Microsoft Entra endpoint metadata with `node tools/cloud-check/check.mjs`.

## Connecting a test account

Install dependencies with `pnpm install --frozen-lockfile --ignore-scripts`. Register a single-tenant Entra desktop application with `http://localhost` as the redirect URI. Copy `config.example.json` to `config.local.json` and configure the tenant ID, client ID and expected user principal name. Never put a password or token in the config file.

Use `node index.mjs --live` for an interactive report. The application requests delegated User.Read and Files.Read. It reads file metadata only. Results may be partial after 100 pages or 50,000 items. Matching names and sizes are hints and do not establish content equality.

On Windows, `--connect` enables a DPAPI-protected MSAL cache for the current user. Use `--check` for a bounded integration test or `--report` for a fresh report. Keep reports and cached credentials private.

Run `node --test` for offline tests, `node verify.mjs` to include public endpoint checks, or `node verify.mjs --signed-in` for the full suite after connecting a test account.

[中文使用说明](README.md)
