# NM MART development checks

These files are based on c4626ba. The Step 1 archive includes changed files only. Extract at the repository root on a working branch. Review any local changes to package.json and package-lock.json before replacing them. No database changes are needed for these checks.

## Run the checks

Use Node 24 and npm 11. From the repository root run:

```sh
npm ci
npm run check
```

The combined command stops on the first failing phase. Run npm run lint, npm test or npm run build individually for details. Lint covers JS/JSX, React hook order, undefined identifiers and duplicate JSX props. It does not enforce every style or hook dependency rule. ESLint 9 is pinned for the installed React plugins. It reports an upstream support warning. Upgrade the plugin set with ESLint when compatible.

The test runner verifies the required paths in scripts/tests.json and the local service file. It also discovers new .test.js, .test.cjs and .test.mjs files under src and scripts. Add mandatory new suites to the manifest and update paths on renames. The scripts directory is ignored except for explicitly tracked source files.

## Local NM Sahayak

The replacement local service only returns theme proposals. Saving a draft still requires approval in the app. It binds to 127.0.0.1 on port 4178. Keep this service local.

1. Configure VITE_SUPABASE_URL (HTTPS) and VITE_SUPABASE_ANON_KEY in .env.local for the same project as the app. Never add a service-role key. Restart the service after editing configuration.
2. Install Ollama on the same computer, start it and run `ollama pull qwen3:4b`. The default local Ollama port is 11434.
3. Run `npm run sahayak:local` and open http://127.0.0.1:4178/health. Expect available true when the model is present. Health checks do not verify login.
4. In a second terminal run `npm run dev`. The service accepts localhost and 127.0.0.1 on port 5200. For a different trusted app origin set SAHAYAK_ORIGIN to its exact origin in the shell before starting the service.
5. Sign in as an active platform super-admin. Ask for a button color change, review the preview and cancel to test without saving. The service checks the session and admin profile with Supabase. Only the instruction and validated theme context are sent to local Ollama as user input.

Automated service tests use simulated authorization and Ollama responses. Check real authentication, model generation and approval separately in staging.
