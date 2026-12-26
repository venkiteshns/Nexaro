import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mongoose from "mongoose";
import { createClient } from "redis";
import User from "../../src/models/userSchema.js";
import { createPasswordResetService } from "../../src/services/passwordResetService.js";
import { compareHash } from "../../src/utils/hasing.js";

if (process.env.NODE_ENV !== "test" || process.env.NEXARO_ISOLATED_TEST_STACK !== "1") {
    throw new Error("Start the dedicated Compose test stack before running integration tests.");
}

test("real Redis and MongoDB allow one OTP verification and one password reset", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const mongooseConnection = mongoose.createConnection(
        `mongodb://mongo-test:27017/nexaro_test_${suffix}?replicaSet=nexaro-test`,
        { serverSelectionTimeoutMS: 5000 },
    );
    const redis = createClient({
        url: "redis://redis-test:6379",
        socket: { connectTimeout: 5000, reconnectStrategy: false },
    });
    redis.on("error", () => {});
    try {
        await mongooseConnection.asPromise();
        await redis.connect();
        const users = mongooseConnection.model("User", User.schema);
        const email = `${suffix}@example.invalid`;
        const account = await users.create({
            name: "Reset Fixture", email, phone: 1000000000, password: "old-hash",
            country: "India", state: "Kerala", district: "Ernakulam", city: "Kochi",
            refreshToken: "fixture-session",
        });
        let otp;
        const service = createPasswordResetService({
            users, redis, sendEmail: async (_email, code) => { otp = code; },
        });

        assert.equal((await service.requestCode(email, "user")).success, true);
        const verified = (await Promise.all([
            service.verifyCode(email, otp), service.verifyCode(email, otp),
        ])).filter(({ success }) => success);
        assert.equal(verified.length, 1);

        const password = "NewPassword1!";
        const results = await Promise.all([
            service.resetPassword(email, password, verified[0].resetToken),
            service.resetPassword(email, password, verified[0].resetToken),
        ]);
        assert.equal(results.filter(({ success }) => success).length, 1);
        const saved = await users.findById(account._id);
        assert.equal(await compareHash(password, saved.password), true);
        assert.equal(saved.refreshToken, "");
    } finally {
        if (redis.isOpen) redis.destroy();
        await mongooseConnection.close();
    }
});
