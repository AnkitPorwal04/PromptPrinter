import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import { LEGAL } from "@/shared/lib/legal";
import { docMetadata } from "@/features/marketing/lib/article-metadata";

const doc = docBySlug("account-and-data")!;

export const metadata: Metadata = docMetadata(doc);

export default function Page() {
  return (
    <DocsShell
      slug={doc.slug}
      title="Account and data"
      intro="Signing in, your profile, and the honest answer to what is stored and how to get rid of all of it again."
    >
      <h2>How do I sign in?</h2>
      <p>
        You can sign in with your email and password, or with Google or GitHub.
        Once you&apos;ve signed in through one of these services, it&apos;s best
        to stick with it: that way you reliably end up in the same account.
      </p>

      <h2>How do I change my email address?</h2>
      <p>
        Your address is linked to your login and can&apos;t be changed in the settings yourself. If you sign in
        with Google or GitHub, it&apos;s stored with that provider anyway. If you need a different one, for
        example because you&apos;re losing your school or work address, write to me through the{" "}
        <Link href="/contact">contact form</Link>, ideally from your current address, and give me the new one.
        There&apos;s no need to delete your account and start over.
      </p>

      <h2>How do I change or reset my password?</h2>
      <p>
        On the sign-in page, use <Link href="/reset-password">Forgot your password?</Link> and you&apos;ll get a
        link by email. If you&apos;re already signed in, you change your password under{" "}
        <strong>Settings</strong> with <strong>Change password via email</strong>. The minimum length is eight
        characters.
      </p>

      <h2>How do I protect my account with a second factor?</h2>
      <p>
        In <strong>Settings</strong>, under <strong>Security</strong>, you set up an authenticator app, for
        example 1Password, Aegis or Google Authenticator: scan the QR code, enter the code, done. After that,
        signing in asks for the code from the app after your password. Without it, you can&apos;t delete your
        account, change your own API keys or sign in terminals. It&apos;s optional and also works for accounts
        that use Google or GitHub.
      </p>
      <p>
        The second factor protects signing in and everything the app does with your account. Someone who has
        your password can&apos;t get into the app without the code, but with the password alone they can still read what
        belongs to your account directly from the database service. So a good password that you don&apos;t
        use anywhere else still matters.
      </p>

      <h2>What if I lose my device?</h2>
      <p>
        When you set it up, you get ten recovery codes, each of which works only once. Keep them separate from
        your password. If you no longer have the device: sign in, click <strong>Lost your device?</strong> and
        enter a code. The second factor is then off, and you set it up again in Settings. Resetting your
        password also asks for the code or a recovery code: an email alone doesn&apos;t switch the protection
        off.
      </p>
      <p>
        If the codes are gone too, write to me through the <Link href="/contact">contact form</Link>, from
        your account&apos;s email address. I&apos;ll then check by hand whether the account belongs to you,
        and that can take a while.
      </p>

      <h2>What can I set in my profile?</h2>
      <p>
        In Settings you can set your display name. It&apos;s also what Finn
        greets you with in an empty chat. Without one, the part of your email
        address before the @ is used.
      </p>
      <p>
        You also choose the appearance there: light, dark or following your
        system setting.
      </p>

      <h2>Which languages does PromptPrinter work in?</h2>
      <p>
        The app&apos;s interface is available in German, English, French,
        Italian and Spanish. You choose which one you see under{" "}
        <strong>Settings</strong> → <strong>Language</strong>. Finn answers in
        the language you write in. The public pages, such as the home page, this
        help and the legal texts, are only in English.
      </p>

      <h2>What data does PromptPrinter store?</h2>
      <ul>
        <li>your account: email, display name</li>
        <li>
          your chats in full, meaning your messages and Finn&apos;s answers
        </li>
        <li>your projects, including instructions, structure and saved prompts</li>
        <li>
          uploaded <Link href="/docs/files">files</Link> and{" "}
          <Link href="/docs/chat-with-finn">attachments in your chats</Link>,
          in private storage
        </li>
        <li>
          if you&apos;ve added one, your{" "}
          <Link href="/docs/api-keys">API key</Link>, encrypted
        </li>
        <li>
          if set up, your second factor and hashes of your recovery codes, never the codes themselves
        </li>
        <li>
          if you&apos;ve signed in a terminal, its device name and when it was signed in and last used
        </li>
        <li>
          a log of security-relevant events (such as: key changed, terminal signed in), with your account&apos;s
          ID, without any content
        </li>
      </ul>
      <p>
        The data is stored with Supabase in the {LEGAL.dataRegion} region. For the
        answers themselves, your text is sent to the model provider; who
        exactly that is and what it means is explained in the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2>Who can access my data?</h2>
      <p>
        Your chats and projects are restricted to your account, enforced at the
        database level, not just in the interface. Nobody else sees your
        content, unless you share a saved prompt by link.
      </p>
      <p>
        You do that on the expanded prompt with <strong>Share by link</strong>.
        Before that, PromptPrinter asks you and points out any keys or personal
        details it finds in the title or text. Anyone with the link can then
        read the prompt: the title and text, without your name or email
        address. If you change the text, the new version shows up under the
        link right away. With <strong>Revoke</strong> you withdraw the link at
        any time, after which it leads nowhere, and the same happens if you
        delete the prompt. More on this under{" "}
        <Link href="/docs/saved-prompts">Saving prompts</Link>.
      </p>

      <h2>Can I download my data?</h2>
      <p>
        Yes, in <strong>Settings</strong>, on the <strong>Your data</strong>{" "}
        card, with one click on <strong>Download data</strong>. You get a JSON
        file with your account, your projects including their memory, your
        chats with all messages, your saved prompts including earlier versions
        and which ones you share by link, your signed-in terminals and your
        settings.
      </p>
      <p>
        Your API keys aren&apos;t included, neither in plain text nor
        encrypted: the file can safely end up in an email. For the same reason,
        the link of a shared prompt is missing; the app shows it to you on the
        prompt. Uploaded files and chat images are only listed by name, type
        and size, not with their content; you have the originals yourself
        anyway. You can download at most five times per hour.
      </p>

      <h2>How do I delete my account?</h2>
      <p>
        At the very bottom of <strong>Settings</strong> you can delete your
        account yourself. This removes your account, your chats, your projects,
        saved prompts, uploaded files, chat attachments and any stored API key,
        including the files in storage, not just their database entries.
      </p>
      <p>
        This is final and can&apos;t be undone. If you want to keep something,
        download your data first (see above); you can also download any single
        answer as Markdown.
      </p>

      <h2>Who do I contact with questions about my data?</h2>
      <p>
        Access, correction, deletion: just write to{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>, or use the{" "}
        <Link href="/contact">contact page</Link>.
      </p>
    </DocsShell>
  );
}
