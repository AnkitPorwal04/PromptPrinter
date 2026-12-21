// Very commonly used passwords, for the local check in password.ts.
//
// What this is, and what it isn't: no replacement for the check against leaked passwords (HaveIBeenPwned) that Supabase offers as
// "Leaked Password Protection". That switch belongs to a paid Supabase plan; the project runs on Free, so it is off (Supabase
// advisor: auth_leaked_password_protection). The alternative, querying HaveIBeenPwned ourselves, would have hung a third-party
// service in the sign-in path that would have to be named in the privacy policy. This list is the solution without a third-party
// service: it catches the most obvious cases without a password or a hash leaving the house.
//
// It is SMALL and stays so. A long list in the client bundle costs every visitor bytes for a page they rarely need, and would gain
// little: the hits that count are the patterns (word plus digits, keyboard rows), not the n-th rare password. Whoever wants real
// coverage switches on the Supabase switch.
//
// Two lists, for two reasons:
//
// 1. COMMON_PASSWORDS: whole values that are common by themselves and can't be described as "word plus suffix" (number runs,
//    keyboard paths). Only values from MIN_PASSWORD_LENGTH: anything shorter is rejected by the length rule anyway, an entry would
//    be dead text.
// 2. COMMON_BASE_WORDS: words that count as the core of a password. password.ts strips digits and characters at the edges and
//    resolves leetspeak (p@ssw0rd → password) before looking here. So "Password2024!" falls to the same entry as "password1". Only
//    letters a-z, lower case.
//
// Both forms are checked in password.test.ts (lower case, only allowed characters, no dead entries).

export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  // Zahlenreihen
  "1234567890",
  "0123456789",
  "9876543210",
  "0987654321",
  "12345678901",
  "123456789012",
  "1234567890123",
  "1234567891",
  "12345678910",
  "1234554321",
  "1122334455",
  "112233445566",
  "1111111111",
  "2222222222",
  "0000000000",
  "1212121212",
  "1231231231",
  "123123123123",
  "123456123456",
  "1357924680",
  "0246813579",
  // Tastaturwege
  "qwertyuiop",
  "qwertzuiop",
  "asdfghjkl1",
  "zxcvbnm123",
  "qwerty1234",
  "qwerty12345",
  "qwerty123456",
  "qwertyuiop123",
  "qwertyuiopasdfghjkl",
  "qazwsxedcrfv",
  "1qaz2wsx3edc",
  "1qazxsw23edc",
  "zaq12wsxcde3",
  "1q2w3e4r5t",
  "1q2w3e4r5t6y",
  "q1w2e3r4t5",
  "q1w2e3r4t5y6",
  "asdfasdfasdf",
  "qweasdzxc123",
  // Common phrases that are no base word plus suffix
  "iloveyou123",
  "ichliebedich",
  "letmein123",
  "trustno1234",
  "changeme123",
  "abcd123456",
  "abc1234567",
  "a1b2c3d4e5",
  "123456abcd",
  "1234abcd5678",
  "adminadmin",
  "passwordpassword",
  "passwortpasswort",
]);

export const COMMON_BASE_WORDS: ReadonlySet<string> = new Set([
  // Das Offensichtliche
  "password",
  "passwort",
  "passwd",
  "pass",
  "secret",
  "geheim",
  "changeme",
  "default",
  "admin",
  "administrator",
  "root",
  "login",
  "user",
  "guest",
  "test",
  "testing",
  "demo",
  // Tastatur
  "qwerty",
  "qwertz",
  "qwertyuiop",
  "qwertzuiop",
  "asdfgh",
  "asdfghjkl",
  "zxcvbn",
  "zxcvbnm",
  "abcdef",
  "abcdefg",
  "abcdefgh",
  "abcdefghij",
  // Greeting and feeling
  "welcome",
  "willkommen",
  "hello",
  "hallo",
  "iloveyou",
  "letmein",
  "trustno",
  "whatever",
  "freedom",
  "liebe",
  "schatz",
  // Words and names chosen again and again
  "master",
  "dragon",
  "monkey",
  "shadow",
  "sunshine",
  "sonnenschein",
  "princess",
  "mustang",
  "flower",
  "butterfly",
  "cheese",
  "summer",
  "winter",
  "sommer",
  "football",
  "fussball",
  "baseball",
  "basketball",
  "soccer",
  "superman",
  "batman",
  "spiderman",
  "starwars",
  "pokemon",
  "computer",
  "internet",
  "access",
  "michael",
  "jordan",
  "charlie",
  "jessica",
  "jennifer",
  "ashley",
  "daniel",
  "thomas",
  // The service itself: whoever names their password after the site is guessed first
  "promptprinter",
  "prompt",
  "printer",
]);
