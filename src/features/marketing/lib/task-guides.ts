// The task pages under /tasks, in ONE place: the overview, every single page, the sitemap and llms.txt read this array (the same
// pattern as comparisons.ts).
//
// Rules for the content:
// 1. Every page answers a question someone asks before they know PromptPrinter: what must an AI know to deliver something usable
//    for this task. The answer comes from the rules Finn asks by (server/system-prompt.ts): for a text reader, tone, length, form;
//    for software pages or flows, data, sign-in, look; for database, analysis and security review system, scope, result. Nothing else.
// 2. The example is a prompt the author wrote by hand by exactly these rules: a conversation in three steps (idea, follow-up
//    question, answer) and the finished prompt. It is marked as an example and doesn't come from a real conversation. No
//    measurements, no customer quotes, no promise about the result.
// 3. Every page says when you don't need this (the same promise as in comparisons.ts and on /about).
// 4. No foreign tools as a promise, no laws and paragraphs, no prices. Personal data stands as a placeholder like [my name] in the
//    prompt, never as a statement.
//
// All texts are plain strings, no JSX: the same questions and answers go to search engines as FAQPage JSON-LD, and that must be
// literally what stands on the page.

export type TaskNeed = {
  /** The detail as a question Finn would ask. */
  question: string;
  /** Why it changes the result. */
  why: string;
};

export type TaskExample = {
  /** The sentence the person starts with. */
  idea: string;
  /** The bundled follow-up question as Finn asks it by his rules (at most four questions). */
  question: string;
  /** What the person answers. */
  reply: string;
  /** The finished prompt, addressed to an AI. */
  prompt: string;
};

export type TaskGuide = {
  slug: string;
  /** ISO date on which this address was first reachable (datePublished). */
  published: string;
  /** The question, as h1 and as page title. */
  question: string;
  /** Short form for overview, breadcrumb and llms.txt. */
  label: string;
  /** Meta description and teaser on the overview. */
  summary: string;
  /** The answer in three sentences, directly below the h1. */
  answer: string;
  needs: TaskNeed[];
  example: TaskExample;
  /** When you don't need this way, as paragraphs under "When don't you need this?". */
  notNeeded: string[];
  /** Matching help articles and pages, linked at the end. */
  related: { href: string; label: string }[];
};

/** When the task pages were last checked in content. */
export const TASK_GUIDES_UPDATED = "2026-11-30";

