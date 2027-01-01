const PAIRING_CHAT_PATH = /^\/dashboard\/(pairings|enrollment)\/[^/]+\/chat(\/|$)/;

/** Whether a sidebar item should be highlighted for the current page. */
export function isNavItemActive(pathname: string, href: string) {
  if (pathname === href) return true;

  // Chats live under other paths, so keep the item they're opened from highlighted.
  // Each role's menu has only one of the items that match a given chat.
  const isAdminTeamChat = pathname.startsWith("/dashboard/chats/");
  const isPairingChat = PAIRING_CHAT_PATH.test(pathname);
  switch (href) {
    case "/dashboard/chats": // Tutors and students
      return isAdminTeamChat || isPairingChat;
    case "/dashboard/admin-conversations": // Admins
      return isAdminTeamChat;
    case "/dashboard/enrollments": // Admins
      return isPairingChat;
    default:
      return false;
  }
}
