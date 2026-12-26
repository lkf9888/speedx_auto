/**
 * The one staff entry: chebot's sign-in page. Repair workbench, photo booth, GPS and TATO are opened from there.
 * The link leaves this site, so it is a plain anchor; nothing here decides who gets in.
 */
export const CHEBOT_LOGIN_URL = "https://app.speedxauto.co/login";

export function StaffLoginLink({ label, className }: { label: string; className: string }) {
  return (
    <a href={CHEBOT_LOGIN_URL} rel="noopener" className={className}>
      {label}
    </a>
  );
}
