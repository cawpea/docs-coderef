# Design

## 1. Running

`src/runner.ts` の `buildCommand` builds the command line, and
`runner.ts` の `Runner#start` starts it (the short path resolves through this paragraph).

**Runs stop after 10 minutes** (`runner.ts` の `TIMEOUT_MS`).

<a id="c-no-retry"></a>
**A failed run is not retried**: retries hide flaky dependencies.

## 2. Limits

`infra/main.tf` の `local.service_env.worker` holds the worker environment, and
`main.tf` の `google_cloud_run_v2_service.worker` runs it.
