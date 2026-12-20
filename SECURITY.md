# Security

PromptPrinter is a solo project. If you find a security vulnerability, please report it privately before you
publish it.

## How to report a vulnerability

Send an email to **kasumbajrami7@gmail.com** with the subject "Security vulnerability PromptPrinter", or report it
privately through GitHub: <https://github.com/BajKasum/PromptPrinter/security/advisories/new> (needs a GitHub
account).

Please **no public issue and no public pull request** for a vulnerability as long as it is not fixed.

It helps to include:

- what is affected: the address, the page, the feature or the file in the repository
- how I can reproduce it, step by step
- what someone could achieve with it
- a suggestion for a fix, if you have one

## What to expect

PromptPrinter is built in my spare time. I answer as fast as I can; expect a few days. I can't promise a fixed
deadline. You will hear from me when I have read your report, and again when the vulnerability is fixed. There is no
bug bounty programme and no reward. I will name you if you like.

## What is supported

The current state of `main`, as it runs on [promptprinter.app](https://promptprinter.app). Older states are not
maintained.

## What is in scope

The app at promptprinter.app and the code in this repository.

Out of scope are the services PromptPrinter runs on: Supabase, Vercel, Cloudflare, Upstash and the AI providers.
Please report vulnerabilities there directly to the provider concerned.

## Rules for testing

- Test only with your own account and your own data. Never access other users' data. If you see some by accident,
  don't save or share it, and report it right away.
- No load tests, no denial-of-service attempts, no spam.
- No social engineering and no phishing, against me either.
- Don't send unchecked results from automated scanners. Verify a finding yourself before you report it.
