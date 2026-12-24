import assert from "node:assert/strict";
import { test } from "node:test";
import { installProviderMocks } from "../support/provider-mocks.js";

test("test workers receive no application credentials and reject unmocked fetch", async () => {
  assert.equal(process.env.NODE_ENV, "test");
  for (const name of [
    "MONGO_URI", "REDIS_URL", "ACCESS_TOKEN_SECRET", "PAYPAL_CLIENT_SECRET",
    "AWS_SECRET_ACCESS_KEY", "BREVO_API_KEY", "DOTENV_CONFIG_PATH", "NODE_OPTIONS",
  ]) {
    assert.equal(process.env[name], undefined, name);
  }
  await assert.rejects(fetch("https://unconfigured.test.invalid/"), /Unmocked fetch is disabled/);
});

test("provider fixture responds only to registered HTTP operations", async (t) => {
  const url = "https://provider.test.invalid/checkout";
  installProviderMocks(t, {
    http: new Map([[`POST ${url}`, () => Response.json({ id: "fixture-order" }, { status: 201 })]]),
  });
  const response = await fetch(url, { method: "POST" });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: "fixture-order" });
  await assert.rejects(fetch(url), /Unexpected provider HTTP request/);
});

test("storage fixtures intercept S3 and Cloudinary operations", async (t) => {
  const client = { send() { assert.fail("The real S3 method must never run."); } };
  const uploader = {
    upload() { assert.fail("The real Cloudinary upload must never run."); },
    destroy() { assert.fail("The real Cloudinary destroy must never run."); },
  };
  installProviderMocks(t, {
    aws: { client, respond: (command) => ({ key: command.input.Key }) },
    cloudinary: { uploader, upload: () => ({ public_id: "fixture-photo" }) },
  });

  assert.deepEqual(await client.send({ input: { Key: "test/photo" } }), { key: "test/photo" });
  assert.deepEqual(await uploader.upload("fixture.png"), { public_id: "fixture-photo" });
  await assert.rejects(uploader.destroy("fixture-photo"), /Unexpected Cloudinary destroy/);
});
