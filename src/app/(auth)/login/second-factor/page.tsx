import { SecondFactorExperience } from "@/features/auth/components/second-factor-experience";

export const metadata = {
  title: "Second factor",
  alternates: { canonical: "/login/second-factor" },
  robots: { index: false, follow: false },
};

// No Suspense and no `useSearchParams`: the form already stands in the static HTML (features/auth/lib/location-search.ts).
export default function SecondFactorPage() {
  return <SecondFactorExperience />;
}
