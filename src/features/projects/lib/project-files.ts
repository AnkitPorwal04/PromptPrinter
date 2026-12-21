// The one source for the allowed project files. The interface (check in the browser) and the project memory's source collector
// (server) use it, the trigger from migration 0038 and the bucket's `file_size_limit` mirror it as a barrier on the server. A
// migration can't import here, so every number below stands a second time in SQL: if one changes, both change. The check in the
// browser gives immediate feedback, the trigger holds the barrier.
//
// The list reaches up to code, YAML, SQL and image formats because the memory analyses what makes up a real repo: package.json,
// lockfile, tsconfig, next.config, migrations, screenshots.

export {
  ALLOWED_FILE_EXTENSIONS,
  fileKind,
  hasAllowedExtension,
  type ProjectFileKind,
} from "@/shared/lib/file-kinds";
import { fileKind } from "@/shared/lib/file-kinds";

/** Maximum size per kind, mirrored in the trigger from migration 0038. The largest value is also the bucket's `file_size_limit`. */
export const MAX_TEXT_FILE_BYTES = 200 * 1024; // 200 KB
export const MAX_LOCKFILE_BYTES = 1024 * 1024; // 1 MB
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export const MAX_FILES_PER_PROJECT = 20; // kept in sync with migrations 0038 + 0029

/**
 * Total volume per project.
 *
 * The real barrier, since single files may be up to 2 MB: without it the cap per project would be 20 × 2 MB = 40 MB, and the number
 * of projects plans.ts allows multiplies that. 25 MB is enough for any realistic set of configuration files plus a handful of
 * screenshots and keeps an account's storage use at a size a solo operator can oversee.
 */
export const MAX_PROJECT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

/** Maximum size for exactly this file. */
export function maxBytesFor(filename: string): number {
  switch (fileKind(filename)) {
    case "lockfile":
      return MAX_LOCKFILE_BYTES;
    case "image":
      return MAX_IMAGE_BYTES;
    default:
      return MAX_TEXT_FILE_BYTES;
  }
}

export type ProjectFile = {
  id: string;
  name: string;
  storagePath: string;
  sizeBytes: number;
  createdAt: string;
};
