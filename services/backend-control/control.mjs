import { createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";

export function verifyAdminToken(token, { secret, jwks, issuer, audience = "authenticated", admins, now = Date.now() / 1000 }) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !issuer || !admins?.length) return null;
    const header = JSON.parse(Buffer.from(parts[0], "base64url"));
    const claims = JSON.parse(Buffer.from(parts[1], "base64url"));
    const message = Buffer.from(parts[0] + "." + parts[1]);
    const signature = Buffer.from(parts[2], "base64url");
    let valid = false;
    if (header.alg === "HS256" && secret) {
      const expected = createHmac("sha256", secret).update(message).digest();
      valid = expected.length === signature.length && timingSafeEqual(expected, signature);
    } else if (["RS256", "ES256"].includes(header.alg) && jwks?.keys) {
      const key = jwks.keys.find(k => k.kid === header.kid && (!k.alg || k.alg === header.alg) && k.use !== "enc");
      if (key) valid = verify("sha256", message, {key:createPublicKey({key, format:"jwk"}),
        ...(header.alg === "ES256" ? {dsaEncoding:"ieee-p1363"} : {})}, signature);
    }
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!valid || claims.iss !== issuer || !aud.includes(audience) || claims.role !== "authenticated" ||
      !Number.isFinite(claims.exp) || claims.exp <= now || (claims.nbf && claims.nbf > now) ||
      !admins.includes(claims.sub)) return null;
    return claims.sub;
  } catch { return null; }
}

// Only an independently trusted coordinator may attest that the old writer is fenced.
export function canPromote(status, from, to) {
  return !!status && status.from === from && status.to === to &&
    status.oldWriterFenced === true && status.targetWritable === true &&
    status.replicationCaughtUp === true && status.inFlightDrained === true &&
    status.authAndStorageReady === true && typeof status.operationId === "string" && !!status.operationId;
}

export function validTarget(value) { return value === "primary" || value === "standby"; }
