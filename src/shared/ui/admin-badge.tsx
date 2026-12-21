// The "Admin" pill for accounts with `profiles.is_admin`, the same everywhere (account menu, settings, usage). There is no other
// badge: every other account has the same scope, so there is nothing to show. "Admin" stays untranslated in every language, as in
// the dictionary (shared/i18n/messages/de.ts).
export function AdminBadge() {
  return (
    <span className="shrink-0 rounded-full border border-warning/40 bg-warning/15 px-2.5 py-1 text-[12px] font-medium text-warning">
      Admin
    </span>
  );
}