export const TASK_GUIDES: TaskGuide[] = [
  {
    slug: "write-a-letter",
    published: "2026-11-01",
    question: "What does an AI need to know to write a good letter?",
    label: "Letter",
    summary:
      "Who reads the letter, what tone it needs, how long it should be: the details without which an AI letter sounds generic, with an example prompt.",
    answer:
      "Five details make or break a letter that an AI writes for you: who reads it, what tone it takes, how long it is, what should happen next and what form you need it in. Personal details like your name and address don't belong in the prompt as such; put them in as placeholders that you only fill in on the finished letter.",
    needs: [
      {
        question: "Who reads the letter?",
        why: "A property manager reads differently from a friend. Without this, the AI writes for no one in particular.",
      },
      {
        question: "What tone should it have?",
        why: "Businesslike, friendly or firm: the tone turns the same request into a polite enquiry or a demand.",
      },
      {
        question: "How long can it be?",
        why: "Half a page or a short paragraph. Without a limit, an AI usually gives you more than you need.",
      },
      {
        question: "What should happen next?",
        why: "A confirmation, a reply by a certain date, a correction. Without that goal, the letter is just a notice.",
      },
      {
        question: "What form do you need it in?",
        why: "A letter with a subject line and greeting, an email or just the text to paste in: the form decides what else the AI delivers.",
      },
    ],
    example: {
      idea: "I want to cancel my gym membership.",
      question:
        "Who should get the letter, the gym's management or a specific person? How businesslike should it sound, and how long can it be? Should it ask for written confirmation of the cancellation? I don't need any personal details, I'll put in placeholders for those.",
      reply: "To the management, businesslike, half a page at most, asking for written confirmation.",
      prompt: `You are experienced in writing businesslike letters to companies. Write a letter cancelling my gym membership, addressed to the gym's management.

Tone: businesslike and polite, without accusations.
Length: half a page at most.
Content: Cancel the membership at the earliest possible date and ask for written confirmation stating the date on which the membership ends.
Details about me: Use the placeholders [my name], [my address], [membership number] and [date]. Do not make up any details.
Deadlines: Do not mention any laws or deadlines I haven't given you. Write [notice period under the contract] instead.
Form: a letter with a subject line, greeting and sign-off. Output only the text of the letter.`,
    },
    notNeeded: [
      "For a standard letter you've written many times, you don't need a question first. A template or a short instruction to the AI is enough, and you can answer the questions above in your head.",
      "A letter with legal consequences, about a deadline or a contract for example, should go to a professional before you send it. A prompt doesn't turn the AI into legal advice.",
    ],
    related: [
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/the-finished-prompt", label: "The finished prompt" },
      { href: "/compare/prompt-templates", label: "PromptPrinter or prompt templates?" },
    ],
  },
  {
    slug: "build-a-website",
    published: "2026-11-01",
    question: "What does an AI need to know to build a website?",
    label: "Website",
    summary:
      "Which pages, which data, whether it needs sign-in, how it should look: the details an AI needs for a website, with an example prompt.",
    answer:
      "An AI builds a website the way you describe it and guesses the rest. Four details take the guesswork away: which pages or flows there are, what data is involved, whether it needs sign-in and how the site should look. You only name a technology if you have a requirement.",
    needs: [
      {
        question: "Which pages or flows are there?",
        why: "Home, services, contact, or the path a visitor takes. Whatever isn't named, the AI makes up or leaves out.",
      },
      {
        question: "What data is involved?",
        why: "Fixed text and images are simple. As soon as something is stored or changed, such as enquiries or bookings, the whole structure changes.",
      },
      {
        question: "Does it need sign-in?",
        why: "Without accounts, a site is much smaller. With accounts, it needs sign-in, roles and data protection, and the AI has to know that before it chooses the structure.",
      },
      {
        question: "How should it look?",
        why: "Colours, mood, mobile or desktop first. Without this, you get the average of all websites.",
      },
      {
        question: "Is there a technical requirement?",
        why: "Only if you have one, for example plain HTML and CSS. Otherwise let the AI choose the simplest solution and say so in the prompt.",
      },
    ],
    example: {
      idea: "I need a website for my small beekeeping business.",
      question:
        "Which pages should it have, for example Home, Honey and Contact? Do the texts and prices stay fixed, or should something be stored? Does it need sign-in? How should the site look?",
      reply: "Home, Honey, About us and Contact. Fixed texts and prices, no sign-in. Warm and natural, mobile first.",
      prompt: `You are an experienced web developer. Build a website for a small beekeeping business.

Pages: Home, Honey, About us, Contact.
Content: Texts and prices are fixed in the pages. There is no database and no sign-in. The Contact page has a form with name, email address and message; it only needs to be built, it doesn't have to send anything yet.
Look: warm and natural, earthy colours, plenty of white space. Design for mobile first, then for desktop.
Technology: Choose the simplest solution that supports this, and name it in one sentence at the start.
Placeholders: Use [business name], [honey variety 1], [honey variety 2] and [price] instead of made-up details.
Output: First describe the structure of each of the four pages in one sentence, then deliver all files in full with their file names.`,
    },
    notNeeded: [
      "For a single page with contact details made from standard building blocks, the detour is rarely worth it. A website builder with templates is faster than any prompt then.",
      "If you already have a design or a sketch, describe it directly: that answers the questions about the look, and what's left is whatever the sketch doesn't show.",
    ],
    related: [
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/projects", label: "Projects as a workspace" },
      { href: "/compare/type-straight-into-the-ai", label: "Type straight into the AI, or PromptPrinter first?" },
    ],
  },
  {
    slug: "design-a-database",
    published: "2026-11-01",
    question: "What does an AI need to know to design a database?",
    label: "Database",
    summary:
      "Which system, what gets stored, how you'll recognise a good result: the details an AI needs to design a database, with an example prompt.",
    answer:
      "An AI can design a database schema, but it needs to know which system it will run on, what goes into it and how you'll recognise a good result. Five details cover that: system, content, rules, size and the form you want the result in.",
    needs: [
      {
        question: "Which system and which technology?",
        why: "Commands and data types differ between systems. If you don't say, the AI picks one, and your design may not run on yours.",
      },
      {
        question: "What should be stored?",
        why: "The things and how they relate, in plain words, for example books, members and loans. The tables come from that.",
      },
      {
        question: "Which rules should the database enforce itself?",
        why: "For example, that a book can only be on loan to one person at a time. A rule that isn't named ends up somewhere in the program later instead of in the database.",
      },
      {
        question: "How big will it get?",
        why: "A few hundred rows or millions, one user or many. The size decides how much effort is worth spending on indexes and partitioning.",
      },
      {
        question: "What form do you want the result in?",
        why: "A description of the tables, ready-to-run commands to create them, or both: that decides whether you can read the result or run it straight away.",
      },
    ],
    example: {
      idea: "I need a database for a small club library.",
      question:
        "Which database system do you use? What should be stored, and which rules apply? Roughly how big will the library be? Do you want a table design, ready-made SQL commands or both?",
      reply: "PostgreSQL. Books, members and loans; a book is on loan to only one member at a time. A few hundred books. SQL commands with a short explanation.",
      prompt: `You are an experienced database developer. Design a relational database for the library of a small club.

System: PostgreSQL.
It stores books, members and loans. At any one time, a book is on loan to at most one member. There are a few hundred books.
Result: 1. A short description of the tables and how they relate. 2. The complete CREATE TABLE statements with primary keys, foreign keys and the rules the database enforces itself. 3. Two example queries: all books currently on loan and all overdue loans.
Rules: Use descriptive column names in lower case. Do not put real personal data in example data; use [name] and [email] instead. Do not make up requirements I haven't mentioned.`,
    },
    notNeeded: [
      "For one table with a few columns that you could just as well keep in a spreadsheet, you don't need a design.",
      "If you already have a schema and only need a query, write the question and the schema straight into the AI. The questions about system and size are then answered, because the schema answers them.",
    ],
    related: [
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/files", label: "Files in a project" },
      { href: "/compare/ask-chatgpt-or-claude-directly", label: "PromptPrinter or ask ChatGPT directly?" },
    ],
  },
  {
    slug: "prepare-a-security-review",
    published: "2026-11-01",
    question: "What does an AI need to know to review code for security?",
    label: "Security review",
    summary:
      "What gets reviewed, what it's built with, against which standard and what a finding should look like: the details for a security review by an AI, with an example prompt.",
    answer:
      "A security review by an AI is only as good as the instructions it gets: it needs to know what to review, what the system is built with, what is out of scope and what a useful finding looks like. Only review systems that belong to you or that you've been asked to review.",
    needs: [
      {
        question: "What is the system, and what is it built with?",
        why: "Language, framework and database determine which vulnerabilities are even possible.",
      },
      {
        question: "What's in scope, and what isn't?",
        why: "Sign-in and file upload yes, hosting no: without a scope, the AI checks a bit of everything and nothing thoroughly.",
      },
      {
        question: "Which standard is it checked against?",
        why: "A well-known list of common vulnerabilities, for example the OWASP Top 10, gives the review structure and makes it comparable.",
      },
      {
        question: "What should a finding look like?",
        why: "Location, severity, explanation and fix. Without this, you get running text in which you have to find the spot yourself.",
      },
      {
        question: "What must the AI not do?",
        why: "Run nothing, make nothing up, suggest nothing against other people's systems. A limit in the prompt is more reliable than hoping it goes without saying.",
      },
    ],
    example: {
      idea: "I want to have the web app I built myself checked for security holes.",
      question:
        "What is the app built with? What's in scope: just the code, the sign-in, the file upload? What should a finding look like? Do you have a standard, such as a well-known list of common vulnerabilities?",
      reply: "Node.js with Express and PostgreSQL. Check sign-in, sessions and file upload. Findings with severity and fix, against the OWASP Top 10.",
      prompt: `You are an experienced application security reviewer. Review the source code of my own web application for security vulnerabilities.

System: Node.js with Express and PostgreSQL. I'll paste the code below: [code or file excerpts].
Scope: sign-in, session management and file upload. Out of scope: hosting, network and dependencies.
Standard: the OWASP Top 10. Only report findings you can back up in the pasted code, and give the location.
Result: a list ordered by severity (high, medium, low). For each finding: location, what is wrong, how it could be exploited (one sentence) and how I fix it.
Limits: Do not run anything. Do not make up vulnerabilities; if the code doesn't show enough on a point, write "cannot be checked with this code".`,
    },
    notNeeded: [
      "An AI review doesn't replace testing by professionals or an audit that someone requires of you. It's a second opinion on code you pasted in yourself.",
      "For a single question about one function, such as whether a database query takes input without checking it, the question and the code straight in the AI are enough.",
    ],
    related: [
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/the-finished-prompt", label: "The finished prompt" },
      { href: "/compare/type-straight-into-the-ai", label: "Type straight into the AI, or PromptPrinter first?" },
    ],
  },
  {
    slug: "create-a-study-plan",
    published: "2026-11-01",
    question: "What does an AI need to know to make a study plan?",
    label: "Study plan",
    summary:
      "Material, exam date, available time, prior knowledge and format: the details an AI needs for a study plan that fits your week, with an example prompt.",
    answer:
      "A study plan is only useful if it fits your time. For that, an AI needs the material, the exam date, the time you really have and what you already know. With these details it can calculate instead of guess.",
    needs: [
      {
        question: "What do you need to learn?",
        why: "Subject, topics and scope, for example chapters one to six. Without the material, the AI gives you a plan for the subject in general.",
      },
      {
        question: "By when?",
        why: "The exam date or the number of weeks. It decides how much you need to do each day and whether there's a buffer left at the end.",
      },
      {
        question: "How much time do you really have?",
        why: "Days per week and minutes per day, plus the days you can't study. A plan with more time than you have falls apart in the second week.",
      },
      {
        question: "What do you already know?",
        why: "What you've got down and where the gaps are. That way the AI spends the time on what's missing instead of weighting everything equally.",
      },
      {
        question: "What format do you want the plan in?",
        why: "A table per week, a list per day or a calendar: the format decides whether you can use it as it comes.",
      },
    ],
    example: {
      idea: "I need a study plan for my maths exam.",
      question:
        "When is the exam, and which topics does it cover? How many days a week and how long each day can you study? Which topics have you got down already, and which give you trouble? How would you like the plan, as a weekly table or as a daily list?",
      reply: "In six weeks. Equations, functions and probability. Five days a week, 45 minutes. Equations are fine, probability isn't. A weekly table.",
      prompt: `You are an experienced study coach. Make me a study plan for my maths exam.

Timeframe: The exam is in six weeks. I study five days a week for 45 minutes each, not at weekends.
Material: equations, functions and probability. I know equations well; probability is where my biggest gaps are.
Structure: Give the topics with gaps the most room, revise equations only briefly, and schedule two practice exams and a buffer day in the last week.
Format: a table with one row per week and the columns Week, Topic and Task for each day. Add two sentences on how I can tell whether I'm on track.
Rules: Check that the time adds up and state the total hours. Do not make up exam topics I haven't mentioned.`,
    },
    notNeeded: [
      "If your school or course already has a plan, follow that. A second plan next to the first only costs time.",
      "If you only have one evening left before the exam, spreading the work over weeks won't help. Then what counts is a short list of the most important topics, and you'll write that faster yourself.",
    ],
    related: [
      { href: "/docs/chat-with-finn", label: "Chat with Finn" },
      { href: "/docs/projects", label: "Projects as a workspace" },
      { href: "/compare/prompt-templates", label: "PromptPrinter or prompt templates?" },
    ],
  },
];

export function taskGuideHref(slug: string): string {
  return `/tasks/${slug}`;
}

export function taskGuideBySlug(slug: string): TaskGuide | undefined {
  return TASK_GUIDES.find((guide) => guide.slug === slug);
}
