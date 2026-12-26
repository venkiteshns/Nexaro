# Nexaro remediation progress

**25 December 2026 · Stage 1.1 hosted verification complete**

The test harness, provider fixtures and isolated database configuration are in place. Seven unit and harness tests passed locally and on GitHub Actions. The hosted Docker job also verified both database smoke tests and teardown after normal and intentional failure runs. The Phase 1 audit is the source for findings A1–A10.

## Stage 2 A1 password reset

**26 December 2026 · Implemented locally, hosted verification pending**

The previous password update trusted a browser verification flag and accepted an email and a new password without server-side proof. The reset request now stores a dedicated 10-minute challenge with a 60-second resend cooldown and a five-attempt cap. `POST /api/auth/verify-password-reset` atomically consumes a verified challenge and returns a five-minute reset grant. `POST /api/auth/update-password` requires that grant and consumes it atomically before writing. The grant binds the email, account ID, role and password version. The password and stored refresh token update together on the matching active account.

The user and admin reset forms send the new grant. Release the frontend and backend together. Any in-flight reset must restart after deployment. If a database write fails after grant consumption, the user must request a new code. Existing access tokens continue to expire under the current policy. Broader session revocation and signup OTP changes remain separate findings.

Eight local regression tests exercise missing, mismatched, expired and reused grants, concurrent resets, OTP attempt limits, invalid passwords, admin reset and account-state changes. The new Compose integration case exercises real Redis OTP and grant consumption and a MongoDB password update with synthetic account and mail fixtures. That case could not run locally because the Docker daemon is unavailable.

## Stage 1.1 GitHub Actions verification

[integration.yml](../.github/workflows/integration.yml) defines two jobs on GitHub-hosted Ubuntu 24.04. It runs on pull requests or manual dispatch once available in GitHub. The jobs use read-only repository permissions and check out without persisting credentials. Checkout v4.2.2 and setup-node v4.4.0 are pinned to full commit SHAs. The workflow contains no deployment, publication, or secret references.

The unit job selects Node 24 from `.nvmrc`, verifies the major version, logs the exact Node and npm versions, installs both projects with `npm ci`, and checks that neither lockfile changes. It runs both unit suites and backend lint. Frontend lint remains visible and non-blocking. Its full output appears in its own step, and a failure is written to the job summary and shown as a warning.

The Docker job renders and checks the Compose isolation settings, then runs `npm --prefix back-end run test:integration`. The existing Dockerfile builds the Node 24 container from the backend lockfile with `npm ci`. The test launcher verifies and logs the exact container Node version. MongoDB and Redis run on the internal network with temporary data storage and no published ports. There are no env files, bind mounts, or production credentials in the runtime configuration. Checkout credentials are not persisted, the build context excludes dotenv and credential files, and the isolated test worker uses synthetic provider values with unmocked fetch blocked.

The wrapper verifies that Docker reports no containers, networks, or volumes carrying the run's Compose project label after teardown. A separate workflow step runs `npm --prefix back-end run test:integration -- --verify-failure-cleanup`. That mode starts the same dependencies and substitutes a runner command that deliberately exits 42. Any other exit code or leftover resource fails that check. Cleanup is scoped to the individual test project.

