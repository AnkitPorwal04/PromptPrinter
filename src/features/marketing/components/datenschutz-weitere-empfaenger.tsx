// Item 4 of the privacy policy, part 2: the recipients that don't act on our behalf or that someone chooses themselves (speech
// recognition in the browser, sign-in with Google and GitHub, own API key), with the sentence on advertising and training. Its own
// file so the page stays under the 400-line limit (tests/guards/file-size.test.ts).
export function DatenschutzWeitereEmpfaenger() {
  return (
    <>
      <p>
        <strong>Speech recognition in voice mode (section 2):</strong> If you use the dictation
        feature in the chat, it is not us who process your voice recording but your{" "}
        <strong>browser</strong>, through a feature built into it (the “Web Speech API”), whose
        provider and implementation we have no influence over and for which we have not concluded a
        contract of our own. Depending on which browser you use, the recording goes to:
      </p>
      <ul>
        <li>
          <strong>Google Chrome</strong>: <strong>Google</strong> (Google Ireland Ltd. / Google LLC,
          USA);
        </li>
        <li>
          <strong>Microsoft Edge</strong>: <strong>Microsoft</strong> (Microsoft Ireland Operations
          Ltd. / Microsoft Corporation, USA);
        </li>
        <li>
          <strong>Safari</strong>: according to Apple, processed directly on your device for
          supported languages, without being sent to a server;
        </li>
        <li>other or older browsers: depending on their own implementation, some without this feature at all.</li>
      </ul>
      <p>
        This transfer takes place directly between your browser and the provider in question; your
        voice recording never passes through our servers and is not stored by us. Because we do not
        control this processing and have not concluded a data processing agreement with Google or
        Microsoft for this purpose, it is not processing on our behalf but processing by your
        browser&apos;s provider under its own responsibility; its own privacy terms apply. If you
        want to avoid this, use the chat via the keyboard instead of voice mode, or a browser with
        local speech recognition such as Safari.
      </p>
      <p>
        <strong>Sign-in through Google or GitHub (section 2):</strong> If you choose this route, you
        sign in directly with <strong>Google</strong> (Google Ireland Ltd. / Google LLC, USA) or{" "}
        <strong>GitHub</strong> (GitHub, Inc., USA), which then send us the information named in
        section 2. These providers act under their own responsibility, and their privacy terms
        apply. For the project memory, our server also fetches public data from GitHub, without
        sending any information about you.
      </p>
      <p>
        <strong>If you add your own API key</strong>, your input no longer goes to the model
        providers named above but to the provider you chose, depending on your choice for example{" "}
        <strong>Anthropic</strong> (Anthropic PBC, USA), <strong>OpenAI</strong> (OpenAI, L.L.C.,
        USA), <strong>Google</strong> or a compatible endpoint you entered yourself. In this case,
        you determine the recipient, and its privacy terms also apply. We have no influence over
        the processing by this provider.
      </p>
      <p>
        We do not pass on your data for advertising purposes and do not sell it. We do not use your
        content to train AI models.
      </p>
    </>
  );
}
