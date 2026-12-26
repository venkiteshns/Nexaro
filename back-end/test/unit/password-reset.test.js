import assert from "node:assert/strict";
import { test } from "node:test";
import { createPasswordResetService } from "../../src/services/passwordResetService.js";
import { compareHash } from "../../src/utils/hasing.js";

const email = "poster@example.invalid";
const password = "NewPassword1!";

function fixture() {
    const account = {
        _id: "fixture-id", email, activeRole: "poster", password: "old-hash", refreshToken: "old-session",
    };
    const entries = new Map();
    let now = 0;
    const messages = [];
    let writes = 0;
    function read(key) {
        const entry = entries.get(key);
        return entry && now < entry.expires ? entry.value : null;
    }
    const redis = {
        get: async (key) => read(key),
        async set(key, value, { EX, NX }) {
            if (NX && read(key)) return null;
            entries.set(key, { value, expires: now + EX });
            return "OK";
        },
        async getDel(key) {
            const value = read(key);
            entries.delete(key);
            return value;
        },
        async eval(_script, { keys: [key], arguments: [hash, result] }) {
            const stored = read(key);
            if (!stored) return 0;
            const challenge = JSON.parse(stored);
            if (hash !== challenge.otpHash) return 0;
            if (result === "valid") {
                entries.delete(key);
                return 1;
            }
            if (--challenge.attempts === 0) entries.delete(key);
            else entries.get(key).value = JSON.stringify(challenge);
            return 0;
        },
    };
    function matches(query) {
        return Object.entries(query).every(([key, value]) => {
            if (value?.$ne !== undefined) return account[key] !== value.$ne;
            if (value?.$in) return value.$in.includes(account[key]);
            return account[key] === value;
        });
    }
    const users = {
        async findOne(query) {
            return matches(query) ? { ...account } : null;
        },
        async updateOne(query, update) {
            if (!matches(query)) return { modifiedCount: 0 };
            Object.assign(account, update.$set);
            writes++;
            return { modifiedCount: 1 };
        },
    };
    const service = createPasswordResetService({
        users, redis,
        sendEmail: async (recipient, otp) => { messages.push({ recipient, otp }); },
    });
    async function issueGrant() {
        assert.equal((await service.requestCode(email, "user")).success, true);
        const result = await service.verifyCode(email, messages.at(-1).otp);
        assert.equal(result.success, true);
        return result.resetToken;
    }
    return {
        service, account, issueGrant, messages,
        advance(seconds) { now += seconds; },
        get writes() { return writes; },
    };
}

test("reset requires a valid grant and leaves the password and refresh token unchanged without one", async () => {
    const f = fixture();
    for (const token of [undefined, "x".repeat(43), { token: "invalid" }]) {
        assert.equal((await f.service.resetPassword(email, password, token)).success, false);
    }
    assert.equal(f.writes, 0);
    assert.equal(f.account.refreshToken, "old-session");
});

test("mismatched grants cannot update another account or consume the original grant", async () => {
    const f = fixture();
    const token = await f.issueGrant();
    assert.equal((await f.service.resetPassword("other@example.invalid", password, token)).success, false);
    assert.equal(f.writes, 0);
    assert.equal((await f.service.resetPassword(email, password, token)).success, true);
});

test("a valid grant is consumed once, changes the password and clears the refresh token", async () => {
    const f = fixture();
    const token = await f.issueGrant();
    const outcomes = await Promise.all([
        f.service.resetPassword(email, password, token),
        f.service.resetPassword(email, password, token),
    ]);
    assert.equal(outcomes.filter(({ success }) => success).length, 1);
    assert.equal((await f.service.resetPassword(email, password, token)).success, false);
    assert.equal(await compareHash(password, f.account.password), true);
    assert.equal(f.account.refreshToken, "");
    assert.equal(f.writes, 1);
});

test("an expired grant cannot reset a password", async () => {
    const f = fixture();
    const token = await f.issueGrant();
    f.advance(300);
    assert.equal((await f.service.resetPassword(email, password, token)).success, false);
    assert.equal(f.writes, 0);
});

test("OTP verification rejects unrelated codes, caps attempts, and expires the challenge", async () => {
    const f = fixture();
    const { service, messages } = f;
    assert.equal((await service.verifyCode(email, "123456")).success, false);
    await service.requestCode(email, "user");
    const { otp } = messages[0];
    const wrong = otp === "123456" ? "654321" : "123456";
    await service.requestCode(email, "user");
    assert.equal(messages.length, 1);
    for (const result of await Promise.all(Array.from({ length: 5 }, () => service.verifyCode(email, wrong)))) {
        assert.equal(result.success, false);
    }
    assert.equal((await service.verifyCode(email, otp)).success, false);
    f.advance(60);
    await service.requestCode(email, "user");
    f.advance(600);
    assert.equal((await service.verifyCode(email, messages[1].otp)).success, false);
});

test("a reset grant cannot change a suspended account or overwrite a changed password", async () => {
    const f = fixture();
    const first = await f.issueGrant();
    f.account.isSuspended = true;
    assert.equal((await f.service.resetPassword(email, password, first)).success, false);
    f.account.isSuspended = false;
    f.advance(60);
    const second = await f.issueGrant();
    f.account.password = "changed-by-another-flow";
    assert.equal((await f.service.resetPassword(email, password, second)).success, false);
    assert.equal(f.writes, 0);
});

test("admin accounts use their own request path and can use the same reset flow", async () => {
    const f = fixture();
    f.account.activeRole = "admin";
    const unmatched = await f.service.requestCode(email, "user");
    assert.equal(f.messages.length, 0);
    assert.deepEqual(await f.service.requestCode(email, "admin"), unmatched);
    const result = await f.service.verifyCode(email, f.messages[0].otp);
    assert.equal((await f.service.resetPassword(email, password, result.resetToken)).success, true);
});

test("invalid passwords are rejected before the grant is consumed", async () => {
    const f = fixture();
    const token = await f.issueGrant();
    assert.equal((await f.service.resetPassword(email, "short", token)).success, false);
    assert.equal((await f.service.resetPassword(email, "GoodPass1!" + "x".repeat(64), token)).success, false);
    assert.equal(f.writes, 0);
    assert.equal((await f.service.resetPassword(email, password, token)).success, true);
});
