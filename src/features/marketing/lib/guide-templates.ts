// The templates of the chapter "Prompt templates and checklist": by Finn's rules (task, context, limits, format, placeholders
// instead of personal data, invent nothing).

export const SKELETON = `Role: You are [role] who [what they are good at].

Task: [verb and result], so that [goal].

Context:
- Reader: [who]
- Background: [what happened, what you tried]
- Material: <material>[paste]</material>

Limits:
- [length, tone, sources]
- If something is missing, ask me first or mark it as [missing]. Don't invent it.

Format: [shape of the answer, for example a table with the columns ...]`;

export const WRITING = `Write [type of text] to [reader] about [subject].
After reading it, they should [action or feeling].
Use only these facts: [list them].
Tone: [tone]. Length: [length].
Leave [name] and [date] as gaps.`;

export const ANALYSIS = `<document>
[paste the document]
</document>

First quote the passages you rely on, then answer. If the document doesn't say, write "not stated".
Format: a short answer, then a list of risks or open points.

Based on the document above, answer this: [your question]`;

export const CODE_REVIEW = `Review the code below. It should [what it does]. It runs [where].

Look for correctness first, then security, then readability.
For each finding give the line, what can go wrong and a suggested fix. Say if you are unsure.
Don't rewrite the whole file.

<code>
[paste the code]
</code>`;

export const LEARNING = `Teach me [topic] at the level of [your level].
First ask me two questions to find out what I already know.
Then explain it in small steps with one example each, and check my understanding with a question
before you move on.`;

export const IMAGE = `[Subject] [doing what] in [setting].
Style: [for example flat illustration, watercolour or photograph].
Composition: [view, framing, what is in the foreground].
Colours and light: [palette, time of day].
Leave out: [for example text, logos, people].`;
