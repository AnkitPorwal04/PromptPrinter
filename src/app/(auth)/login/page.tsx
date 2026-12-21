import { SignInExperience } from "@/features/auth/components/sign-in-experience";

export const metadata = {
  title: "Sign in",
  alternates: { canonical: "/login" },
};

// No Suspense and no `useSearchParams`: the form already stands in the static HTML (features/auth/lib/location-search.ts).
export default function LoginPage() {
  return <SignInExperience />;
}
