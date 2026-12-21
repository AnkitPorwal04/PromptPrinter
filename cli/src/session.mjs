import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { ApiError } from "./api.mjs";

/** Nobody is (or is no longer) signed in. */
export class NotLoggedInError extends Error {}
/** Another window holds the lock for too long. */
export class SessionBusyError extends Error {}

const FILE = "session.json";
const LOCK = "session.lock";
// The access token is valid for an hour. With this margin it does not expire in the middle of a request.
const EXPIRY_MARGIN_S = 60;
const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_MS = 10_000;

/**
 * The session on disk. One file, readable by this user only (`0600`, on Windows its own access list, `restrictToUser`).
 * It contains no provider keys, but access to the account.
 */
export function createSessionStore({ dir, server, now = () => Date.now() }) {
  const path = join(dir, FILE);
  const lockPath = join(dir, LOCK);

  async function load() {
    let parsed;
    try {
      parsed = JSON.parse(await readFile(path, "utf8"));
    } catch {
      return null;
    }
    if (
      typeof parsed?.access_token !== "string" ||
      typeof parsed?.refresh_token !== "string" ||
      typeof parsed?.expires_at !== "number"
    ) {
      return null;
    }
    // A login belongs to the server that issued it. If PROMPTPRINTER_URL points elsewhere, this server's token must never
    // arrive there.
    return parsed.server === server ? parsed : null;
  }

  /**
   * First into a separate file, then rename: a crash leaves the old or the new session, never half of one. The refresh token
   * is different after every renewal, so a half-written file would be a lost login.
   */
  async function save(session) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (process.platform === "win32") await restrictToUser(dir);
    const tmp = join(dir, `${FILE}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
    const record = {
      server,
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at,
    };
    const handle = await open(tmp, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(record));
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await renameWithRetry(tmp, path);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
    return record;
  }

  async function clear() {
    await rm(path, { force: true });
  }

  /** Two windows must not renew at the same time: the second would read a used token. */
  async function withLock(fn) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const deadline = now() + LOCK_WAIT_MS;
    let handle;
    while (!handle) {
      try {
        handle = await open(lockPath, "wx", 0o600);
      } catch (err) {
        if (err.code !== "EEXIST" && err.code !== "EPERM") throw err;
        if (await isStale(lockPath, now)) {
          await rm(lockPath, { force: true });
          continue;
        }
        if (now() >= deadline) throw new SessionBusyError();
        await sleep(50);
      }
    }
    try {
      return await fn();
    } finally {
      await handle.close();
      await rm(lockPath, { force: true });
    }
  }

  return { load, save, clear, withLock, path };
}

const run = promisify(execFile);
let userSid;

/**
 * Windows has no `0700`: the folder inherits the rights of %APPDATA%, which on some machines let other accounts read
 * (measured: two local accounts in an AI agent's sandbox). So no inherited rights, only this user; the files inside
 * inherit exactly that. Explicit entries stay: Windows only gives them to a new folder where there is nothing to inherit,
 * and then for SYSTEM and administrators, who can reach every file anyway. On every save, so an older folder gets it too.
 * If it fails (a drive without access lists), the inherited rights stay as without this step: a login that fails on a tool
 * protects nobody.
 */
async function restrictToUser(dir) {
  // With a fixed path: in Git Bash another `whoami` comes first on PATH and does not know /user.
  const system32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  try {
    userSid ??= run(join(system32, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { windowsHide: true }).then(
      ({ stdout }) => /"(S-1-[\d-]+)"/.exec(stdout)?.[1]
    );
    const sid = await userSid;
    if (!sid) return;
    await run(join(system32, "icacls.exe"), [dir, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`, "/q"], { windowsHide: true });
  } catch {
  }
}

async function isStale(lockPath, now) {
  try {
    return now() - (await stat(lockPath)).mtimeMs > LOCK_STALE_MS;
  } catch {
    return false;
  }
}

// On Windows, renaming briefly fails while another process is reading the file.
async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (err) {
      if (attempt >= 10 || !["EPERM", "EACCES", "EBUSY"].includes(err.code)) throw err;
      await sleep(50);
    }
  }
}

/**
 * Keeps a valid login ready. In production the auth server detects reused refresh tokens, so: re-read under the lock
 * (another window may have renewed long ago) and save the new token BEFORE anyone uses it.
 */
export function createAuth({ store, api, nowSeconds = () => Date.now() / 1000 }) {
  const isFresh = (session) => session.expires_at - nowSeconds() > EXPIRY_MARGIN_S;

  async function accessToken({ rejected } = {}) {
    const session = await store.load();
    if (!session) throw new NotLoggedInError();
    if (!rejected && isFresh(session)) return session.access_token;

    return store.withLock(async () => {
      const current = await store.load();
      if (!current) throw new NotLoggedInError();
      const renewedElsewhere = rejected ? current.access_token !== rejected : current.refresh_token !== session.refresh_token;
      if (renewedElsewhere && isFresh(current)) return current.access_token;

      let refreshed;
      try {
        refreshed = await api.refresh(current.refresh_token);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await store.clear();
          throw new NotLoggedInError();
        }
        throw err;
      }
      return (await store.save(refreshed.session)).access_token;
    });
  }

  /**
   * Runs a request with a valid token. A 401 despite a fresh token can be a wrong clock: renew once and retry. A second 401
   * means the session no longer exists.
   */
  async function withToken(fn) {
    const token = await accessToken();
    try {
      return await fn(token);
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
    }
    const renewed = await accessToken({ rejected: token });
    try {
      return await fn(renewed);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await store.clear();
        throw new NotLoggedInError();
      }
      throw err;
    }
  }

  return { accessToken, withToken };
}
