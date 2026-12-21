import { notFound } from "next/navigation";

// Unknown address under /cli/...: without this catch-all route it would go to the static root 404, which doesn't hydrate under the
// app's nonce policy (proxy.ts), so the page would stay empty when signed in (#149).
export default function UnknownCliPath(): never {
  notFound();
}
