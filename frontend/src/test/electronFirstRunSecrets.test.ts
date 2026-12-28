import { mkdtempSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The packaged app boots the backend without a .env -- electron-builder
 * excludes every .env file and the portable build deletes them -- while the backend
 * requires SECRET_KEY and FIRST_SUPERUSER_PASSWORD at import time. So the
 * shell provisions them itself, and these tests pin the decisions that
 * decide whether a shipped installation works at all:
 *
 * - the generated secret is strong and never repeats;
 * - the SAME installation reuses its stored secret instead of generating a
 *   new one, because a rotated SECRET_KEY invalidates every issued token
 *   and session;
 * - the spawn environment carries both settings the backend needs;
 * - the update version comparison is numeric, so 1.10.0 is newer than
 *   1.9.0 instead of "older" the way a string comparison says.
 *
 * The module lives outside `src` (electron-main.cjs requires it by path), so
 * it is loaded through createRequire: the eslint config bans relative parent
 * imports, and the module is CommonJS by design.
 */

const requireCjs = createRequire(import.meta.url);

interface StoredSecret {
  secretKey: string;
  firstSuperuserPassword: string;
}

/**
 * What the module returns at runtime. The store file calls the password
 * `firstSuperuserPassword`; the runtime API calls it `superuserPassword`.
 * buildBackendEnv accepts either spelling, so its input is the loose shape.
 */
interface ProvisionedSecrets {
  secretKey: string;
  superuserPassword: string;
  created: boolean;
  storePath: string;
}

type SecretInput = {
  secretKey: string;
  superuserPassword?: string;
  firstSuperuserPassword?: string;
};

interface FirstRunSecrets {
  SECRET_STORE_FILENAME: string;
  SECRET_KEY_HEX_LENGTH: number;
  generateSecretKey(): string;
  generateSuperuserPassword(): string;
  isValidSecretKey(value: unknown): boolean;
  isValidSuperuserPassword(value: unknown): boolean;
  secretStorePath(dataDir: string): string;
  readSecretStore(filePath: string): Record<string, unknown> | null;
  writeSecretStore(filePath: string, store: StoredSecret): void;
  isUsableSecretStore(store: unknown): boolean;
  needsProvisioning(store: unknown): boolean;
  provisionSecrets(options: { dataDir: string }): ProvisionedSecrets;
  buildBackendEnv(
    baseEnv: Record<string, string>,
    secrets: SecretInput,
  ): Record<string, string>;
  parseVersion(raw: unknown): {
    major: number;
    minor: number;
    patch: number;
    prerelease: string | null;
  } | null;
  compareVersions(left: unknown, right: unknown): number | null;
  isNewerVersion(latest: unknown, current: unknown): boolean;
}

const secrets = requireCjs("../../electron-first-run-secrets.cjs") as FirstRunSecrets;

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "salonpro-secrets-"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("generateSecretKey", () => {
  it("produces a 64-character hex secret", () => {
    const secret = secrets.generateSecretKey();

    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(secret).toHaveLength(secrets.SECRET_KEY_HEX_LENGTH);
    expect(secrets.isValidSecretKey(secret)).toBe(true);
  });

  it("never repeats itself", () => {
    const generated = new Set(
      Array.from({ length: 32 }, () => secrets.generateSecretKey()),
    );

    expect(generated.size).toBe(32);
  });
});

describe("generateSuperuserPassword", () => {
  it("is long enough for the backend and not one of the refused weak values", () => {
    const password = secrets.generateSuperuserPassword();

    expect(password.length).toBeGreaterThanOrEqual(8);
    expect(["admin123", "Admin@123", "252525", "password"]).not.toContain(password);
    expect(secrets.isValidSuperuserPassword(password)).toBe(true);
  });

  it("never repeats itself", () => {
    const generated = new Set(
      Array.from({ length: 32 }, () => secrets.generateSuperuserPassword()),
    );

    expect(generated.size).toBe(32);
  });
});

describe("provisionSecrets", () => {
  it("stores the secret next to the database, inside the external data dir", () => {
    const provisioned = secrets.provisionSecrets({ dataDir });

    expect(provisioned.storePath).toBe(join(dataDir, "secrets.json"));
    expect(provisioned.created).toBe(true);
  });

  it("reuses the stored secret on the next launch instead of generating a new one", () => {
    const first = secrets.provisionSecrets({ dataDir });
    const second = secrets.provisionSecrets({ dataDir });

    expect(second.created).toBe(false);
    expect(second.secretKey).toBe(first.secretKey);
    expect(second.superuserPassword).toBe(first.superuserPassword);
  });

  it("gives a different installation a different secret", () => {
    const otherDir = mkdtempSync(join(tmpdir(), "salonpro-secrets-other-"));
    try {
      const first = secrets.provisionSecrets({ dataDir });
      const other = secrets.provisionSecrets({ dataDir: otherDir });

      expect(other.secretKey).not.toBe(first.secretKey);
    } finally {
      rmSync(otherDir, { recursive: true, force: true });
    }
  });

  it("persists the secret so a later launch can read it back", () => {
    const provisioned = secrets.provisionSecrets({ dataDir });
    const stored = secrets.readSecretStore(provisioned.storePath);

    expect(stored).not.toBeNull();
    expect(stored?.secretKey).toBe(provisioned.secretKey);
    expect(stored?.firstSuperuserPassword).toBe(
      provisioned.superuserPassword,
    );
  });

  it("keeps the secret in a file only the owner can read", () => {
    const provisioned = secrets.provisionSecrets({ dataDir });

    if (process.platform === "win32") return; // no POSIX mode bits on Windows
    expect(statSync(provisioned.storePath).mode & 0o777).toBe(0o600);
  });
});

describe("needsProvisioning", () => {
  it("is true until a usable secret is stored", () => {
    expect(secrets.needsProvisioning(null)).toBe(true);
    expect(
      secrets.needsProvisioning({ secretKey: "short", firstSuperuserPassword: "x" }),
    ).toBe(true);
    expect(
      secrets.needsProvisioning({
        secretKey: "k".repeat(64),
        firstSuperuserPassword: "long-enough-password",
      }),
    ).toBe(false);
  });
});

describe("buildBackendEnv", () => {
  it("carries SECRET_KEY and FIRST_SUPERUSER_PASSWORD", () => {
    const env = secrets.buildBackendEnv(
      { DATABASE_URL: "sqlite:///salon_pro.db" },
      { secretKey: "k".repeat(64), firstSuperuserPassword: "long-enough-password" },
    );

    expect(env.SECRET_KEY).toBe("k".repeat(64));
    expect(env.FIRST_SUPERUSER_PASSWORD).toBe("long-enough-password");
    expect(env.DATABASE_URL).toBe("sqlite:///salon_pro.db");
  });

  it("does not mutate the environment it was given", () => {
    const base = { DATABASE_URL: "sqlite:///salon_pro.db" };

    secrets.buildBackendEnv(base, {
      secretKey: "k".repeat(64),
      firstSuperuserPassword: "long-enough-password",
    });

    expect(base).toEqual({ DATABASE_URL: "sqlite:///salon_pro.db" });
  });
});

describe("version comparison", () => {
  it("treats 1.10.0 as newer than 1.9.0", () => {
    expect(secrets.compareVersions("1.10.0", "1.9.0")).toBe(1);
    expect(secrets.isNewerVersion("1.10.0", "1.9.0")).toBe(true);
  });

  it("offers no update for an equal or an older version", () => {
    expect(secrets.compareVersions("1.9.0", "1.9.0")).toBe(0);
    expect(secrets.isNewerVersion("1.9.0", "1.9.0")).toBe(false);
    expect(secrets.compareVersions("1.8.9", "1.9.0")).toBe(-1);
    expect(secrets.isNewerVersion("1.8.9", "1.9.0")).toBe(false);
  });

  it("rejects a malformed version without throwing", () => {
    expect(() => secrets.compareVersions("not-a-version", "1.9.0")).not.toThrow();
    expect(secrets.compareVersions("not-a-version", "1.9.0")).toBeNull();
    expect(secrets.compareVersions("1.9.0", "")).toBeNull();
    expect(secrets.parseVersion("")).toBeNull();
    expect(secrets.parseVersion("1.2.3.4")).toBeNull();
    expect(secrets.parseVersion("1.x.3")).toBeNull();
    expect(secrets.isNewerVersion("1.10.0", "not-a-version")).toBe(false);
  });

  it("ranks a prerelease below its release", () => {
    expect(secrets.isNewerVersion("1.9.0", "1.9.0-beta")).toBe(true);
    expect(secrets.isNewerVersion("1.9.0-beta", "1.9.0")).toBe(false);
  });
});
