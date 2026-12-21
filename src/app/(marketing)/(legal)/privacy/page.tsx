import type { Metadata } from "next";
import { LegalShell } from "@/features/marketing/components/legal-shell";
import { DatenschutzWeitereEmpfaenger } from "@/features/marketing/components/datenschutz-weitere-empfaenger";
import { DatenschutzDrittlaender } from "@/features/marketing/components/datenschutz-drittlaender";
import { LEGAL } from "@/shared/lib/legal";
import {
  MAX_FILES_PER_PROJECT,
  MAX_PROJECT_FILE_BYTES,
} from "@/features/projects/lib/project-files";
import { pageMetadata } from "@/shared/lib/page-metadata";
import {
  MAX_ATTACHMENT_STORAGE_PER_USER,
  MAX_ATTACHMENTS_PER_MESSAGE,
} from "@/shared/lib/chat-limits";

// The file limits come from project-files.ts, the same source that upload and migration 0038 enforce, the attachments' limits from
// chat-limits.ts, the same source as composer and route: so the page never names a number the service doesn't keep.
const MAX_PROJECT_MB = Math.round(MAX_PROJECT_FILE_BYTES / (1024 * 1024));
const MAX_ATTACHMENT_STORAGE_MB = Math.round(MAX_ATTACHMENT_STORAGE_PER_USER / (1024 * 1024));

export const metadata: Metadata = pageMetadata({
  title: "Privacy policy",
  description:
    "How PromptPrinter processes your personal data: your account, your input, AI processing and your rights.",
  path: "/privacy",
});

