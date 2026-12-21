import type { Metadata } from "next";
import Link from "next/link";
import { Bug, HelpCircle, Lightbulb, ShieldCheck } from "lucide-react";
import { FadeIn } from "@/shared/motion/fade-in";
import { Rise } from "@/shared/motion/rise";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { LEGAL } from "@/shared/lib/legal";
import { ContactForm } from "@/features/marketing/components/contact-form";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Contact",
  description:
    "Report a bug, ask a question, make a privacy request: by email or through the form, with no ticket system.",
  path: "/contact",
});

// Two ways: the mail address and the form (POST /api/contact, sent via Resend). The form is the second quick way of contact that
// the legal notice needs for visitors from Germany; the address stays directly visible, and every error message of the form names it.

const TOPICS = [
  {
    icon: Bug,
    title: "Something is broken",
    body: "Bugs, replies that hang, something looks wrong. This comes before everything else.",
    subject: "Bug in PromptPrinter",
  },
  {
    icon: HelpCircle,
    title: "I'm stuck",
    body: "Something doesn't behave the way you expected. A look at the Help is worth it first, then just ask.",
    subject: "Question about PromptPrinter",
  },
  {
    icon: Lightbulb,
    title: "Something's missing",
    body: "Wishes and ideas are welcome. I don't promise to build them, but I read every single one.",
    subject: "Idea for PromptPrinter",
  },
  {
    icon: ShieldCheck,
    title: "Data and legal",
    body: "Access to, correction or deletion of your data, or questions about the legal texts.",
    subject: "Privacy request",
  },
];

export default function KontaktPage() {
  return (
    <>

      <section
        id="main-content"
        tabIndex={-1}
        className="container-x pt-32 md:pt-40 pb-12 focus:outline-hidden"
      >
        <Rise>
          <div className="flex flex-col gap-10 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="mb-5 text-[11px] font-mono uppercase tracking-[0.08em] text-accent-text">
                Contact
              </p>
              <h1 className="text-balance text-[40px] md:text-[58px] leading-[1.05] tracking-[-0.04em] font-semibold text-foreground">
                Just write to me.
              </h1>
              <p className="mt-6 text-[17px] leading-[1.6] text-secondary">
                No ticket system, no queue, no chatbot loop. Your
                email comes straight to me.
              </p>
              <a
                href={`mailto:${LEGAL.email}`}
                className="mt-7 inline-flex items-center rounded-xl border border-border-strong bg-surface-raised px-4 py-3 text-[15px] font-medium text-foreground transition-colors hover:bg-surface-hover focus-glow"
              >
                {LEGAL.email}
              </a>
            </div>
            <AnimatedMascot
              state="listening"
              motion="lean"
              size={150}
              className="hidden shrink-0 lg:block"
              alt="Finn the dolphin, listening"
            />
          </div>
        </Rise>
      </section>

      <section className="container-x pb-12" aria-labelledby="contact-form-heading">
        <FadeIn>
          <h2
            id="contact-form-heading"
            className="mb-4 text-[20px] font-semibold tracking-[-0.01em] text-foreground"
          >
            Or write right here
          </h2>
          <ContactForm />
        </FadeIn>
      </section>

      <section className="container-x pb-16">
        <FadeIn>
          <div className="grid max-w-4xl gap-4 sm:grid-cols-2">
            {TOPICS.map((t, i) => {
              const Icon = t.icon;
              return (
                <FadeIn key={t.title} delay={i * 0.06}>
                  <a
                    href={`mailto:${LEGAL.email}?subject=${encodeURIComponent(t.subject)}`}
                    className="card-surface block h-full p-5 transition-colors focus-glow"
                  >
                    <Icon
                      className="h-5 w-5 text-accent-text"
                      strokeWidth={1.8}
                      aria-hidden
                    />
                    <h2 className="mt-3 text-[15px] font-semibold text-foreground">
                      {t.title}
                    </h2>
                    <p className="mt-1.5 text-[14px] leading-[1.6] text-secondary">
                      {t.body}
                    </p>
                  </a>
                </FadeIn>
              );
            })}
          </div>
        </FadeIn>
      </section>

      <section className="container-x pb-24">
        <FadeIn>
          <div className="max-w-2xl text-[15px] leading-[1.7] text-foreground/70 [&_a]:text-accent-text [&_a]:underline [&_a]:underline-offset-2 [&_li]:marker:text-tertiary [&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
            <h2 className="mb-3 text-[20px] font-semibold tracking-[-0.01em] text-foreground">
              What helps me with a bug
            </h2>
            <p>
              The more of this your email includes, the more likely it is to be
              fixed the same evening:
            </p>
            <ul>
              <li>What did you want to do, and what happened instead?</li>
              <li>On which page, and roughly when?</li>
              <li>Browser and device, roughly is fine.</li>
              <li>A screenshot, if it&apos;s something you can see.</li>
            </ul>
            <p>
              <strong className="font-medium text-foreground/90">
                Please never send me your password or an API key.
              </strong>{" "}
              I never need either of them to understand a problem.
            </p>

            <h2 className="mb-3 mt-10 text-[20px] font-semibold tracking-[-0.01em] text-foreground">
              How long it takes
            </h2>
            <p>
              PromptPrinter is a solo project alongside school and everyday life.
              I can&apos;t promise a fixed response time. In practice I usually get
              back to you within a few days, sooner for a real bug.
            </p>

            <h2 className="mb-3 mt-10 text-[20px] font-semibold tracking-[-0.01em] text-foreground">
              Maybe the answer is already there
            </h2>
            <p>
              A quick look at the <Link href="/docs">Help</Link> saves us both
              a round trip, especially for questions about{" "}
              <Link href="/docs/plans-and-limits">limits</Link> and{" "}
              <Link href="/docs/api-keys">your own API keys</Link>.
            </p>

            <h2 className="mb-3 mt-10 text-[20px] font-semibold tracking-[-0.01em] text-foreground">
              Operator
            </h2>
            <p>
              {LEGAL.operator}
              <br />
              {LEGAL.postalCity}, {LEGAL.country}
              <br />
              Full details in the <Link href="/legal-notice">legal notice</Link>.
            </p>
          </div>
        </FadeIn>
      </section>

    </>
  );
}
