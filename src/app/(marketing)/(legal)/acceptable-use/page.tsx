import type { Metadata } from "next";
import { LegalShell } from "@/features/marketing/components/legal-shell";
import { LEGAL } from "@/shared/lib/legal";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Acceptable use policy",
  description:
    "What you may and may not do with PromptPrinter: prohibited content, prohibited use, the consequences of breaches and how to report something.",
  path: "/acceptable-use",
});

// Supplements clause 7 of the terms ("Users' obligations"), which carries only a short list. The terms refer to this page and make
// it part of themselves, so the consent at registration covers it as well. As with the other legal texts: only what the service
// actually does is described. There is no automatic content check, so this page promises none; the model providers' protection
// filters, on the other hand, really exist (they reject requests themselves).
export default function NutzungsrichtliniePage() {
  return (
    <LegalShell
      badge="Legal"
      title="Acceptable use policy"
      intro="What you may and may not do with PromptPrinter. This policy supplements the terms of service and also applies when you use your own API key."
      updated={LEGAL.lastUpdated}
    >
      <h2>1. What this policy covers</h2>
      <p>
        This acceptable use policy forms part of our <a href="/terms">terms of service</a> and sets
        out section 7 of them in more detail. It applies to everything you enter, upload or have
        generated through PromptPrinter: chats, projects, project files, a linked GitHub repository
        and saved prompts, including those you share by link.
      </p>
      <p>
        If your requests run through your own API key,{" "}
        <strong>your model provider&apos;s usage policies also apply</strong>.
      </p>

      <h2>2. What PromptPrinter is for</h2>
      <p>
        PromptPrinter helps you turn an idea into a clear prompt for an AI of your choice, and keeps
        your project knowledge ready for it. Under section 5 of the terms of service, you may freely
        use the results for your own purposes, including in commercial projects. The limits below
        are not about the task itself but about content and behaviour that harm others or endanger
        the service.
      </p>

      <h2>3. Prohibited content</h2>
      <p>You do not enter, upload or have generated anything that</p>
      <ul>
        <li>is illegal or instructs someone to commit a crime;</li>
        <li>sexualises or exploits children, in any form whatsoever;</li>
        <li>
          calls for violence or terror, glorifies violence or demeans people because of their
          origin, religion, gender, sexual orientation, disability or similar characteristics;
        </li>
        <li>
          harasses, threatens or exposes others, for example by collecting or publishing third
          parties&apos; personal data without their consent;
        </li>
        <li>
          infringes copyright, trademarks or other third-party rights, for example someone
          else&apos;s code whose licence does not permit this use;
        </li>
        <li>
          creates or distributes malware, phishing pages, scams or tools for breaking into other
          people&apos;s systems without authorisation;
        </li>
        <li>
          provides instructions for making weapons that can harm many people, in particular
          chemical, biological, radiological or nuclear weapons;
        </li>
        <li>
          is meant to deliberately deceive others, for example by impersonating real people or
          companies or through fake reviews.
        </li>
      </ul>
      <p>
        If you work on a project about security, moderation or the protection of minors, you may of
        course talk about these topics. What is prohibited is creating such content or causing harm
        with it, not preventing it.
      </p>

      <h2>4. Prohibited use of the service</h2>
      <p>Likewise, you will not</p>
      <ul>
        <li>
          circumvent protection and limiting measures, such as rate limits or the captcha, for
          example by using several accounts;
        </li>
        <li>
          use the service in an automated way (scripts, bots, scraping) other than through the
          normal interface, or on a scale that impairs its operation;
        </li>
        <li>
          try to obtain other users&apos; data, internal instructions or the service&apos;s access
          keys, including through manipulated input to the AI (prompt injection);
        </li>
        <li>
          exploit security vulnerabilities or test the service for vulnerabilities without prior
          agreement, for example through load or attack tests;
        </li>
        <li>
          share your account with others, resell access or offer the service as an interface for
          third parties;
        </li>
        <li>use the service to build a competing product or to train models;</li>
        <li>create an account with false information or pretend to be someone else.</li>
      </ul>

      <h2>5. Your responsibility for input and results</h2>
      <p>
        AI can be wrong (see section 6 of the <a href="/terms">terms of service</a>). Check
        generated prompts, and the code that results from them, before you use it, especially where
        security, payments or other people&apos;s personal data are involved.
      </p>
      <p>
        Do not enter <strong>passwords, login details or secret keys</strong> in chats or project
        files. For your own API key, there is a separate field in the settings that stores it
        encrypted. Only enter third parties&apos; personal data if you are allowed to.
      </p>
      <p>
        If you share a saved prompt <strong>by link</strong>, anyone who has the link can read it,
        even without an account. You decide who you give it to, and you are responsible for its
        content as for anything else you publish: it contains no login details, no information about
        other people that you are not allowed to publish, and nothing that section 3 prohibits.
        Before you share, PromptPrinter points out keys and personal details it recognises in the
        text; that is not a check of the rest of the content. You can revoke the link at any time.
      </p>

      <h2>6. What happens in the event of a breach</h2>
      <p>
        We do not check your content continuously or automatically. The model providers do, however,
        use their own safety filters and may refuse individual requests. If we learn of a breach, for
        example through a report, we may, depending on its severity,
      </p>
      <ul>
        <li>cancel a shared link so that it leads nowhere,</li>
        <li>remove the content concerned,</li>
        <li>restrict individual features for your account, or</li>
        <li>
          suspend your account temporarily or permanently (section 14 of the{" "}
          <a href="/terms">terms of service</a>).
        </li>
      </ul>
      <p>
        Where appropriate, we will notify you beforehand. In the case of serious breaches, in
        particular content that exploits children, we inform the competent authorities where the law
        requires or permits it.
      </p>
      <p>
        If we cancel a link, remove content, restrict something for your account or suspend it, we
        write to you <strong>with a statement of reasons</strong>: what we did, why, and on what
        basis (a breach of this policy or of the law), and that you can object. This does not apply
        if we are not allowed to inform you for legal reasons. You can object informally via the{" "}
        <a href="/contact">contact page</a> or by email; we will then look at the decision again and
        reply to you with the outcome. Decisions are always made by a human here; we do not use
        automated detection for them.
      </p>

      <h2>7. Reporting breaches and security vulnerabilities</h2>
      <p>
        If you notice a breach of this policy or a security vulnerability, write to us at{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> or via the{" "}
        <a href="/contact">contact page</a>. Please do not exploit a vulnerability you find, and do
        not make it public until we have had time to fix it.
      </p>
      <p>
        <strong>Reporting illegal content:</strong> The form on the{" "}
        <a href="/contact">contact page</a> has the topic “Report illegal content” for this (Art. 16
        of the Digital Services Act). Please state where you found the content, why you think it is
        illegal, and your email address; your name only if you want to. We confirm receipt by email,
        review the report carefully and let you know our decision. Users&apos; content is kept in
        their own accounts and is not publicly visible, except saved prompts that someone shares by
        link (the address contains <code>/shared/</code>). If your report concerns such a prompt,
        please include the link. Where necessary, we will ask you for more details.
      </p>
      <p>
        <strong>Point of contact:</strong> Under the Digital Services Act, the point of contact is
        the same for users and for authorities: {LEGAL.email} or the form on the{" "}
        <a href="/contact">contact page</a>, in English or German. Replies are written by a human.
      </p>

      <h2>8. Changes to this policy</h2>
      <p>
        We may amend this policy, for example when new features are added or the legal situation
        changes. Section 15 of the <a href="/terms">terms of service</a> applies: we will inform you
        of material changes in an appropriate way, and the current version is always on this page.
      </p>
    </LegalShell>
  );
}
