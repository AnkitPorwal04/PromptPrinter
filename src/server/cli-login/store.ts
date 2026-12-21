import "server-only";

import type { Tables } from "@/shared/supabase/database.types";
import { createAdminClient } from "@/server/supabase/admin";
import {
  DEVICE_REQUEST_TTL_MS,
  hashDeviceCode,
  newDeviceCode,
  newUserCode,
} from "@/server/cli-login/codes";
import type { RequestContext } from "@/server/cli-login/request-context";

// The device-login requests in cli_device_requests (migration 0050). Only the server reads and writes, with the
// service-role client: anon and authenticated have no rights on the table. Every function throws on a database error (the
// routes then answer 503), except the cleanup.

const TABLE = "cli_device_requests";

/** Expired rows stay for a day (debugging), then creating a request clears them. */
const KEEP_EXPIRED_MS = 24 * 60 * 60 * 1000;

const UNIQUE_VIOLATION = "23505";
const MAX_CODE_ATTEMPTS = 3;

export type DeviceRequest = Pick<
  Tables<"cli_device_requests">,
  "id" | "status" | "user_id" | "expires_at" | "last_polled_at"
>;

/** Creates a request. Returns the two codes in clear text, this one time only. */
export async function createDeviceRequest(clientName: string, context: RequestContext): Promise<{
  deviceCode: string;
  userCode: string;
  expiresAt: string;
}> {
  const admin = createAdminClient();

  // Best effort: a cleanup error must not hold up signing in.
  await admin
    .from(TABLE)
    .delete()
    .lt("expires_at", new Date(Date.now() - KEEP_EXPIRED_MS).toISOString());

  // Two equal user codes are unlikely with 28^8 possibilities and a handful of open requests, but the column is unique, and a
  // collision would otherwise be a 500.
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const deviceCode = newDeviceCode();
    const userCode = newUserCode();
    const expiresAt = new Date(Date.now() + DEVICE_REQUEST_TTL_MS).toISOString();
    const { error } = await admin.from(TABLE).insert({
      device_code_hash: hashDeviceCode(deviceCode),
      user_code: userCode,
      client_name: clientName,
      expires_at: expiresAt,
      request_ip: context.ip,
      request_location: context.location,
      request_user_agent: context.userAgent,
    });
    if (!error) return { deviceCode, userCode, expiresAt };
    if (error.code !== UNIQUE_VIOLATION) throw new Error(`cli_device_requests insert: ${error.message}`);
  }
  throw new Error("cli_device_requests insert: Nutzer-Code mehrfach vergeben");
}

/** The open, still valid request for this user code, for the approval page. */
export async function findPendingRequest(
  userCode: string
): Promise<({ clientName: string; createdAt: string } & RequestContext) | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select("client_name, created_at, request_ip, request_location, request_user_agent")
    .eq("user_code", userCode)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error(`cli_device_requests select: ${error.message}`);
  return data
    ? {
        clientName: data.client_name,
        createdAt: data.created_at,
        ip: data.request_ip,
        location: data.request_location,
        userAgent: data.request_user_agent,
      }
    : null;
}

/**
 * Records what the user decided on the approval page. A single update that only hits an open, valid request: two decisions
 * on the same code, or one after expiry, change nothing. `false` if no row was hit.
 */
export async function decideRequest(
  userCode: string,
  userId: string,
  decision: "approved" | "denied"
): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .update({ status: decision, user_id: userId })
    .eq("user_code", userCode)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .select("id");
  if (error) throw new Error(`cli_device_requests update: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** The request for a device code (by hash), or null. */
export async function findRequestByDeviceCode(deviceCode: string): Promise<DeviceRequest | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select("id, status, user_id, expires_at, last_polled_at")
    .eq("device_code_hash", hashDeviceCode(deviceCode))
    .maybeSingle();
  if (error) throw new Error(`cli_device_requests select: ${error.message}`);
  return data;
}

/** Remembers when the terminal last polled (for slow_down). Best effort. */
export async function markPolled(id: string): Promise<void> {
  await createAdminClient()
    .from(TABLE)
    .update({ last_polled_at: new Date().toISOString() })
    .eq("id", id);
}

/**
 * Picks up an approved request: a single update from approved to consumed that only hits if the request is still approved
 * and valid. With two simultaneous polls exactly one gets account and device name back, the other null. After that the
 * device code is used up, even if issuing the session fails: better to sign in again than to deliver twice.
 */
export async function claimApprovedRequest(id: string): Promise<{ userId: string; clientName: string } | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .update({ status: "consumed" })
    .eq("id", id)
    .eq("status", "approved")
    .gt("expires_at", new Date().toISOString())
    .select("user_id, client_name");
  if (error) throw new Error(`cli_device_requests claim: ${error.message}`);
  const claimed = data?.[0];
  return claimed?.user_id ? { userId: claimed.user_id, clientName: claimed.client_name } : null;
}
