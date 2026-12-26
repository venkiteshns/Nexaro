import { createHash, randomBytes, randomInt } from "node:crypto";
import messages from "../constants/messages.js";
import { compareHash, hashData } from "../utils/hasing.js";

const OTP_TTL_SECONDS = 600;
const GRANT_TTL_SECONDS = 300;
const MAX_OTP_ATTEMPTS = 5;
const CHECK_OTP = `
    local current = redis.call('GET', KEYS[1])
    if not current then return 0 end
    local challenge = cjson.decode(current)
    if challenge.otpHash ~= ARGV[1] then return 0 end
    if ARGV[2] == 'valid' then
        redis.call('DEL', KEYS[1])
        return 1
    end
    challenge.attempts = challenge.attempts - 1
    if challenge.attempts <= 0 then
        redis.call('DEL', KEYS[1])
    else
        redis.call('SET', KEYS[1], cjson.encode(challenge), 'KEEPTTL')
    end
    return 0
`;

const digest = (value) => createHash("sha256").update(value).digest("hex");
const normalizeEmail = (value) => typeof value === "string" ? value.trim() : "";
const validEmail = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const challengeKey = (email) => `password-reset:otp:${digest(email)}`;
const grantKey = (email, token) => `password-reset:grant:${digest(email)}:${digest(token)}`;
const activeAccount = { isSuspended: { $ne: true }, isDeleted: { $ne: true } };
const requestAccepted = {
    success: true,
    message: "If the account is eligible, a password reset code will be sent.",
};
const invalidGrant = {
    success: false,
    message: "The password reset has expired or is invalid. Request a new code.",
};

export const createPasswordResetService = ({ users, redis, sendEmail }) => ({
    async requestCode(emailInput, role) {
        const email = normalizeEmail(emailInput);
        if (!validEmail(email) || !["admin", "user", "poster", "worker"].includes(role)) {
            return { success: false, message: "A valid email and account type are required." };
        }

        const user = await users.findOne({
            email,
            activeRole: role === "admin" ? "admin" : { $in: ["worker", "poster"] },
            ...activeAccount,
        });
        if (!user) return requestAccepted;

        const key = challengeKey(email);
        const allowed = await redis.set(`${key}:cooldown`, "1", { EX: 60, NX: true });
        if (!allowed) return requestAccepted;

        const otp = String(randomInt(100000, 1000000));
        const otpHash = await hashData(otp);
        const challenge = {
            userId: String(user._id),
            role: user.activeRole,
            passwordVersion: digest(user.password),
            otpHash,
            attempts: MAX_OTP_ATTEMPTS,
        };
        await redis.set(key, JSON.stringify(challenge), { EX: OTP_TTL_SECONDS });
        try {
            await sendEmail(email, otp);
        } catch {
            await redis.eval(CHECK_OTP, { keys: [key], arguments: [otpHash, "valid"] });
        }
        return requestAccepted;
    },

    async verifyCode(emailInput, otp) {
        const email = normalizeEmail(emailInput);
        const invalidOtp = { success: false, message: messages.INVALID_OTP };
        if (!validEmail(email) || typeof otp !== "string" || !/^\d{6}$/.test(otp)) return invalidOtp;

        const key = challengeKey(email);
        const stored = await redis.get(key);
        if (!stored) return invalidOtp;

        const { otpHash, userId, role, passwordVersion } = JSON.parse(stored);
        const matches = await compareHash(otp, otpHash);
        const consumed = await redis.eval(CHECK_OTP, {
            keys: [key],
            arguments: [otpHash, matches ? "valid" : "invalid"],
        });
        if (consumed !== 1) return invalidOtp;

        const resetToken = randomBytes(32).toString("base64url");
        await redis.set(grantKey(email, resetToken), JSON.stringify({ userId, role, passwordVersion }), {
            EX: GRANT_TTL_SECONDS,
        });
        return { success: true, message: messages.OTP_VERIFIED, resetToken };
    },

    async resetPassword(emailInput, password, resetToken) {
        const email = normalizeEmail(emailInput);
        if (!validEmail(email) || typeof resetToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(resetToken)) {
            return invalidGrant;
        }
        if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password) > 72 ||
            !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])/.test(password)) {
            return {
                success: false,
                message: "Use 8 or more characters, up to 72 bytes, with an uppercase letter, lowercase letter, number and supported special character.",
            };
        }

        const stored = await redis.getDel(grantKey(email, resetToken));
        if (!stored) return invalidGrant;

        const { userId, role, passwordVersion } = JSON.parse(stored);
        const account = { _id: userId, email, activeRole: role, ...activeAccount };
        const user = await users.findOne(account);
        if (!user || digest(user.password) !== passwordVersion) return invalidGrant;

        const passwordHash = await hashData(password);
        const result = await users.updateOne(
            { ...account, password: user.password },
            { $set: { password: passwordHash, refreshToken: "" } },
        );
        if (result.modifiedCount !== 1) return invalidGrant;
        return { success: true, message: messages.PASSWORD_UPDATED };
    },
});
