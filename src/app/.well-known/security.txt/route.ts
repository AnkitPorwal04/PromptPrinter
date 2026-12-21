import { buildSecurityTxt } from "./build-security-txt";

// Static: `Expires` is fixed at build, every deploy pushes it further.
export const dynamic = "force-static";

export function GET() {
  return new Response(buildSecurityTxt(new Date()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