| Check | Observed result |
| --- | --- |
| Workflow and pinning | **Passed.** Both jobs succeeded for draft [PR #172](https://github.com/venkiteshns/Nexaro/pull/172), head `a8f4c50`. Reviewed both complete job logs from [Integration verification #1](https://github.com/venkiteshns/Nexaro/actions/runs/51655103058). |
| Hosted runtime | Both Ubuntu jobs used Node **v24.22.3** and npm **11.19.1**. The backend test container ran Node **v24.24.0** and its build logged npm **11.21.3**. Docker Engine **28.0.4**, Compose **v2.38.2**. |
| Unit suites, backend lint and lockfiles | **Passed.** Five backend tests, two frontend tests, and backend lint. Both host installs used `npm ci` and the lockfile diff check passed. The backend image also built with `npm ci`. [Unit and lint job](https://github.com/venkiteshns/Nexaro/actions/runs/51655103058/job/159670415842) |
| Frontend lint | **Failed as a visible, non-blocking check.** Four unused-variable errors on the hosted checkout. Three were in the tracked worker signup files and one was an unused React import in `Ceo.jsx`. The local checkout had eight errors at the preparation stage, including five in untracked review components. |
| MongoDB commit and rollback | **Passed.** The test confirmed a writable replica-set primary, committed a two-document write and verified that a second transaction rolled back. [Docker integration job](https://github.com/venkiteshns/Nexaro/actions/runs/51655103058/job/159670415443) |
| Redis TTL and atomic consumption | **Passed.** A key set with `EX: 60` had a positive TTL within 60 seconds. Of two concurrent `GETDEL` calls, exactly one returned the value. |
| Docker cleanup | **Passed twice.** The wrapper reported zero project-scoped containers, networks and volumes after the normal run exited **0** and the intentional failure run exited **42**. |

GitHub emitted a warning that the pinned checkout and setup-node actions target Node 20 and were forced to run on Node 24. The workflow completed successfully. This run verified test infrastructure against disposable fixtures. Application authentication, payment behavior, and teardown after abrupt runner termination remain outside the verified scope.

## Runtime and dependencies

| Component | Stage 1 choice | Reason |
| --- | --- | --- |
| Node.js | Node 24 LTS is the baseline in [.nvmrc](../.nvmrc) and the test container. The runner requires Node 24 or newer. | The locked Vite 8 and Mongoose 9 accept Node 24. The locked ESLint 10 accepts Node 24 and newer. Local checks used Node 26.10.0 and npm 11.19.1. The exact hosted runner and container versions are recorded above. |
| Backend test runner | Built-in `node:test` and `node:assert/strict` | Both apps use ESM. The previous backend test script referenced Jest without declaring it. The built-in runner supports asynchronous tests and scoped mocks. |
| Backend integration and API | Mongoose and the existing Redis client. Use Node HTTP for future API requests. | Exercises the installed application drivers. The database smoke suite verifies infrastructure behavior. An API suite can start Express on an ephemeral port inside the test container after configuring test dependencies. |
| Frontend tests | Built-in runner for browser-independent helpers | The frontend previously had no test script. Component rendering, route behavior and browser tests remain future work. Evaluate a Vite-compatible Vitest release, React Testing Library and jsdom for those tests with a test Vite configuration that disables dotenv loading. Add browser tooling when a cross-service journey requires it. |
| Infrastructure | Docker Engine and Compose v2 or later, plus MongoDB 7.0 and Redis 8 test images | MongoDB runs as a single-member replica set for transaction tests. Redis starts as a separate disposable instance. CI should record the image digests used for verification. |

Stage 1 adds no npm dependencies and leaves both package lockfiles intact. Fresh installations use each app's existing lockfile through `npm ci`. The first container build requires access to the npm registry and the container registry.

## How to run

From the repository root, with the Node 24 LTS line selected:

```sh
npm --prefix back-end ci
npm --prefix front-end ci
npm --prefix back-end test
npm --prefix front-end test
npm --prefix back-end run test:integration
```

The integration script starts a disposable Compose project, waits for MongoDB to elect the test primary and for Redis to respond, runs the smoke suites, and tears down the project. Compose gives each run a unique project name. For a configuration-only check:

```sh
docker compose --env-file /dev/null -f compose.test.yml config -q
```

## Test architecture

| Path | Role |
| --- | --- |
| `back-end/test/unit/` | Backend helper behavior, isolated test-process behavior and provider fixture contracts |
| `back-end/test/integration/` | Container-only MongoDB transaction and Redis TTL/consumption smoke tests |
| `back-end/test/support/` | Test-scoped provider mocks |
| `front-end/test/unit/` | Browser-independent frontend behavior |
| `scripts/run-tests.mjs`, `scripts/test-no-fetch.mjs` | Test worker environment and default fetch guard |
| `compose.test.yml`, `docker/test.Dockerfile`, `scripts/test-integration.sh` | Container configuration, dependency readiness and cleanup |

Add `back-end/test/api/` for HTTP route and role/ownership suites and `back-end/test/fixtures/` for deterministic account, task, bid, order and wallet data. Give each suite a generated database and Redis prefix to support independent and parallel execution. Add `front-end/test/components/` once the DOM runner is selected. Keep fixtures synthetic and make times, amounts, order IDs and provider responses deterministic in assertions.

### Database isolation

| Dependency | Test configuration | Verification |
| --- | --- | --- |
| MongoDB | Compose-only host `mongo-test:27017`, replica set `nexaro-test`, generated `nexaro_test_<id>` database per database smoke run, and temporary storage | Readiness requires a writable primary. The smoke test verifies the set and database, commits a two-document write, and checks that a second two-document write rolled back. |
| Redis | Compose-only host `redis-test:6379`, persistence disabled, temporary storage and generated test key namespace | The smoke test checks that the TTL is measured in seconds and that only one of two concurrent reads can consume the key via `GETDEL`. This tests Redis behavior. Application OTP behavior is Stage 2. |

The test code uses dedicated Compose endpoints instead of accepting `MONGO_URI` or `REDIS_URL` from the caller. The Compose services have no published ports or developer data mounts. The runtime test network is internal. The Docker build installs dependencies before the test container starts, using its separate build-time network. A killed Docker daemon can interrupt cleanup. Any leftover test containers are scoped to the uniquely named Compose project shown in the output.

### Provider fixtures

Use [the provider mock helper](../back-end/test/support/provider-mocks.js) before invoking application code that contacts a provider. HTTP fixtures match an exact method and URL and reject unmatched requests. An individual test supplies only the responses it expects and can inspect the request body, operation ID, and call count.

| Provider | Fixture boundary | Future regression cases |
| --- | --- | --- |
| PayPal | Stub fetch for OAuth token, checkout, capture and payout operations using the synthetic test endpoint | Completed, pending and failed responses, malformed payload, duplicate operation, abort or timeout, and reconciliation after an uncertain response |
| Brevo | Stub fetch for the current fixed mail URL | Successful delivery, rejection, transient error and controlled retry. Assert the intended recipient and capture test OTPs without recording them in logs. |
| Google | Stub fetch for UserInfo using the synthetic test endpoint | Verified identity, missing claims, denied access and upstream failure |
| AWS S3 | Stub `S3Client.send` on the application client. Test signing with synthetic static credentials where signature creation is the behavior under test. | Expected bucket/key and metadata, denied or failed storage writes, and rejection before storage on invalid input |
| Cloudinary | Stub the application's uploader `upload` and `destroy` calls | Successful upload, provider rejection, failed cleanup and no unexpected writes |

The unit suite verifies strict HTTP request matching and storage SDK interception with synthetic doubles. Provider-specific application regressions are still pending. When adding UI provider tests, stub PayPal and Google React SDK boundaries and app HTTP. Intercept map, geocoding and media requests in browser suites.

### Safeguards

- The test launcher constructs the child environment explicitly and runs from a fresh temporary directory. Existing dotenv files, Node preload arguments passed via `NODE_OPTIONS`, provider secrets, database URLs and cloud settings are excluded from the child. Integration workers receive only synthetic provider values from the launcher.
- The Docker build context allowlist excludes local environment and credential files. AWS metadata lookup is disabled in the test environment. It is safe to install dependencies without copying application environment files into the image.
- The default preload rejects fetch calls unless a test registers a fixture. The unit runner is not an OS-level network sandbox. Keep native HTTP and SDK application tests in the isolated container and stub the calling boundary before invoking provider paths.
- The current application can connect to Redis at import time, its config modules load dotenv, and its logger creates file transports. Current smoke tests use the drivers directly. Before route tests import `app.js`, establish controlled dependency setup and teardown, place logs and uploads in temporary storage, configure synthetic test-only JWT values, and keep `src/server.js` out of the test entry point. Review any bootstrap refactor as a focused change.
- Keep payment fixtures synthetic. Avoid real PayPal, Brevo, Google, AWS and Cloudinary calls in both CI and local suites. Treat concurrent financial and authorization tests as independent API or service verification against fixture data.

## Implementation and approval plan

| Order | Scope | Status |
| --- | --- | --- |
| 1 | Inspect manifests, lockfiles and startup side effects. Establish the runtime baseline and test entry points. | Completed |
| 2 | Configure Compose isolation and synthetic provider mocks. Add baseline unit tests and database smoke cases. | Completed. Compose configuration and unit tests verified. |
| 3 | Run the database smoke cases on a Docker-enabled host. Verify clean image build, readiness, real commit/rollback, Redis behavior and teardown after both success and failure. | Completed on GitHub Actions. Both database assertions and both teardown checks passed. |
| 4 | After Stage 1 review, extend the harness with controlled app bootstrap, synthetic account/role fixtures and HTTP tests. Cover A1, A2, A7 and A9 incrementally. | Pending approval |
| 5 | Document financial lifecycle, money representation and reconciliation rules for review before A3–A5 implementation. Then add failure, concurrency and idempotency regressions. | Pending approval |
| 6 | Cover A6, A8, A10 and suspension-aware Socket.IO behavior with cross-account, upload and read-safety tests. | Pending approval |

## Verification record

| Check | Result |
| --- | --- |
| Backend unit and fixture tests | **5 passed.** Ran with synthetic values set in the parent shell and confirmed the worker discarded them. |
| Frontend unit tests | **2 passed.** Exercises the existing file selection helper. |
| Compose configuration and script syntax | **Passed.** The rendered config uses an internal network with no published ports or bind mounts. Shell and JavaScript syntax checks passed. The integration runner rejected a direct launch outside the test stack. |
| Lint baseline | **Backend passed.** Frontend lint reported the same eight pre-existing errors recorded in Phase 1. |
| Integration command | **Local attempt blocked before startup** because the Docker Engine socket was unavailable. Both database smoke tests subsequently passed on GitHub Actions. |
| Coverage and security regressions | **Unmeasured.** No finding-specific regressions ran during Stage 1. |

## References

- [Node.js release status](https://nodejs.org/en/about/previous-releases)
- [MongoDB replica-set setup for testing](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set-for-testing/)
- [Vite environment loading rules](https://vite.dev/guide/env-and-mode)
- [GitHub Actions manual run requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
- [Checkout v4.2.2 release](https://github.com/actions/checkout/releases/tag/v4.2.2)
- [Setup Node v4.4.0 release](https://github.com/actions/setup-node/releases/tag/v4.4.0)
