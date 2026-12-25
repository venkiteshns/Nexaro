import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const [app, suite] = process.argv.slice(2);
const isUnit = ["back-end", "front-end"].includes(app) && suite === "unit";
const isIntegration = app === "back-end" && suite === "integration";

if (!isUnit && !isIntegration) {
  throw new Error("Expected an application name and a supported test suite.");
}
if (Number(process.versions.node.split(".")[0]) < 24) {
  throw new Error("The Nexaro test runner requires Node.js 24 or later.");
}
if (isIntegration && process.env.NEXARO_ISOLATED_TEST_STACK !== "1") {
  throw new Error("Run backend integration tests through scripts/test-integration.sh.");
}
if (isIntegration) {
  if (process.versions.node.split(".")[0] !== "24") {
    throw new Error("The integration container requires Node.js 24.");
  }
  console.log(`Integration runtime ${process.version}`);
}

const scratch = mkdtempSync(join(tmpdir(), "nexaro-test-"));
const files = fileURLToPath(new URL(`../${app}/test/${suite}/*.test.js`, import.meta.url));
const preload = fileURLToPath(new URL("./test-no-fetch.mjs", import.meta.url));
const env = { NODE_ENV: "test" };

if (isIntegration) {
  Object.assign(env, {
    NEXARO_ISOLATED_TEST_STACK: "1",
    PAYPAL_API_URL: "https://paypal.test.invalid",
    PAYPAL_CLIENT_ID: "test-paypal-client",
    PAYPAL_CLIENT_SECRET: "test-paypal-secret",
    BREVO_API_KEY: "test-brevo-key",
    BREVO_USER: "nexaro@example.invalid",
    GOOGLE_USERINFO_URL: "https://google.test.invalid/userinfo",
    AWS_ACCESS_KEY_ID: "test-aws-access-key",
    AWS_SECRET_ACCESS_KEY: "test-aws-secret-key",
    AWS_REGION: "us-east-1",
    AWS_S3_BUCKET_NAME: "nexaro-test",
    AWS_EC2_METADATA_DISABLED: "true",
    CLOUDINARY_CLOUD_NAME: "nexaro-test",
    CLOUDINARY_API_KEY: "test-cloudinary-key",
    CLOUDINARY_API_SECRET: "test-cloudinary-secret",
  });
}

try {
  const result = spawnSync(process.execPath, [
    "--import", preload, "--test", "--test-timeout=30000", files,
  ], { cwd: scratch, env, stdio: "inherit" });

  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