export default function DatenschutzPage() {
  return (
    <LegalShell
      badge="Legal"
      title="Privacy policy"
      intro="We only process the data needed to run PromptPrinter, and we disclose who it is passed on to."
      updated={LEGAL.lastUpdated}
    >
      <h2>1. Controller</h2>
      <p>
        The controller responsible for processing your personal data within the meaning of the
        Swiss Federal Act on Data Protection (FADP) and (where applicable) the EU General Data
        Protection Regulation (GDPR) is:
      </p>
      <p>
        <strong>{LEGAL.operator}</strong>
        <br />
        {LEGAL.street}
        <br />
        {LEGAL.postalCity}, {LEGAL.country}
        <br />
        Email: <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>
      </p>

      <h2>2. What data we process</h2>
      <h3>Account data</h3>
      <p>
        When you sign up with your email, we collect your <strong>email address</strong> and a{" "}
        <strong>password</strong>. The password is stored only in encrypted (hashed) form by our
        authentication service; we never see it in plain text.
      </p>
      <p>
        With your account, we also store <strong>when you consented</strong> to your messages being
        sent to Z.ai, and to which version of the notice (see section 5). You can view and withdraw
        your consent in the settings.
      </p>
      <p>
        We send you system emails, such as the link to reset your password or the confirmation of a
        new or changed email address, through an email service (see section 4). For this, it
        receives your email address and the content of the message.
      </p>
      <p>
        If you sign in with <strong>Google</strong> or <strong>GitHub</strong> instead, we hold no
        password for you. We then receive from that provider your email address, your name or
        username, the address of your profile picture and an identifier of your account with that
        provider. Our authentication service stores this information together with your account; we
        do not display the profile picture.
      </p>
      <p>
        As your <strong>display name</strong>, we use the name from Google or GitHub or, if there is
        none, the part of your email address before the @. You can change it in the settings.
      </p>
      <h3>Content data</h3>
      <p>
        We process what you enter and store in the service: <strong>chat messages</strong> (your
        input and the model&apos;s replies), <strong>projects</strong> with their name, instructions
        and context, <strong>saved prompts</strong> and <strong>files</strong> you attach to a
        project (text, code and configuration files as well as images such as screenshots, at most{" "}
        {MAX_FILES_PER_PROJECT} files and {MAX_PROJECT_MB} MB per project). This content is stored
        in your workspace so that you can open it again.
      </p>
      <h3>Shared prompts (optional)</h3>
      <p>
        You can <strong>share a saved prompt by link</strong>. For this, we store a random,
        unguessable link code with it, your account identifier and the time you shared it.{" "}
        <strong>Anyone who knows the link</strong> can read the prompt&apos;s title and text there,
        even without an account; your name, your email address and the rest of your content do not
        appear there. If you change the text, the link shows the new version. The page is marked so
        that search engines should not include it. Before you share, we point out keys and personal
        details that we recognise in the text.
      </p>
      <p>
        If you revoke the share or delete the prompt or your account, we delete the link code and the
        link leads nowhere. We cannot retrieve what others have read, copied or passed on before
        then. We limit how often the link can be opened per IP address of the person opening it (see
        “Usage and log data”).
      </p>
      <h3>Chat attachments (optional)</h3>
      <p>
        You can attach <strong>photos and files</strong> to a chat message (images such as
        screenshots as well as text, code and configuration files, at most{" "}
        {MAX_ATTACHMENTS_PER_MESSAGE} per message). Your browser scales photos down before sending
        them. We store them, together with the file name, in private file storage that only your
        account can access, and show them to you again in the chat via short-lived addresses. In
        total, an account can use at most {MAX_ATTACHMENT_STORAGE_MB} MB for attachments.
      </p>
      <p>
        So that the model can take them into account, they go to the model provider when it replies
        (section 4). This also applies to later replies in the same chat as long as the message is
        in the history: limited to the most recent attachments, with text files shortened to their
        beginning. We do not search attachments or use them for any other purpose. If you delete the
        chat, the project or your account, the files are deleted from storage as well.
      </p>
      <h3>Project memory (optional)</h3>
      <p>
        If you start the analysis for a project&apos;s <strong>project memory</strong>, we analyse
        the attached files and screenshots and, if you give one, a{" "}
        <strong>public GitHub repository</strong>. For this, our server fetches the publicly
        available details and individual files of that repository from GitHub; GitHub only learns
        the owner and repository name, not who you are. The content goes to the model provider for
        analysis (section 4). We only store the result, meaning a short summary of your
        project&apos;s technology, structure and conventions, the repository&apos;s address and the
        names of the sources analysed, not their content.
      </p>
      <h3>Voice mode (microphone, optional)</h3>
      <p>
        If you use the optional <strong>voice mode</strong> in the chat, you use a feature of your
        browser to access your <strong>microphone</strong> so that you can dictate a message instead
        of typing it. The speech recognition itself does not run on our servers but through your
        browser; see section 4. All we receive is the resulting <strong>text</strong>, just as with
        a typed message. Voice mode is entirely optional and needs your explicit permission to use
        the microphone; without it, the chat works as usual via the keyboard.
      </p>
      <p>
        Before you use it for the first time, we ask whether you agree to your browser sending the
        recording to the speech recognition provider (section 4). Your browser remembers your
        consent, not us (entry <code>pp-voice-consent</code>, see the{" "}
        <a href="/cookies">cookie policy</a>). You can withdraw it at any time in voice mode or
        delete the entry in your browser.
      </p>
      <h3>Your own API keys (optional)</h3>
      <p>
        If you add <strong>your own access to a model provider</strong> in the settings, we store
        this key <strong>encrypted</strong> (AES-256-GCM) with a key that is kept on the server
        outside the database. It is used solely to carry out your requests with your provider and is
        never displayed in plain text. You can remove it again at any time.
      </p>
      <h3>Contact form</h3>
      <p>
        If you write to us using the form on the <a href="/contact">contact page</a>, we process your{" "}
        <strong>email address</strong>, your message, the topic you chose and, if you give it, your
        name. The message is sent to us by email (delivered via Resend, see section 4); we do not
        store it in our database. The page runs Cloudflare&apos;s human verification, which
        transmits your IP address, and we count messages per IP address to limit abuse. If you use
        the form to report illegal content (topic “Report illegal content”), we also send an
        acknowledgement of receipt to your address, without repeating your message in it. You can
        also write to us directly by email.
      </p>
      <h3>Usage and log data</h3>
      <p>
        To protect against abuse and to limit requests (rate limiting), we process your{" "}
        <strong>IP address</strong> and technical timestamps. When you sign in, sign up or reset
        your password, your IP address is also sent to Cloudflare&apos;s captcha service to fend off
        automated access (see section 4). We keep server-side error and operating logs in which
        login details and keys are automatically masked. This data serves solely to run the service
        securely and is not used for profiling.
      </p>
      <h3>Security log</h3>
      <p>
        We keep a longer record of certain security-relevant events: saving, switching and removing
        your own API keys, giving and withdrawing consent for Z.ai, approving and signing out
        terminals, turning the second factor on and off, and deleting the account. We store the type
        and time of the event, your account identifier and brief technical details such as the
        provider&apos;s name, never your email address, a key or any content.
      </p>
      <h3>Terminal sign-in (optional)</h3>
      <p>
        If you sign in a terminal, we show you, so that you can check it, which IP address,
        approximate location and program the request came from. We delete this information no later
        than one day after the request expires. We keep signed-in terminals on record with the device
        name the terminal reports and the times of sign-in and last use until you sign them out, for
        at most 30 days.
      </p>
      <h3>Second factor (optional)</h3>
      <p>
        If you set one up, our sign-in service (Supabase, section 4) stores the key for your
        authenticator app. We store your recovery codes only as a hash.
      </p>
      <h3>Measuring loading speed</h3>
      <p>
        So that we can see how quickly PromptPrinter loads for you and where it gets stuck, we use{" "}
        <strong>Vercel Speed Insights</strong> to measure how long pages take to load (the so-called
        Web Vitals). For this, your browser reports measurements to Vercel on every page view. Stored
        with each measurement are: the page visited, the network speed, browser, device type and
        operating system, the country, the type of measurement together with the page element
        concerned, the version of the measuring library and the time it was received. Addresses
        containing an identifier, such as those of a single chat, project or shared prompt, are
        reduced to a pattern before sending, and anything after a question mark or hash sign in the
        address is not sent at all. According to Vercel, the measurements are not linked to any
        individual person or IP address and do not make it possible to follow a visit across several
        pages. No cookies are set for this and no data is stored in your browser.
      </p>
      <h3>Cookies</h3>
      <p>
        We only use <strong>strictly necessary cookies</strong>: sign-in cookies from our
        authentication service (prefix <code>sb-</code>), which keep you signed in, two cookies for
        the sidebar (<code>pp-sidebar</code>, <code>pp-sidebar-width</code>), which contain no
        personal data, and one that remembers the language you have chosen for the app{" "}
        (<code>pp-locale</code>) and contains only a language code. Your theme setting (light/dark)
        and your consent to voice mode are kept in your browser&apos;s local storage and are not
        sent to us.{" "}
        <strong>No tracking, analytics or advertising cookies</strong> are used, and we do not use
        any third-party tracking; the measurement of loading speed described above works without
        cookies. Because all the cookies we use are strictly necessary, no consent is required for
        them, which is why there is deliberately no cookie banner. You will find each entry with its
        purpose and storage period, and how to refuse cookies, in the{" "}
        <a href="/cookies">cookie policy</a>.
      </p>

      <h2>3. Purposes and legal bases</h2>
      <ul>
        <li>
          <strong>Providing the service</strong> (account, creating and storing projects, AI
          generation, sharing saved prompts by link), to perform the contract of use (Art. 6(1)(b)
          GDPR; Art. 31(1) FADP).
        </li>
        <li>
          <strong>Security and protection against abuse</strong> (rate limiting, captcha on the
          sign-in forms, logs), based on our legitimate interest in stable and secure operation and
          in protection against automated attacks (Art. 6(1)(f) GDPR; Art. 31(1) FADP).
        </li>
        <li>
          <strong>Measuring loading speed</strong> (Vercel Speed Insights), based on our legitimate
          interest in keeping the service fast and detecting performance problems (Art. 6(1)(f)
          GDPR; Art. 31(1) FADP).
        </li>
        <li>
          <strong>Answering your enquiries</strong> via the contact form or by email, based on our
          legitimate interest in replying to you and, where it concerns your account or the
          contract, to perform it (Art. 6(1)(b) and (f) GDPR; Art. 31(1) FADP).
        </li>
        <li>
          <strong>AI processing of your input</strong> to generate the replies in the chat and, if
          you start it, for the project memory analysis, to perform the contract of use and, insofar
          as your input goes to Z.ai, based on your consent (section 5).
        </li>
      </ul>
      <p>
        For an account, we need an email address or sign-in through Google or GitHub; without it,
        we cannot provide the service. All other information is voluntary.
      </p>
      <p>
        We do not make any automated individual decisions that have legal effects on you or
        significantly affect you, and we do not carry out profiling. The AI generates text
        suggestions for you; it does not decide anything about you.
      </p>

      <h2>4. Services used and processors</h2>
      <p>
        We use carefully selected service providers that process data on our behalf, in each case on
        the basis of the data processing agreements these providers make available:
      </p>
      <ul>
        <li>
          <strong>Supabase</strong> (Supabase Pte. Ltd., Singapore): authentication, database and
          file storage for your account and content data, including uploaded project files and chat
          attachments. Data region: {LEGAL.dataRegion}. Under Supabase&apos;s terms, processing may
          also take place wherever Supabase or its subprocessors operate facilities.
        </li>
        <li>
          <strong>Resend</strong> (Plus Five Five, Inc., USA): sending the system emails, namely the
          link to reset your password and, when they are triggered, the emails to confirm or change
          your email address, as well as delivering messages from the contact form to us. For this,
          your <strong>email address</strong> and the content of the message in question (link,
          time) are transmitted to the provider. The region set for our sender address is Ireland;
          under the data processing agreement, processing may nevertheless take place mainly in the
          USA. Resend states that it is certified under the EU-US Data Privacy Framework; in
          addition, the Standard Contractual Clauses in its data processing agreement apply.
          According to Resend, email content is kept for 30 days.
        </li>
        <li>
          <strong>{LEGAL.appHost}</strong>: running and delivering the application. This produces
          server-side access and error logs.
        </li>
        <li>
          <strong>Vercel Speed Insights</strong> (Vercel Inc., USA): measuring loading speed, see
          section 2. The measuring script is served from our own address; the measurements go to
          Vercel.
        </li>
        <li>
          <strong>Cloudflare</strong> (Cloudflare, Inc.): captcha (Turnstile) on the forms for
          signing in, signing up, resetting your password and contacting us. For this, a script from
          Cloudflare is loaded in your browser, and your <strong>IP address</strong> and technical
          characteristics of your browser are transmitted to check whether the request is automated.
        </li>
        <li>
          <strong>Z.ai</strong> (JINGSHENG HENGXING TECHNOLOGY PTE. LTD., Singapore, the
          international platform of the Chinese AI company Zhipu AI): your chat messages and the
          project context in question, attached photos and files, and for the project memory also
          project files, screenshots and repository content, are sent to the Z.ai API to generate the
          reply. According to Z.ai, they are usually processed in <strong>Singapore</strong>. We
          cannot rule out processing by group companies in <strong>China</strong>. Under Z.ai&apos;s
          data processing agreement, Z.ai does not store the content of API requests on its servers
          but processes it in real time.
        </li>
        <li>
          <strong>Upstash</strong> (Upstash Inc., USA): rate limiting and quota counting; for this
          purpose, it processes your IP address or a user identifier. Data region: EU (Frankfurt).
        </li>
      </ul>
      <DatenschutzWeitereEmpfaenger />

      <DatenschutzDrittlaender />

      <h2>6. Storage period</h2>
      <p>
        We store your account and content data for as long as your account exists. If you delete your
        account, your profile, chats including attachments, projects, saved prompts and uploaded
        project files are deleted. The same applies to attachments when you delete a single chat or
        project. We keep a share link until you revoke it or delete the prompt or your account.
        Rate-limiting counters are kept in a cache that expires automatically (depending on the
        purpose, from a few minutes up to 45 days) and are then removed automatically. We keep
        messages from the contact form and emails to us in our mailbox for as long as we need them to
        reply and for any follow-up questions. According to its own statements, the email service
        (section 4) keeps email content, including that of the contact form, for 30 days. Server and
        error logs of our hosting provider and the loading speed measurements are deleted according
        to its retention periods. This is subject to any statutory retention obligations. Voice
        recordings from voice mode do not pass through our servers and are not stored by us (section
        4); how long your browser&apos;s provider processes them is governed by its own terms. We
        automatically delete the security log after 180 days, even if you delete your account before
        then.
      </p>

      <h2>7. Your rights</h2>
      <p>Within the scope of applicable law, you have the following rights:</p>
      <ul>
        <li>access to the personal data processed about you;</li>
        <li>rectification of inaccurate data;</li>
        <li>erasure of your data;</li>
        <li>restriction of processing and objection;</li>
        <li>data portability (receiving your data in a common format).</li>
      </ul>
      <p>
        To exercise these rights, a message to <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>{" "}
        is enough. You can download a copy of your account data yourself at any time in Settings
        under “Your data”: one JSON file with your projects, chats, saved prompts and more. Uploaded
        files and images appear by name only, and your API keys are not included. We handle
        everything else manually, including access requests, rectification and anything the file
        does not contain. We reply as quickly as possible, at the latest within 30 days. You can
        also delete your account yourself at any time; see section 8. You also have the right to
        lodge a complaint with a supervisory authority: in Switzerland
        with the Federal Data Protection and Information Commissioner (FDPIC), in the EU with the
        data protection authority responsible for you.
      </p>

      <h2>8. Deleting your account and data</h2>
      <p>
        You can delete your account yourself at any time, directly in the app under{" "}
        <strong>Settings</strong>. This irreversibly removes your profile, your chats and messages,
        your projects including uploaded files and project memory, all attachments in your chats,
        your saved prompts including their share links, and any API keys you have added. The
        deletion happens immediately, not after a waiting period. The exception is the security log
        (section 2): its entries contain only your former account identifier and are deleted
        automatically after 180 days at the latest.
      </p>

      <h2>9. Contact</h2>
      <p>
        If you have questions about data protection, you can reach us at{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.
      </p>
    </LegalShell>
  );
}
