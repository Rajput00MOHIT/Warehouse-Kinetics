import { createHash, createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import { AppError } from '../../utils/errors.js';

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  redirectUri?: string;
  jwksUri?: string;
}

export interface VerifiedOidcClaims {
  sub: string;
  email: string;
  email_verified?: boolean | string;
  nonce?: string;
  iss: string;
  aud: string | string[];
  exp: number;
  nbf?: number;
  iat?: number;
}

interface JwkWithKid extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

export function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  const digest = createHash('sha256').update(codeVerifier).digest('base64url');
  return digest === expectedChallenge;
}

export class OidcVerificationService {
  private jwksCache: { uri: string; keys: JwkWithKid[]; fetchedAt: number } | null = null;

  public async fetchJwks(config: OidcConfig, forceRefresh = false): Promise<JwkWithKid[]> {
    const now = Date.now();
    if (!forceRefresh && this.jwksCache && now - this.jwksCache.fetchedAt < 300_000) {
      return this.jwksCache.keys;
    }

    let jwksUri = config.jwksUri;
    if (!jwksUri) {
      const discoveryUrl = `${config.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
      const discRes = await fetch(discoveryUrl);
      if (!discRes.ok) {
        throw new AppError({
          statusCode: 502,
          code: 'SERVICE_UNAVAILABLE',
          message: `Failed to fetch OIDC discovery document (${discRes.status}).`,
        });
      }
      const disc = (await discRes.json()) as { jwks_uri?: string };
      if (!disc.jwks_uri) {
        throw new AppError({
          statusCode: 502,
          code: 'SERVICE_UNAVAILABLE',
          message: 'OIDC discovery document missing jwks_uri.',
        });
      }
      jwksUri = disc.jwks_uri;
    }

    const jwksRes = await fetch(jwksUri);
    if (!jwksRes.ok) {
      throw new AppError({
        statusCode: 502,
        code: 'SERVICE_UNAVAILABLE',
        message: `Failed to fetch OIDC JWKS (${jwksRes.status}).`,
      });
    }
    const body = (await jwksRes.json()) as { keys?: JwkWithKid[] };
    const keys = body.keys ?? [];
    this.jwksCache = { uri: jwksUri, keys, fetchedAt: now };
    return keys;
  }

  public async verifyIdToken(
    idToken: string,
    config: OidcConfig,
    options?: { expectedNonce?: string; staticJwks?: JwkWithKid[] },
  ): Promise<VerifiedOidcClaims> {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Malformed OIDC ID token.' });
    }
    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
    let header: { alg?: string; kid?: string };
    let claims: VerifiedOidcClaims;
    try {
      header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
        alg?: string;
        kid?: string;
      };
      claims = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as VerifiedOidcClaims;
    } catch {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Malformed OIDC ID token.',
      });
    }

    if (header.alg !== 'RS256') {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: `Unsupported OIDC token algorithm '${header.alg ?? 'none'}'.`,
      });
    }

    let keys = options?.staticJwks ?? (await this.fetchJwks(config));
    let jwk = keys.find((k) => !header.kid || k.kid === header.kid);
    if (!jwk && !options?.staticJwks) {
      // Handle key rotation by refreshing JWKS once
      keys = await this.fetchJwks(config, true);
      jwk = keys.find((k) => !header.kid || k.kid === header.kid);
    }

    if (!jwk) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'No matching signing key found in OIDC JWKS.',
      });
    }

    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    const signature = base64UrlDecode(sigB64);
    const sigValid = verify('RSA-SHA256', signingInput, publicKey, signature);
    if (!sigValid) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Invalid OIDC token signature.',
      });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const CLOCK_SKEW_SEC = 300;
    if (!claims.exp || claims.exp <= nowSec) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC ID token has expired.',
      });
    }
    if (typeof claims.nbf === 'number' && claims.nbf > nowSec + CLOCK_SKEW_SEC) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC ID token is not yet valid.',
      });
    }
    if (typeof claims.iat === 'number' && claims.iat > nowSec + CLOCK_SKEW_SEC) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC ID token issued-at is in the future.',
      });
    }
    if (claims.email_verified === false || (claims.email_verified as unknown) === 'false') {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC token email is not verified.',
      });
    }
    if (claims.iss !== config.issuer) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC token issuer mismatch.',
      });
    }
    const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audList.includes(config.clientId)) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC token audience mismatch.',
      });
    }
    if (options?.expectedNonce && claims.nonce !== options.expectedNonce) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC token nonce mismatch.',
      });
    }
    if (!claims.email) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OIDC token missing email claim.',
      });
    }

    return claims;
  }
}
