// What kind of project it is: a general one (applications, a club, a letter, a plan) or a software project. It determines which
// fields the rail shows under "Structure", whether the memory offers a GitHub repository and what the analysis looks for.
//
// Stored in `projects.type` (check constraint since 0008: 'software' | 'general'). New projects are 'general'
// (`api/projects/route.ts`), switching is a tick in the rail. Old projects from before the repositioning carry 'software' and so keep their fields.

export const PROJECT_KINDS = ["general", "software"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

/** Unknown or missing `type` is a general project: the safe default. */
export function projectKind(type: unknown): ProjectKind {
  return type === "software" ? "software" : "general";
}

/** Fields for every project: whom it should reach, in which tone, what is behind it. */
export const GENERAL_FIELDS = ["audience", "tone", "background"] as const;

/** Fields only a software project needs. */
export const SOFTWARE_FIELDS = ["frontend", "backend", "language", "database"] as const;

export type StructureField =
  | (typeof GENERAL_FIELDS)[number]
  | (typeof SOFTWARE_FIELDS)[number]
  | "notes";

/**
 * The fields under "Structure", in display order. The keyword is also the name in the stored `projects.context`.
 *
 * A field of the other kind that already carries content stays visible: whoever created a general project with "Frontend: Vue" or a
 * software project with an audience shouldn't lose it on switching, even if the field keeps applying in the chat.
 */
export function structureFields(
  kind: ProjectKind,
  context: Readonly<Record<string, string>>
): StructureField[] {
  const own = kind === "software" ? SOFTWARE_FIELDS : GENERAL_FIELDS;
  const other = kind === "software" ? GENERAL_FIELDS : SOFTWARE_FIELDS;
  const carried = other.filter((key) => (context[key] ?? "").trim().length > 0);
  return [...own, ...carried, "notes"];
}
