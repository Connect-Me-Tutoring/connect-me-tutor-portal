import { describe, expect, it } from "vitest";

import { isNavItemActive } from "./dashboard-navigation";

describe("isNavItemActive", () => {
  it.each([
    "/dashboard/chats",
    "/dashboard/chats/c1",
    "/dashboard/pairings/p1/chat",
    "/dashboard/enrollment/e1/chat",
  ])("highlights Chats on %s", (pathname) => {
    expect(isNavItemActive(pathname, "/dashboard/chats")).toBe(true);
    expect(isNavItemActive(pathname, "/dashboard/pairings")).toBe(false);
  });

  it("highlights the page an admin opened the chat from", () => {
    const active = (pathname: string) =>
      ["/dashboard/enrollments", "/dashboard/admin-conversations"].filter((href) =>
        isNavItemActive(pathname, href),
      );
    expect(active("/dashboard/enrollment/e1/chat")).toEqual(["/dashboard/enrollments"]);
    expect(active("/dashboard/pairings/p1/chat")).toEqual(["/dashboard/enrollments"]);
    expect(active("/dashboard/chats/c1")).toEqual(["/dashboard/admin-conversations"]);
  });

  it("only matches other items exactly", () => {
    expect(isNavItemActive("/dashboard/pairings", "/dashboard/pairings")).toBe(true);
    expect(isNavItemActive("/dashboard/pairings", "/dashboard/chats")).toBe(false);
    expect(isNavItemActive("/dashboard/profile", "/dashboard")).toBe(false);
  });
});
