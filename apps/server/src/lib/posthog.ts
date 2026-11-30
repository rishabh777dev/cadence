import crypto from "node:crypto";
import type { PostHog } from "posthog-node";
import { getDb } from "./db.js";

let _client: PostHog | null = null;
let _clientPromise: Promise<PostHog> | null = null;

const POSTHOG_API_KEY =
  process.env.CADENCE_POSTHOG_KEY || process.env.POSTHOG_API_KEY || "";
const POSTHOG_HOST =
  process.env.CADENCE_POSTHOG_HOST ||
  process.env.POSTHOG_HOST ||
  "https://us.i.posthog.com";

function getEnvironment(): string {
  return process.env.NODE_ENV === "production" ? "production" : "development";
}

function isEnabled(): boolean {
  if (!POSTHOG_API_KEY) return false;
  if (process.env.DO_NOT_TRACK === "1") return false;
  const devOptIn = process.env.CADENCE_ANALYTICS_DEV === "1";
  if (getEnvironment() !== "production" && !devOptIn) return false;

  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM settings WHERE key = 'telemetry_enabled'")
      .get() as { value: string } | undefined;
    if (row?.value === "false") return false;
  } catch {
    return false;
  }

  return true;
}

function getClient(): Promise<PostHog> {
  if (_client) return Promise.resolve(_client);
  if (!_clientPromise) {
    _clientPromise = import("posthog-node")
      .then(({ PostHog }) => {
        const client = new PostHog(POSTHOG_API_KEY, {
          host: POSTHOG_HOST,
          enableExceptionAutocapture: true,
        });
        // Super properties: attached to every event for the client's lifetime
        // (manual capture, captureException, and autocaptured exceptions), so each
        // event records the release and environment it came from. Event-level
        // properties still override these.
        client.register({
          app_version: process.env.FREESTYLE_APP_VERSION ?? "unknown",
          environment: getEnvironment(),
        });
        _client = client;
        return client;
      })
      .catch((err) => {
        _clientPromise = null;
        throw err;
      });
  }
  return _clientPromise;
}

let _deviceId: string | null = null;

export function getDeviceId(): string {
  if (_deviceId) return _deviceId;

  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM settings WHERE key = 'posthog_device_id'")
      .get() as { value: string } | undefined;

    if (row?.value) {
      _deviceId = row.value;
      return _deviceId;
    }

    const newId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    ).run("posthog_device_id", newId);
    _deviceId = newId;
    return _deviceId;
  } catch {
    if (!_deviceId) _deviceId = crypto.randomUUID();
    return _deviceId;
  }
}

let _userDistinctId: string | null = null;

function activeDistinctId(): string {
  return _userDistinctId ?? getDeviceId();
}

export interface CloudIdentity {
  id: string;
  email: string;
  name?: string | null;
}

export function identifyCloudUser(user: CloudIdentity): void {
  _userDistinctId = user.id;
  try {
    if (!isEnabled()) return;
    void getClient()
      .then((client) => {
        // Merge the prior anonymous (device) person into the identified user.
        client.alias({ distinctId: user.id, alias: getDeviceId() });
        client.identify({
          distinctId: user.id,
          properties: { email: user.email, name: user.name ?? undefined },
        });
      })
      .catch(() => {});
  } catch {
    // Never let analytics errors affect the app
  }
}

export function resetCloudIdentity(): void {
  _userDistinctId = null;
}

export function capture(
  event: string,
  properties?: Record<string, unknown>,
): void {
  try {
    if (!isEnabled()) return;
    void getClient()
      .then((client) => {
        client.capture({
          distinctId: activeDistinctId(),
          event,
          properties,
        });
      })
      .catch(() => {});
  } catch {
    // Never let analytics errors affect the app
  }
}

export function captureException(
  error: unknown,
  additionalProperties?: Record<string, unknown>,
): void {
  try {
    if (!isEnabled()) return;
    void getClient()
      .then((client) => {
        client.captureException(
          error,
          activeDistinctId(),
          additionalProperties,
        );
      })
      .catch(() => {});
  } catch {
    // Never let analytics errors affect the app
  }
}

export async function shutdownPosthog(): Promise<void> {
  const client =
    _client ?? (_clientPromise ? await _clientPromise.catch(() => null) : null);
  _client = null;
  _clientPromise = null;
  if (client) {
    await client.shutdown();
  }
}
