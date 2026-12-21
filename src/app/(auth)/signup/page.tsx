import { SignUpExperience } from "@/features/auth/components/sign-up-experience";

export const metadata = {
  title: "Create account",
  alternates: { canonical: "/signup" },
};

// No Suspense and no `useSearchParams`: the form already stands in the static HTML (features/auth/lib/location-search.ts).
export default function SignupPage() {
  return <SignUpExperience />;
}
