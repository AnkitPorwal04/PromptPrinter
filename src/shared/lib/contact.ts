import * as z from "@/shared/lib/zod";

/**
 * The contact form on /contact: topics, limits and the schema that the browser checks before sending and the route (`/api/contact`)
 * on receiving. One source so both mean the same limits.
 *
 * The first four topics are the page's tiles, in the same order. "report" is the way to report illegal content (Digital Services
 * Act, Art. 16): it has no tile, only the entry in the form, and the route confirms receipt by mail to the sender (Art. 16(4)).
 */
export const CONTACT_TOPICS = ["bug", "question", "idea", "data", "report"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const CONTACT_TOPIC_LABELS: Record<ContactTopic, string> = {
  bug: "Something is broken",
  question: "I'm stuck",
  idea: "Something's missing",
  data: "Data and legal",
  report: "Report illegal content",
};

export const CONTACT_LIMITS = {
  name: 100,
  email: 254,
  messageMin: 10,
  messageMax: 4000,
} as const;

export const contactSchema = z.object({
  name: z.string().trim().max(CONTACT_LIMITS.name).optional(),
  email: z.string().trim().email().max(CONTACT_LIMITS.email),
  topic: z.enum(CONTACT_TOPICS),
  message: z.string().trim().min(CONTACT_LIMITS.messageMin).max(CONTACT_LIMITS.messageMax),
  // Bait for bots: a field humans don't see and therefore leave empty. Filled means automated; the route then answers as on success
  // and sends nothing, so the bot doesn't learn what it failed on.
  website: z.string().max(200).optional(),
});
