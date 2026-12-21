// Item 5 of the privacy policy, transfers to third countries. Its own file so the page stays under the 400-line limit
// (tests/guards/file-size.test.ts). LEGAL.appHost comes from shared/lib/legal.ts as on the page.
import { LEGAL } from "@/shared/lib/legal";

export function DatenschutzDrittlaender() {
  return (
    <>
      <h2>5. Transfers to third countries</h2>
      <p>
        Some of the services named above process data outside Switzerland and the EEA, namely in the{" "}
        <strong>USA</strong> ({LEGAL.appHost}, Cloudflare, Resend, where applicable the provider you
        chose yourself, Google or GitHub if you sign in through them and, if you use voice mode with
        Chrome or Edge, Google or Microsoft; see section 4) and in <strong>Singapore</strong> (Z.ai,
        possibly also in <strong>China</strong>). With Supabase (contracting party in Singapore) and
        Upstash (provider based in the USA), the data is stored in the EU, in Ireland and Frankfurt
        respectively; where these providers access it from outside, the Standard Contractual
        Clauses in their agreements apply.
      </p>
      <p>
        For transfers to service providers in the USA that act on our behalf, we rely on the
        European Commission&apos;s Standard Contractual Clauses in their data processing agreements
        and, where the provider in question is certified accordingly, additionally on the EU-US or
        Swiss-US Data Privacy Framework. Providers acting under their own responsibility (section 4)
        determine the basis of their transfers themselves. The European Commission&apos;s Standard
        Contractual Clauses also apply to Supabase, in its data processing agreement, where they are
        adapted for transfers from Switzerland.
      </p>
      <p>
        For Singapore and China, there is neither an adequacy decision by the European Commission
        nor recognition by the Swiss Federal Council. In its data processing agreement for API
        customers, Z.ai undertakes to process data only on our instructions and, according to its
        own statements, to transfer data abroad only on the basis of legally recognised mechanisms.
        We nevertheless cannot fully guarantee an equivalent level of data protection for these
        countries. That is why, before your messages go to Z.ai for the first time, we ask for your{" "}
        <strong>explicit consent</strong> (Art. 49(1)(a) GDPR; Art. 17(1)(a) FADP), and the server
        checks it with every request; this also applies to the analysis for the project memory. You
        can withdraw it at any time in the settings; after that, Finn only replies using your own
        API key. If you want to avoid this, you can add your own API key from a provider of your
        choice in the settings; your input then no longer goes to Z.ai.
      </p>
    </>
  );
}
