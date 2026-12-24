import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mongoose from "mongoose";
import { createClient } from "redis";

if (process.env.NODE_ENV !== "test" || process.env.NEXARO_ISOLATED_TEST_STACK !== "1") {
  throw new Error("Start the dedicated Compose test stack before running integration tests.");
}

test("MongoDB test replica set commits and rolls back multi-document writes", async () => {
  const dbName = `nexaro_test_${randomUUID().replaceAll("-", "")}`;
  const uri = `mongodb://mongo-test:27017/${dbName}?replicaSet=nexaro-test`;
  const connection = mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await connection.asPromise();
    const hello = await connection.db.admin().command({ hello: 1 });
    assert.equal(hello.setName, "nexaro-test");
    assert.equal(hello.isWritablePrimary, true);
    assert.equal(connection.name, dbName);
    const fixtures = await connection.db.createCollection("transaction_fixtures");

    await connection.transaction(async (session) => {
      await fixtures.insertMany([{ item: "posted" }, { item: "credited" }], { session });
    });
    await assert.rejects(connection.transaction(async (session) => {
      await fixtures.insertMany([{ item: "reserved" }, { item: "debited" }], { session });
      throw new Error("Fixture rollback");
    }), /Fixture rollback/);

    const committed = await fixtures.find().sort({ item: 1 }).toArray();
    assert.deepEqual(committed.map(({ item }) => item), ["credited", "posted"]);
  } finally {
    await connection.close();
  }
});

test("Redis test instance applies second-based TTLs and consumes a key once", async () => {
  const redis = createClient({
    url: "redis://redis-test:6379",
    socket: { connectTimeout: 5000, reconnectStrategy: false },
  });
  redis.on("error", () => {});
  try {
    await redis.connect();
    const key = `nexaro:test:infrastructure:${randomUUID()}`;
    await redis.set(key, "fixture", { EX: 60 });
    const ttl = await redis.pTTL(key);
    assert.ok(ttl > 0 && ttl <= 60_000, `Unexpected TTL: ${ttl}ms`);
    const results = await Promise.all([redis.getDel(key), redis.getDel(key)]);
    assert.equal(results.filter((result) => result === "fixture").length, 1);
    assert.equal(results.filter((result) => result === null).length, 1);
  } finally {
    if (redis.isOpen) redis.destroy();
  }
});
