"use client"; // This needs to be at the top to declare a client component

import React, { use, useEffect, useState, type ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { logoutUser } from "@/lib/actions/user/client.actions";
import { Skeleton } from "@/components/ui/skeleton";
import { useProfile } from "@/lib/contexts/profileContext";
import {
  Repeat,
  Search,
  LogOut,
  Calendar,
  CalendarRange,
  Bell,
  Home,
  CirclePlus,
  Settings,
  Compass,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon, // Added this icon for reopening sidebar,
  Users,
  TrendingUp,
  Bookmark,
  LayoutDashboardIcon,
  Layers,
  User,
  Clock,
  ChevronLeft,
  UserIcon,
  BookOpenText,
  CircleUserRound,
  Mail,
  MessageCircleIcon,
  ListOrdered,
  BellIcon,
  BellPlus,
  Book,
  ChartColumn,
  Database,
  FileSpreadsheet,
  FileText,
  Sparkles,
  GraduationCap,
  Ticket,
  LifeBuoy,
  ChevronDown,
  MoreHorizontal,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import Logo from "@/components/ui/logo";

import { cn } from "@/lib/utils";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider, // Import TooltipProvider
} from "@/components/ui/tooltip";
import { toast, Toaster } from "react-hot-toast";
import { Profile } from "@/types";
import { getUserProfiles, switchProfile } from "@/lib/actions/profile/server.actions";
import { isNavItemActive } from "@/lib/dashboard-navigation";
import { isTutorNavigationRestricted } from "@/lib/orientation/navigation";
import ReportIssueDialog from "@/components/dashboard/ReportIssueDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export default function DashboardLayout({
  children,
  orientationEnabled,
  profile,
  userProfilesPromise,
}: {
  children: React.ReactNode;
  orientationEnabled: boolean;
  profile: Profile | null;
  userProfilesPromise: Promise<Partial<Profile>[]>;
}) {
  // const [role, setRole] = useState<string | null>(null);
  const userProfiles: Partial<Profile>[] = use(userProfilesPromise) || [];

  const [loading, setLoading] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [reportIssueOpen, setReportIssueOpen] = useState(false);
  // const [profile, setProfile] = useState<{
  //   firstName: string;
  //   lastName: string;
  // } | null>(null); // For displaying profile data

  // const [userProfiles, setUserProfiles] = useState<Partial<Profile>[]>([]);
  const router = useRouter();
  const pathname = usePathname();
  const isSettingsPage = pathname === "/dashboard/settings";
  const orientationNavigationRestricted = isTutorNavigationRestricted(orientationEnabled, profile);
  // Profile and Settings stay locked until a new tutor finishes orientation.
  const showAccountPages = !!profile && !orientationNavigationRestricted;

  useEffect(() => {
    if (!profile && !isSettingsPage) {
      router.replace("/dashboard/settings?completeProfile=1");
    }
  }, [isSettingsPage, profile, router]);

  type SidebarItem = { title: string; href: string; icon: React.ReactNode };
  type SidebarGroup = { title?: string; items: SidebarItem[] };

  const dashboardItem: SidebarItem = {
    title: "Dashboard",
    href: "/dashboard",
    icon: <LayoutDashboardIcon className="h-5 w-5" />,
  };
  const chatsItem: SidebarItem = {
    title: "Chats",
    href: "/dashboard/chats",
    icon: <MessageCircleIcon className="h-5 w-5" />,
  };
  const orientationItem: SidebarItem = {
    title: "Orientation",
    href: "/orientation",
    icon: <GraduationCap className="h-5 w-5" />,
  };
  const manualItem: SidebarItem = {
    title: "Tutor Portal Manual",
    href: "/dashboard/manual",
    icon: <Book className="h-5 w-5" />,
  };

  const studentSidebarGroups: SidebarGroup[] = [
    {
      items: [
        dashboardItem,
        {
          title: "My Tutor",
          href: "/dashboard/my-tutor",
          icon: <CircleUserRound className="h-5 w-5" />,
        },
        // {
        //   title: "Find a Tutor",
        //   href: "/dashboard/pairings",
        //   icon: <Search className="h-5 w-5" />,
        // },
        chatsItem,
        // {
        //   title: "Announcements",
        //   href: "/dashboard/announcements",
        //   icon: <BellPlus className="h-5 w-5" />,
        // },
      ],
    },
  ];

  const tutorSidebarGroups: SidebarGroup[] = orientationNavigationRestricted
    ? [{ items: [orientationItem] }]
    : [
        {
          items: [
            dashboardItem,
            chatsItem,
            // {
            //   title: "Announcements",
            //   href: "/dashboard/announcements",
            //   icon: <BellPlus className="h-5 w-5" />,
            // },
            {
              title: "My Hours",
              href: "/dashboard/my-stats",
              icon: <TrendingUp className="h-5 w-5" />,
            },
          ],
        },
        {
          title: "Teaching",
          items: [
            {
              title: "My Students",
              href: "/dashboard/my-students",
              icon: <Users className="h-5 w-5" />,
            },
            {
              title: "Weekly Schedule",
              href: "/dashboard/my-enrollments",
              icon: <Calendar className="h-5 w-5" />,
            },
            {
              title: "Find a Student",
              href: "/dashboard/pairings",
              icon: <Search className="h-5 w-5" />,
            },
          ],
        },
        {
          title: "Library",
          items: [
            {
              title: "Resources",
              href: "/dashboard/resources",
              icon: <Layers className="h-5 w-5" />,
            },
            {
              title: "Worksheets",
              href: "/dashboard/worksheets",
              icon: <FileText className="h-5 w-5" />,
            },
            // {
            //   title: "AI Chatbot",
            //   href: "/dashboard/ai-chatbot",
            //   icon: <Sparkles className="h-5 w-5" />,
            // },
            { ...manualItem, title: "Manual" },
            ...(orientationEnabled ? [orientationItem] : []),
          ],
        },
      ];
  const accountItems = [
    {
      title: "Profile",
      href: "/dashboard/profile",
      icon: <User className="h-5 w-5" />,
      menuIcon: <User className="mr-2 h-4 w-4" />,
    },
    {
      title: "Settings",
      href: "/dashboard/settings",
      icon: <Settings className="h-5 w-5" />,
      menuIcon: <Settings className="mr-2 h-4 w-4" />,
    },
  ];
  const canSwitchProfile = !!profile && userProfiles.length > 1;
  // Someone can be both a tutor and a student under the same name.
  const profileLabel = (p: Partial<Profile>) =>
    [`${p.firstName} ${p.lastName}`, p.role].filter(Boolean).join(" · ");

  const memberSidebarGroups =
    profile?.role === "Student" ? studentSidebarGroups : tutorSidebarGroups;

  const adminSidebarGroups: { title: string; items: SidebarItem[] }[] = [
    {
      title: "Scheduling",
      items: [
        { title: "Schedule", href: "/dashboard/schedule", icon: <Calendar className="h-5 w-5" /> },
        {
          title: "Enrollments",
          href: "/dashboard/enrollments",
          icon: <BookOpenText className="h-5 w-5" />,
        },
        {
          title: "Meeting Schedule",
          href: "/dashboard/hq-schedule",
          icon: <CalendarRange className="h-5 w-5" />,
        },
        {
          title: "Hours Manager",
          href: "/dashboard/hours-manager",
          icon: <Clock className="h-5 w-5" />,
        },
      ],
    },
    {
      title: "People",
      items: [
        { title: "All Tutors", href: "/dashboard/all-tutors", icon: <Users className="h-5 w-5" /> },
        ...(orientationEnabled
          ? [
              {
                title: "Tutor Orientation",
                href: "/orientation",
                icon: <GraduationCap className="h-5 w-5" />,
              },
            ]
          : []),
        {
          title: "All Students",
          href: "/dashboard/all-students",
          icon: <Users className="h-5 w-5" />,
        },
        {
          title: "Pairing Queue",
          href: "/dashboard/pairing-que",
          icon: <ListOrdered className="h-5 w-5" />,
        },
      ],
    },
    {
      title: "Communication",
      items: [
        {
          title: "Email Manager",
          href: "/dashboard/email-manager",
          icon: <Mail className="h-5 w-5" />,
        },
        {
          title: "Announcements",
          href: "/dashboard/announcements",
          icon: <BellPlus className="h-5 w-5" />,
        },
        {
          title: "Conversations",
          href: "/dashboard/admin-conversations",
          icon: <Book className="h-5 w-5" />,
        },
        { title: "Tickets", href: "/dashboard/tickets", icon: <Ticket className="h-5 w-5" /> },
        {
          title: "Transcripts",
          href: "/dashboard/transcripts",
          icon: <BookOpenText className="h-5 w-5" />,
        },
      ],
    },
    {
      title: "Insights",
      items: [
        {
          title: "Analytics",
          href: "/dashboard/data-analytics",
          icon: <ChartColumn className="h-5 w-5" />,
        },
        {
          title: "Data Portal",
          href: "/dashboard/data-portal",
          icon: <Database className="h-5 w-5" />,
        },
      ],
    },
  ];

  const [isOpen, setIsOpen] = useState(true);
  const toggleSidebar = () => setIsOpen(!isOpen);

  // A group starts expanded when it contains the current page; after that the
  // admin's own toggles win.
  const activeAdminGroup = adminSidebarGroups.find((group) =>
    group.items.some((item) => isNavItemActive(pathname, item.href)),
  )?.title;
  const [openAdminGroups, setOpenAdminGroups] = useState<Record<string, boolean>>({});
  const isAdminGroupOpen = (title: string) => openAdminGroups[title] ?? title === activeAdminGroup;
  const toggleAdminGroup = (title: string) =>
    setOpenAdminGroups((current) => ({ ...current, [title]: !isAdminGroupOpen(title) }));

  const renderMobileNavItem = (item: SidebarItem) => (
    <Link
      key={item.href}
      href={item.href}
      onClick={() => setMobileOpen(false)}
      className={cn(
        "flex items-center gap-3 p-2 rounded-md hover:bg-muted",
        isNavItemActive(pathname, item.href) && "bg-blue-400/10 text-blue-500",
      )}
    >
      {item.icon}
      <span>{item.title}</span>
    </Link>
  );

  const renderNavItem = (item: SidebarItem) => (
    <Tooltip key={item.href}>
      <TooltipTrigger asChild>
        <Button
          asChild
          variant="ghost"
          className={cn(
            "w-full justify-start",
            isNavItemActive(pathname, item.href)
              ? "bg-blue-400/10 text-blue-500"
              : "text-primary-dark hover:bg-muted hover:text-foreground",
            !isOpen && "justify-center px-2",
          )}
        >
          <Link href={item.href}>
            {item.icon}
            {isOpen && <span className="ml-3">{item.title}</span>}
          </Link>
        </Button>
      </TooltipTrigger>
      {!isOpen && (
        <TooltipContent side="right">
          <p>{item.title}</p>
        </TooltipContent>
      )}
    </Tooltip>
  );

  /** Plain headings for tutors and students, whose menus are short enough not to need collapsing. */
  const renderMemberGroup = (group: SidebarGroup, renderItem: (item: SidebarItem) => ReactNode) => (
    <div
      key={group.title ?? "main"}
      className={cn("space-y-1", group.title && (isOpen || mobileOpen ? "pt-3" : "border-t pt-1"))}
    >
      {group.title && (isOpen || mobileOpen) && (
        <p className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {group.title}
        </p>
      )}
      {group.items.map(renderItem)}
    </div>
  );

  const handleLogout = async () => {
    await logoutUser();
    toast.success("Successfully logging out");
    window.location.href = "/";
  };

  const handleSwitchProfile = async (newProfileId: string) => {
    if (!newProfileId || newProfileId === profile?.id) return;
    try {
      if (profile) {
        await Promise.all([switchProfile(profile?.userId, newProfileId)]);
        router.refresh();
        toast.success("Switched Profile");
      }
    } catch (error) {
      toast.error("Unable to switch profiles");
      console.error(error);
    }
  };

  if (loading) {
    return (
      <section className="grid grid-cols-[1fr_4fr] gap-10 m-10">
        <Skeleton className="h-[800px] w-full rounded-lg" />
        <Skeleton className="h-[800px] w-full rounded-lg" />
      </section>
    );
  }

  if (!profile && !isSettingsPage) {
    return null;
  }

  // Layout with Sidebar and Navbar
  return (
    <div className="flex h-screen ">
      <TooltipProvider>
        {" "}
        {/* Wrap with TooltipProvider */}
        {/* Sidebar container */}
        <aside
          className={cn(
            "hidden sm:flex flex-col h-full bg-card z-30 transition-all duration-300 ease-in-out",
            isOpen ? "w-56" : "w-16",
          )}
        >
          <div className="flex flex-col h-full relative">
            {/* Logo */}
            <div className="h-16 p-4 flex items-center">
              <Link
                href={orientationNavigationRestricted ? "/orientation" : "/dashboard"}
                className="flex items-center px-1 text-sm font-medium rounded-md transition-colors"
              >
                <div className="text-white p-1 rounded">
                  {/* <Compass size={18} /> */}
                  <Image alt="logo" height="30" width="30" src="/logo.png" />
                </div>
                {isOpen && <span className="font-bold text-lg ml-2">Connect Me</span>}
              </Link>
            </div>
            {/* Close button (shown when sidebar is open) */}
            {isOpen && (
              <Button
                onClick={toggleSidebar}
                variant="ghost"
                size="icon"
                aria-label="Collapse menu"
                className="absolute top-3 right-3"
              >
                <PanelLeftCloseIcon className="h-4 w-4" />
              </Button>
            )}
            {!isOpen && (
              <Button
                onClick={toggleSidebar}
                variant="ghost"
                size="icon"
                aria-label="Expand menu"
                className="mx-auto mb-1 shrink-0"
              >
                <PanelLeftOpenIcon className="h-4 w-4" />
              </Button>
            )}

            {/* Navigation */}
            {profile ? (
              <nav className="flex-grow space-y-1 px-3 overflow-y-auto">
                {profile.role !== "Admin" &&
                  memberSidebarGroups.map((group) => renderMemberGroup(group, renderNavItem))}

                {/* Admin Role Navigation */}
                {profile.role === "Admin" && (
                  <>
                    {renderNavItem(dashboardItem)}
                    {adminSidebarGroups.map((group) =>
                      isOpen ? (
                        <div key={group.title} className="pt-2">
                          <button
                            type="button"
                            onClick={() => toggleAdminGroup(group.title)}
                            aria-expanded={isAdminGroupOpen(group.title)}
                            className="flex w-full items-center justify-between rounded-md px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
                          >
                            {group.title}
                            <ChevronDown
                              className={cn(
                                "h-4 w-4 transition-transform",
                                !isAdminGroupOpen(group.title) && "-rotate-90",
                              )}
                            />
                          </button>
                          {isAdminGroupOpen(group.title) && (
                            <div className="mt-1 space-y-1">{group.items.map(renderNavItem)}</div>
                          )}
                        </div>
                      ) : (
                        <div key={group.title} className="space-y-1 border-t pt-1">
                          {group.items.map(renderNavItem)}
                        </div>
                      ),
                    )}
                  </>
                )}
              </nav>
            ) : (
              <div className="flex-grow" />
            )}

            {/* Account menu: account pages, profile switcher, then help, then Logout */}
            <div className="px-3 mb-2 border-t pt-2">
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className={cn(
                      "w-full h-auto py-2 justify-start",
                      !isOpen && "justify-center px-2",
                    )}
                    aria-label="Account menu"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-400/10 text-sm font-semibold text-blue-500">
                      {profile?.firstName?.[0]?.toUpperCase() ?? <User className="h-4 w-4" />}
                    </span>
                    {isOpen && (
                      <>
                        <span className="ml-3 flex min-w-0 flex-1 flex-col text-left">
                          <span
                            className="truncate text-sm font-medium"
                            title={profile ? `${profile.firstName} ${profile.lastName}` : undefined}
                          >
                            {profile ? `${profile.firstName} ${profile.lastName}` : "Account"}
                          </span>
                          {profile && (
                            <span className="truncate text-xs text-muted-foreground">
                              {profile.role}
                            </span>
                          )}
                        </span>
                        <MoreHorizontal className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
                      </>
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side={isOpen ? "top" : "right"} align="start" className="w-56">
                  {showAccountPages &&
                    accountItems.map((item) => (
                      <DropdownMenuItem key={item.href} asChild>
                        <Link href={item.href}>
                          {item.menuIcon}
                          {item.title}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  {canSwitchProfile && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <Repeat className="mr-2 h-4 w-4" />
                        Switch profile
                      </DropdownMenuSubTrigger>
                      <DropdownMenuPortal>
                        <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">
                          <DropdownMenuRadioGroup
                            value={profile?.id}
                            onValueChange={handleSwitchProfile}
                          >
                            {userProfiles.map((p) => (
                              <DropdownMenuRadioItem key={p.id} value={p.id ?? ""}>
                                {profileLabel(p)}
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuSubContent>
                      </DropdownMenuPortal>
                    </DropdownMenuSub>
                  )}
                  {(showAccountPages || canSwitchProfile) && <DropdownMenuSeparator />}
                  {profile?.role === "Admin" && (
                    <DropdownMenuItem asChild>
                      <Link href={manualItem.href}>
                        <Book className="mr-2 h-4 w-4" />
                        {manualItem.title}
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => setReportIssueOpen(true)}>
                    <LifeBuoy className="mr-2 h-4 w-4" />
                    Get Help
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={handleLogout}>
                    <LogOut className="mr-2 h-4 w-4" />
                    Logout
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </aside>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex sm:hidden">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />

            <div className="relative w-64 bg-card h-full p-6 z-50 overflow-y-auto">
              <Button
                onClick={() => setMobileOpen(false)}
                variant="ghost"
                size="icon"
                aria-label="Close menu"
                className="mb-4"
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>

              <nav className="space-y-2">
                {profile &&
                  (profile.role === "Admin"
                    ? [
                        renderMobileNavItem(dashboardItem),
                        ...adminSidebarGroups.map((group) => (
                          <div key={group.title} className="space-y-2 pt-2">
                            <p className="px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              {group.title}
                            </p>
                            {group.items.map(renderMobileNavItem)}
                          </div>
                        )),
                      ]
                    : memberSidebarGroups.map((group) =>
                        renderMemberGroup(group, renderMobileNavItem),
                      ))}
                <div className="border-t px-2 pt-4">
                  <p className="truncate text-sm font-medium">
                    {profile ? `${profile.firstName} ${profile.lastName}` : "Account"}
                  </p>
                  {profile && <p className="text-xs text-muted-foreground">{profile.role}</p>}
                </div>
                {showAccountPages && accountItems.map(renderMobileNavItem)}
                {canSwitchProfile && (
                  <div role="group" aria-label="Switch profile">
                    <p className="flex items-center gap-3 p-2">
                      <Repeat className="h-5 w-5" />
                      <span>Switch profile</span>
                    </p>
                    {userProfiles
                      .filter((p) => p.id !== profile?.id)
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setMobileOpen(false);
                            void handleSwitchProfile(p.id ?? "");
                          }}
                          className="block w-full rounded-md py-2 pl-10 pr-2 text-left text-sm hover:bg-muted"
                        >
                          {profileLabel(p)}
                        </button>
                      ))}
                  </div>
                )}
                {profile?.role === "Admin" && renderMobileNavItem(manualItem)}
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    setReportIssueOpen(true);
                  }}
                  className="flex w-full items-center gap-3 p-2 rounded-md hover:bg-muted text-primary-dark"
                >
                  <LifeBuoy className="h-5 w-5" />
                  <span>Get Help</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 p-2 rounded-md hover:bg-muted text-primary-dark"
                >
                  <LogOut className="h-5 w-5" />
                  <span>Logout</span>
                </button>
              </nav>
            </div>
          </div>
        )}
        <ReportIssueDialog open={reportIssueOpen} onOpenChange={setReportIssueOpen} />
      </TooltipProvider>

      <div className="flex-1 overflow-auto">
        {/* The desktop menu is always on screen, so only phones need a bar to open it from. */}
        <header className="flex h-16 items-center gap-2 bg-background pr-4 sm:hidden">
          <Button
            onClick={() => setMobileOpen(true)}
            variant="ghost"
            size="icon"
            aria-label="Open menu"
          >
            <PanelLeftOpenIcon className="h-5 w-5" />
          </Button>
          <span className="min-w-0 truncate text-sm font-semibold">
            {profile ? `${profile.firstName} ${profile.lastName}` : "Complete your account"}
          </span>
        </header>

        {/* Main content based on role */}
        <main className="border-2 border-gray-200 rounded-2xl sm:mt-4">{children}</main>
      </div>

      <Toaster />
    </div>
  );
}
