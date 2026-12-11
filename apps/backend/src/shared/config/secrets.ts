/**
 * Central place for security-sensitive configuration.
 *
 * There are no built-in fallback values: if a required secret is missing,
 * too short, or still one of the old published defaults, the backend
 * refuses to start.
 */

export const REQUIRED_SECRETS = [
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'ENCRYPTION_MASTER_KEY',
  'GATEWAY_SIGNING_KEY',
] as const;

export type RequiredSecret = (typeof REQUIRED_SECRETS)[number];

const MIN_SECRET_LENGTH = 32;

/** Defaults that used to be hard-coded in the source; never accept them. */
const KNOWN_PUBLIC_DEFAULTS = new Set([
  'clm-super-secure-jwt-secret-key-change-in-production-32bytes!',
  'clm-refresh-jwt-secret-key-change-in-production-32bytes!',
  'clm-platform-default-master-encryption-key-32b',
  'clm-default-gateway-signing-key-32b',
  'clm-gateway-hmac',
  'clm-token-salt',
]);

export function secretProblem(name: string, value: string | undefined): string | null {
  if (!value || !value.trim()) return `${name} is not set`;
  if (value.length < MIN_SECRET_LENGTH) return `${name} must be at least ${MIN_SECRET_LENGTH} characters`;
  if (KNOWN_PUBLIC_DEFAULTS.has(value)) return `${name} uses a published default value; generate a new one`;
  return null;
}

/**
 * ConfigModule `validate` hook: runs once at startup.
 * Optional ENCRYPTION_MASTER_KEY_PREVIOUS (used only to decrypt data during key
 * rotation) is allowed to be an old default, since its purpose is migration.
 */
export function validateSecrets(config: Record<string, unknown>): Record<string, unknown> {
  const problems = REQUIRED_SECRETS
    .map(name => secretProblem(name, config[name] as string | undefined))
    .filter((p): p is string => p !== null);

  if (config.JWT_SECRET && config.JWT_SECRET === config.JWT_REFRESH_SECRET) {
    problems.push('JWT_REFRESH_SECRET must differ from JWT_SECRET');
  }
  const sso = config.GATEWAY_SSO_SECRET as string | undefined;
  if (sso !== undefined && sso !== '') {
    const p = secretProblem('GATEWAY_SSO_SECRET', sso);
    if (p) problems.push(p);
  }

  if (problems.length > 0) {
    throw new Error(
      `Refusing to start: insecure configuration.\n - ${problems.join('\n - ')}\n` +
      `Generate values with: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`,
    );
  }
  return config;
}

/** Reads a required secret. Validation at startup guarantees it is present. */
export function getSecret(name: RequiredSecret): string {
  const value = process.env[name];
  const problem = secretProblem(name, value);
  if (problem) throw new Error(problem);
  return value as string;
}
