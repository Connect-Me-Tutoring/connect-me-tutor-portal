const CHAT_ROOM_PATH = /^\/dashboard\/(chats|pairings\/[^/]+\/chat|enrollment\/[^/]+\/chat)(\/|$)/;

/** Whether a sidebar item should be highlighted for the current page. */
export function isNavItemActive(pathname: string, href: string) {
  if (pathname === href) return true;
  // Individual chats live under several paths, so keep their list highlighted while one is open.
  // Tutors and students list theirs under Chats, admins under Conversations.
  return (
    (href === "/dashboard/chats" || href === "/dashboard/admin-conversations") &&
    CHAT_ROOM_PATH.test(pathname)
  );
}
