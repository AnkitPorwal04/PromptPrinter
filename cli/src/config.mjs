import { homedir } from "node:os";
import { join } from "node:path";

export const DEFAULT_SERVER = "https://promptprinter.app";

export class ConfigError extends Error {}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The own machine: the only place the program may talk to unencrypted. */
export function isLocalHost(hostname) {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost");
}

/**
 * The server address. The program sends it the session token, so https only, and http solely on the own machine
 * (development and tests). A typo in the variable should fail rather than carry a token in clear text over the network.
 */
export function serverUrl(env = process.env) {
  const raw = env.PROMPTPRINTER_URL?.trim();
  if (!raw) return DEFAULT_SERVER;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`PROMPTPRINTER_URL is not a valid address: ${raw}`);
  }
  const local = isLocalHost(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new ConfigError(`PROMPTPRINTER_URL must use https (http only on this computer): ${raw}`);
  }
  return url.origin;
}

/** The session folder: %APPDATA% on Windows, otherwise XDG_CONFIG_HOME or ~/.config. */
export function configDir(env = process.env, platform = process.platform) {
  if (env.PROMPTPRINTER_CONFIG_DIR) return env.PROMPTPRINTER_CONFIG_DIR;
  if (platform === "win32" && env.APPDATA) return join(env.APPDATA, "promptprinter");
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "promptprinter");
}
