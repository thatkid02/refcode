import * as crypto from 'crypto';

const MAX_REFERRAL_CODE_LENGTH = 2048;

function getSigningKey(secretKey: string = process.env.JWT_SECRET): Buffer {
    if (!secretKey) {
        throw new Error('JWT_SECRET is not configured');
    }
    // Derive a fixed-size HMAC key without silently truncating or padding the secret.
    return crypto.createHash('sha256').update(secretKey, 'utf8').digest();
}

function signPayload(payload: string, secretKey?: string): string {
    return crypto
        .createHmac('sha256', getSigningKey(secretKey))
        .update(payload)
        .digest('base64url');
}

function decodeReferralCode(referralCode: string, secretKey?: string): { userId: string; expiration: number } | null {
    if (typeof referralCode !== 'string' || referralCode.length === 0 || referralCode.length > MAX_REFERRAL_CODE_LENGTH) {
        return null;
    }

    const parts = referralCode.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
        return null;
    }

    const expectedSignature = Buffer.from(signPayload(parts[0], secretKey), 'utf8');
    const suppliedSignature = Buffer.from(parts[1], 'utf8');
    if (
        expectedSignature.length !== suppliedSignature.length ||
        !crypto.timingSafeEqual(expectedSignature, suppliedSignature)
    ) {
        return null;
    }

    const payload = Buffer.from(parts[0], 'base64url').toString('utf8');
    const match = /^(\d+):(\d+)$/.exec(payload);
    if (!match) {
        return null;
    }

    return { userId: match[1], expiration: Number(match[2]) };
}

export function generateReferralCode(userId: string, expirationSeconds: number = 180, secretKey: string = process.env.JWT_SECRET) {
    if (!/^\d+$/.test(userId)) {
        throw new Error('Invalid user id');
    }
    const expiration = Date.now() + (expirationSeconds * 1000);
    const payload = Buffer.from(`${userId}:${expiration}`, 'utf8').toString('base64url');
    return { refcode: `${payload}.${signPayload(payload, secretKey)}` };
}

export function verifyExpiration(referralCode: string, secretKey: string = process.env.JWT_SECRET): boolean {
    const decoded = decodeReferralCode(referralCode, secretKey);
    return decoded !== null && decoded.expiration > Date.now();
}

export function getUserIdFromReferralCode(referralCode: string, secretKey: string = process.env.JWT_SECRET): string | null {
    return decodeReferralCode(referralCode, secretKey)?.userId ?? null;
}
