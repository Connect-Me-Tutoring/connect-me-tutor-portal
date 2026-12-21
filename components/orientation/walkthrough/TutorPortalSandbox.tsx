"use client";

import {
  BellPlus,
  BookOpen,
  BookOpenText,
  Calendar,
  CalendarX,
  CheckCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit,
  Ellipsis,
  FileText,
  LifeBuoy,
  GraduationCap,
  HelpCircle,
  Languages,
  Layers,
  LayoutDashboardIcon,
  Link as LinkIcon,
  LogOut,
  MessageCircleIcon,
  PanelLeftCloseIcon,
  Plus,
  Settings,
  TrendingUp,
  User,
  UserRoundPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { EVENTS, STATUS, type Status, type Step, useJoyride } from "react-joyride";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

function usePracticeText() {
  const t = useTranslations("orientation");
  const dictionary = Object.fromEntries(t.raw("practiceText") as [string, string][]);
  const extra = Object.fromEntries(t.raw("practiceExtra") as [string, string][]);
  return (value: string) => extra[value] ?? dictionary[value] ?? value;
}

type SandboxView = "dashboard" | "students" | "profile" | "resources" | "hours";

const NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
  { key: "orientation", label: "Orientation", icon: GraduationCap },
  { key: "announcements", label: "Announcements", icon: BellPlus },
  { key: "students", label: "My Students", icon: Users },
  { key: "enrollments", label: "My Enrollments", icon: BookOpenText },
  { key: "chats", label: "Chats", icon: MessageCircleIcon },
  { key: "hours", label: "My Hours", icon: TrendingUp },
  { key: "resources", label: "Resources", icon: Layers },
  { key: "worksheets", label: "Worksheets", icon: FileText },
  { key: "pairings", label: "Pairings", icon: LinkIcon },
  { key: "profile", label: "Profile", icon: User },
] as const;

const CLICK_STEP_BUTTONS: Step["buttons"] = ["back"];
const TOUR_VIEWPORT_PADDING = { top: 10, right: 10, bottom: 56, left: 10 };
const INTERACTIVE_TARGETS: Record<string, string> = {
  "open-actions": "[data-tour='session-actions']",
  "open-exit-form": "[data-tour='session-exit-trigger']",
  "submit-exit-form": "[data-tour='exit-form-submit']",
  "open-students": "[data-tour='nav-students']",
  "open-profile": "[data-tour='nav-profile']",
  "open-resources": "[data-tour='nav-resources']",
  "open-hours": "[data-tour='nav-hours']",
};

export function isGuidedSandboxInteraction(status: Status, stepId: Step["id"] | undefined) {
  return status === STATUS.RUNNING && stepId !== "finish";
}

export function TutorPortalSandbox() {
  const t = useTranslations("orientation.walkthrough");
  const practice = usePracticeText();
  const [view, setView] = useState<SandboxView>("dashboard");
  const [actionsOpen, setActionsOpen] = useState(false);
  const [exitFormOpen, setExitFormOpen] = useState(false);
  const [exitFormCompleted, setExitFormCompleted] = useState(false);

  const steps = useMemo<Step[]>(
    () =>
      (
        [
          {
            id: "welcome",
            target: "[data-tour='sandbox-shell']",
            placement: "center",
            buttons: ["primary"],
            title: "Tutor Portal Walkthrough",
            content:
              "This is a simulation of the tutor portal using sample data. Nothing in this walkthrough is saved.",
          },
          {
            id: "dashboard",
            target: "[data-tour='dashboard-sessions']",
            placement: "bottom",
            before: async () => setView("dashboard"),
            title: "Dashboard",
            content:
              "Your active sessions appear here. This row includes the meeting link, Session Exit Form, and session actions.",
          },
          {
            id: "open-actions",
            target: "[data-tour='session-actions']",
            placement: "left",
            buttons: CLICK_STEP_BUTTONS,
            disableFocusTrap: true,
            before: async () => setActionsOpen(false),
            title: "Open the session actions",
            content: "Select the three-dot button.",
          },
          {
            id: "actions-menu",
            target: "[data-tour='session-actions-menu']",
            placement: "left",
            before: async () => setActionsOpen(true),
            after: () => setActionsOpen(false),
            title: "Session actions",
            content:
              "Use these options to edit a session, request a substitute, or cancel a session. Substitute requests should be made at least 24 hours in advance.",
          },
          {
            id: "open-exit-form",
            target: "[data-tour='session-exit-trigger']",
            placement: "left",
            buttons: CLICK_STEP_BUTTONS,
            disableFocusTrap: true,
            before: async () => {
              setView("dashboard");
              setActionsOpen(false);
              setExitFormOpen(false);
            },
            title: "Open the Session Exit Form",
            content: "Select the SEF button for the session.",
          },
          {
            id: "submit-exit-form",
            target: "[data-tour='exit-form-submit']",
            placement: "left",
            buttons: CLICK_STEP_BUTTONS,
            disableFocusTrap: true,
            before: async () => setExitFormOpen(true),
            title: "Submit the Session Exit Form",
            content:
              "The practice form is already filled in. Submit it to continue. Session hours are recorded from completed sessions and their SEFs.",
          },
          {
            id: "open-students",
            target: "[data-tour='nav-students']",
            placement: "right",
            buttons: CLICK_STEP_BUTTONS,
            disableFocusTrap: true,
            before: async () => setExitFormOpen(false),
            title: "Open My Students",
            content: "Select My Students.",
          },
          {
            id: "student-contacts",
            target: "[data-tour='student-contacts']",
            placement: "bottom",
            before: async () => setView("students"),
            title: "Student and parent contact information",
            content:
              "For a no-show, wait five minutes, call the parent using the number listed here, text if there is no answer, and wait up to 15 minutes total.",
          },
          {
            id: "open-profile",
            target: "[data-tour='nav-profile']",
            placement: "right",
            buttons: CLICK_STEP_BUTTONS,
            disableFocusTrap: true,
            title: "Open Profile",
            content: "Select Profile.",
          },
          {
            id: "profile-form",
            target: "[data-tour='profile-form']",
            placement: "bottom",
            before: async () => setView("profile"),
            title: "Keep your profile current",
            content:
              "Update your availability, subjects, and languages when they change. Connect Me uses this information for tutor matching.",
          },
          {
            id: "open-resources",
            target: "[data-tour='nav-resources']",
            placement: "right",
            buttons: CLICK_STEP_BUTTONS,
            disableFocusTrap: true,
            title: "Open Resources",
            content: "Select Resources.",
          },
          {
            id: "resource-list",
            target: "[data-tour='resource-list']",
            placement: "bottom",
            before: async () => setView("resources"),
            title: "Tutor Resources",
            content:
              "Use the resource table when a student does not have homework. The handbook, portal manual, and tutor FAQs are available on this page.",
          },
          {
            id: "open-hours",
            target: "[data-tour='nav-hours']",
            placement: "right",
            buttons: CLICK_STEP_BUTTONS,
            disableFocusTrap: true,
            title: "Open My Hours",
            content: "Select My Hours.",
          },
          {
            id: "hours-summary",
            target: "[data-tour='hours-summary']",
            placement: "bottom",
            before: async () => setView("hours"),
            title: "Review your volunteer hours",
            content:
              "Use this page to review tutoring and event hours. The totals shown in this walkthrough are sample data.",
          },
          {
            id: "finish",
            target: "[data-tour='sandbox-shell']",
            placement: "center",
            buttons: ["back"],
            hideOverlay: true,
            title: "Walkthrough complete",
            content: (
              <div>
                <p>{t("steps.finish.content")}</p>
                <Button asChild className="mt-4 w-full">
                  <Link data-walkthrough-control href="/orientation/experienced-tutor">
                    {t("nextModule")}
                    <ChevronRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            ),
          },
        ] satisfies Step[]
      ).map((item) => ({
        ...item,
        title: item.id ? t(`steps.${item.id}.title`) : item.title,
        content: item.id && item.id !== "finish" ? t(`steps.${item.id}.content`) : item.content,
      })),
    [t],
  );

  const { controls, state, step, Tour } = useJoyride({
    continuous: true,
    run: true,
    steps,
    onEvent: ({ type, step }) => {
      if (type !== EVENTS.STEP_BEFORE || typeof step.target !== "string") return;
      if (step.placement === "center") return;

      // Joyride's built-in scroll only moves vertically. The practice portal can scroll both ways.
      document.querySelector(step.target)?.scrollIntoView({
        behavior: "instant",
        block: "nearest",
        inline: step.id && INTERACTIVE_TARGETS[step.id] ? "center" : "nearest",
      });
    },
    floatingOptions: {
      strategy: "fixed",
      flipOptions: { padding: TOUR_VIEWPORT_PADDING },
      shiftOptions: {
        boundary: [],
        rootBoundary: "viewport",
        crossAxis: true,
        padding: TOUR_VIEWPORT_PADDING,
      },
    },
    options: {
      arrowBase: 16,
      arrowSize: 8,
      blockTargetInteraction: false,
      buttons: ["back", "primary"],
      dismissKeyAction: false,
      overlayClickAction: false,
      overlayColor: "rgba(0, 0, 0, 0.58)",
      primaryColor: "#171717",
      showProgress: true,
      skipBeacon: true,
      skipScroll: true,
      spotlightPadding: 6,
      spotlightRadius: 6,
      targetWaitTimeout: 2500,
      textColor: "#171717",
      width: "min(360px, calc(100vw - 24px))",
      zIndex: 140,
    },
    locale: {
      back: t("back"),
      next: t("next"),
      nextWithProgress: t("nextProgress", { current: "{current}", total: "{total}" }),
    },
    styles: {
      arrow: { pointerEvents: "none" },
      floater: { filter: "drop-shadow(0 10px 24px rgba(0, 0, 0, 0.18))" },
      spotlight: { stroke: "#3b82f6", strokeWidth: 4 },
      tooltip: {
        border: "1px solid hsl(var(--border))",
        borderRadius: 8,
        maxHeight: "calc(100dvh - 72px)",
        overflowY: "auto",
        padding: 20,
      },
      tooltipContainer: { textAlign: "left" },
      tooltipTitle: { fontSize: 17, fontWeight: 600, lineHeight: 1.4 },
      tooltipContent: {
        color: "#525252",
        fontSize: 14,
        lineHeight: 1.5,
        paddingBottom: 16,
        paddingTop: 8,
      },
      buttonBack: { color: "#525252", fontSize: 14, padding: "8px 12px" },
      buttonPrimary: { borderRadius: 6, fontSize: 14, padding: "8px 14px" },
    },
  });

  const activeStepIdRef = useRef(step?.id);
  const tourStatusRef = useRef(state.status);
  const advancePendingRef = useRef(false);

  useEffect(() => {
    activeStepIdRef.current = step?.id;
    tourStatusRef.current = state.status;
    advancePendingRef.current = false;
  }, [state.status, step?.id]);

  const advanceIfActive = (stepId: string) => {
    if (
      tourStatusRef.current !== STATUS.RUNNING ||
      activeStepIdRef.current !== stepId ||
      advancePendingRef.current
    )
      return;

    advancePendingRef.current = true;
    window.setTimeout(() => {
      if (tourStatusRef.current === STATUS.RUNNING && activeStepIdRef.current === stepId) {
        controls.next();
      } else {
        advancePendingRef.current = false;
      }
    }, 0);
  };

  const isGuidedInteraction = () =>
    isGuidedSandboxInteraction(tourStatusRef.current, activeStepIdRef.current);

  const selectView = (nextView: SandboxView) => {
    const expectedStep: Partial<Record<SandboxView, string>> = {
      students: "open-students",
      profile: "open-profile",
      resources: "open-resources",
      hours: "open-hours",
    };
    const expectedStepId = expectedStep[nextView];
    if (isGuidedInteraction() && expectedStepId !== activeStepIdRef.current) return;

    setView(nextView);
    if (expectedStepId) advanceIfActive(expectedStepId);
  };

  const handleSandboxClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!isGuidedInteraction()) return;

    const target = event.target as HTMLElement;
    if (target.closest("[data-walkthrough-control]") || target.closest(".react-joyride__tooltip"))
      return;
    const activeStepId = activeStepIdRef.current;
    const allowedSelector = activeStepId ? INTERACTIVE_TARGETS[activeStepId] : undefined;
    if (!allowedSelector || !target.closest(allowedSelector)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const openActions = () => {
    if (step?.id !== "open-actions") return;
    setActionsOpen(true);
    advanceIfActive("open-actions");
  };

  const openExitForm = () => {
    if (step?.id !== "open-exit-form") return;
    setExitFormOpen(true);
    advanceIfActive("open-exit-form");
  };

  const submitExitForm = () => {
    if (step?.id !== "submit-exit-form") return;
    setExitFormOpen(false);
    setExitFormCompleted(true);
    advanceIfActive("submit-exit-form");
  };

  return (
    <div className="contents" onClickCapture={handleSandboxClick}>
      {Tour}
      <div
        className="pointer-events-none fixed left-4 top-4 z-[139] max-w-xs rounded-md border bg-background/95 px-3 py-2 text-xs font-medium shadow-sm lg:hidden"
        role="note"
      >
        {practice("This desktop-style walkthrough is best viewed on a larger screen.")}
      </div>
      <div
        className="fixed inset-0 z-[70] overflow-auto bg-background text-foreground"
        data-tour="sandbox-shell"
      >
        <div className="flex h-full min-w-[1180px]">
          <PortalSidebar activeView={view} onSelect={selectView} />
          <div className="flex-1 overflow-auto">
            <header className="relative h-16 w-full bg-background">
              <div className="absolute right-8 top-3 flex h-10 items-center gap-2 rounded-md border bg-background px-3 text-sm font-semibold">
                <User aria-hidden="true" className="h-4 w-4" />
                <span>Taylor Morgan</span>
                <ChevronDown aria-hidden="true" className="h-4 w-4" />
              </div>
            </header>
            <main className="min-h-[calc(100%-4rem)] rounded-2xl border-2 border-gray-200">
              <PortalView
                actionsOpen={actionsOpen}
                exitFormCompleted={exitFormCompleted}
                onOpenActions={openActions}
                onOpenExitForm={openExitForm}
                view={view}
              />
            </main>
          </div>
        </div>
      </div>
      <Link
        className="fixed bottom-4 right-4 z-[150] inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium shadow-sm hover:bg-muted"
        data-walkthrough-control
        href="/orientation"
      >
        <X aria-hidden="true" className="h-4 w-4" />
        {practice("Exit walkthrough")}
      </Link>
      {exitFormOpen && <SessionExitPracticeDialog onSubmit={submitExitForm} />}
    </div>
  );
}

function PortalSidebar({
  activeView,
  onSelect,
}: {
  activeView: SandboxView;
  onSelect: (view: SandboxView) => void;
}) {
  const t = useTranslations("common.sidebar");
  const nav = useTranslations("common.nav");
  const practice = usePracticeText();
  return (
    <aside className="flex h-full w-56 shrink-0 flex-col bg-card" data-tour="practice-sidebar">
      <div className="relative flex h-16 items-center p-4">
        <div className="flex items-center px-1 text-sm font-medium">
          <Image alt="logo" height="30" src="/logo.png" width="30" />
          <span className="ml-2 text-lg font-bold">Connect Me</span>
        </div>
        <Button
          aria-label={practice("Collapse sidebar")}
          className="absolute right-3 top-3"
          size="icon"
          variant="ghost"
        >
          <PanelLeftCloseIcon className="h-4 w-4" />
        </Button>
      </div>

      <nav aria-label={practice("Practice tutor navigation")} className="flex-grow space-y-1 px-3">
        {NAV_ITEMS.map(({ key, icon: Icon }) => {
          const supported = ["dashboard", "students", "profile", "resources", "hours"].includes(
            key,
          );
          const isActive = activeView === key;

          return (
            <Button
              className={cn(
                "w-full justify-start",
                isActive
                  ? "bg-blue-400/10 text-blue-500 hover:bg-blue-400/10 hover:text-blue-500"
                  : "text-primary-dark hover:bg-muted hover:text-foreground",
              )}
              data-tour={"nav-" + key}
              key={key}
              onClick={supported ? () => onSelect(key as SandboxView) : undefined}
              variant="ghost"
            >
              <Icon aria-hidden="true" className="h-5 w-5" />
              <span className="ml-3">
                {key === "dashboard"
                  ? nav("dashboard")
                  : key === "hours"
                    ? t("myHours")
                    : key === "students"
                      ? t("myStudents")
                      : key === "enrollments"
                        ? t("myEnrollments")
                        : t(key)}
              </span>
            </Button>
          );
        })}
      </nav>

      <div className="mx-3 mb-2 border-t pt-2">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label={nav("accountMenu")}
              className="h-auto w-full justify-start py-2"
              variant="ghost"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-400/10 text-sm font-semibold text-blue-500">
                T
              </span>
              <span className="ml-3 flex min-w-0 flex-1 flex-col text-left">
                <span className="truncate text-sm font-medium">Taylor Morgan</span>
                <span className="truncate text-xs text-muted-foreground">{practice("Tutor")}</span>
              </span>
              <Ellipsis aria-hidden="true" className="ml-2 h-4 w-4 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56" side="top">
            <DropdownMenuItem>
              <Settings className="mr-2 h-4 w-4" />
              {nav("settings")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem>
              <HelpCircle className="mr-2 h-4 w-4" />
              {nav("tutorPortalManual")}
            </DropdownMenuItem>
            <DropdownMenuItem>
              <LifeBuoy className="mr-2 h-4 w-4" />
              {nav("getHelp")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem>
              <LogOut className="mr-2 h-4 w-4" />
              {nav("logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}

function PortalView({
  actionsOpen,
  exitFormCompleted,
  onOpenActions,
  onOpenExitForm,
  view,
}: {
  actionsOpen: boolean;
  exitFormCompleted: boolean;
  onOpenActions: () => void;
  onOpenExitForm: () => void;
  view: SandboxView;
}) {
  if (view === "students") return <StudentsPracticeView />;
  if (view === "profile") return <ProfilePracticeView />;
  if (view === "resources") return <ResourcesPracticeView />;
  if (view === "hours") return <HoursPracticeView />;

  return (
    <DashboardPracticeView
      actionsOpen={actionsOpen}
      exitFormCompleted={exitFormCompleted}
      onOpenActions={onOpenActions}
      onOpenExitForm={onOpenExitForm}
    />
  );
}

function DashboardPracticeView({
  actionsOpen,
  exitFormCompleted,
  onOpenActions,
  onOpenExitForm,
}: {
  actionsOpen: boolean;
  exitFormCompleted: boolean;
  onOpenActions: () => void;
  onOpenExitForm: () => void;
}) {
  const tr = usePracticeText();
  return (
    <>
      <section className="p-8">
        <h1 className="mb-6 text-3xl font-bold">{tr("This Week")}</h1>
        <div className="flex space-x-6">
          <div className="flex-grow rounded-lg bg-white p-6 shadow">
            <SessionTable
              actionsOpen={false}
              exitFormCompleted={exitFormCompleted}
              interactive={false}
              onOpenActions={onOpenActions}
              onOpenExitForm={onOpenExitForm}
            />
          </div>
        </div>
      </section>

      <section className="p-8 pt-0" data-tour="dashboard-sessions">
        <h2 className="mb-6 text-3xl font-bold">{tr("Active Sessions")}</h2>
        <div className="flex space-x-6">
          <div className="flex-grow rounded-lg bg-white p-6 shadow">
            <Input className="mb-4 w-64" placeholder={tr("Filter sessions...")} readOnly />
            <SessionTable
              actionsOpen={actionsOpen}
              exitFormCompleted={exitFormCompleted}
              interactive
              onOpenActions={onOpenActions}
              onOpenExitForm={onOpenExitForm}
            />
            <TableFooterSummary label="1 row total." />
          </div>
        </div>
      </section>

      <section className="p-8 pt-0">
        <h2 className="mb-6 text-3xl font-bold">{tr("Past Sessions")}</h2>
        <div className="flex space-x-6">
          <div className="flex-grow rounded-lg bg-white p-6 shadow">
            <Input className="mb-4 w-64" placeholder={tr("Filter sessions...")} readOnly />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr("Status")}</TableHead>
                  <TableHead>{tr("Date")}</TableHead>
                  <TableHead>{tr("Title")}</TableHead>
                  <TableHead>{tr("Student")}</TableHead>
                  <TableHead>{tr("Duration")}</TableHead>
                  <TableHead>{tr("Meeting Notes")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell>
                    <span className="inline-flex items-center rounded-full border border-green-200 bg-green-100 px-3 py-1 text-green-800">
                      <CheckCircle className="mr-1 h-3.5 w-3.5" />
                      {tr("Complete")}
                    </span>
                  </TableCell>
                  <TableCell>{tr("August 11, 2026 at 4:00 PM EDT")}</TableCell>
                  <TableCell className="font-medium">
                    {tr("Tutoring Session with Jordan Lee")}
                  </TableCell>
                  <TableCell>Jordan Lee</TableCell>
                  <TableCell>{tr("1 hr")}</TableCell>
                  <TableCell>
                    <Button variant="outline">{tr("View Session Notes")}</Button>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </div>
      </section>
    </>
  );
}

function SessionTable({
  actionsOpen,
  exitFormCompleted,
  interactive,
  onOpenActions,
  onOpenExitForm,
}: {
  actionsOpen: boolean;
  exitFormCompleted: boolean;
  interactive: boolean;
  onOpenActions: () => void;
  onOpenExitForm: () => void;
}) {
  const tr = usePracticeText();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{tr("Status")}</TableHead>
          <TableHead>{tr("Date")}</TableHead>
          <TableHead>{tr("Title")}</TableHead>
          <TableHead>{tr("Student")}</TableHead>
          <TableHead>{tr("Duration")}</TableHead>
          <TableHead>{tr("Meeting")}</TableHead>
          <TableHead>{tr("Session Exit Form")}</TableHead>
          <TableHead>{tr("Actions")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>
            <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-100 px-3 py-1 text-blue-800">
              <Clock className="mr-1 h-3.5 w-3.5" />
              {exitFormCompleted ? tr("Complete") : tr("Active")}
            </span>
          </TableCell>
          <TableCell>{tr("August 18, 2026 at 4:00 PM EDT")}</TableCell>
          <TableCell className="font-medium">{tr("Tutoring Session with Jordan Lee")}</TableCell>
          <TableCell>Jordan Lee</TableCell>
          <TableCell>{tr("1 hr")}</TableCell>
          <TableCell>
            <button
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"
              type="button"
            >
              <Video className="h-4 w-4" />
              {tr("Meeting")}
            </button>
          </TableCell>
          <TableCell>
            <Button
              data-tour={interactive ? "session-exit-trigger" : undefined}
              onClick={interactive ? onOpenExitForm : undefined}
              variant="outline"
            >
              {exitFormCompleted ? tr("SEF Submitted") : tr("SEF Due 08/20")}
            </Button>
          </TableCell>
          <TableCell>
            <DropdownMenu
              modal={false}
              onOpenChange={(open) => {
                if (interactive && open) onOpenActions();
              }}
              open={interactive && actionsOpen}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label={tr("Session actions")}
                  data-tour={interactive ? "session-actions" : undefined}
                  size="icon"
                  variant="ghost"
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              {interactive && <SessionActionsMenu />}
            </DropdownMenu>
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

function SessionActionsMenu() {
  const tr = usePracticeText();
  return (
    <DropdownMenuContent
      align="end"
      className="z-[120] w-52 max-h-none overflow-visible data-[state=closed]:animate-none data-[state=open]:animate-none"
      data-tour="session-actions-menu"
      onCloseAutoFocus={(event) => event.preventDefault()}
    >
      <DropdownMenuGroup className="pointer-events-none">
        <DropdownMenuLabel>{tr("Actions")}</DropdownMenuLabel>
        <DropdownMenuItem>
          <Edit className="mr-2 h-4 w-4" />
          {tr("Edit Session")}
        </DropdownMenuItem>
        <DropdownMenuItem>
          <UserRoundPlus className="mr-2 h-4 w-4" />
          {tr("Request Substitute")}
        </DropdownMenuItem>
        <DropdownMenuItem>
          <CalendarX className="mr-2 h-4 w-4" />
          {tr("Cancel")}
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  );
}

function TableFooterSummary({ label }: { label: string }) {
  const tr = usePracticeText();
  return (
    <div className="mt-4 flex items-center justify-between">
      <span>{label}</span>
      <div className="flex items-center gap-2">
        <span>{tr("Rows per page")}</span>
        <div className="rounded-md border px-3 py-2">5</div>
        <span>{tr("Page 1 of 1")}</span>
        <Button disabled size="icon" variant="ghost">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button disabled size="icon" variant="ghost">
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function SessionExitPracticeDialog({ onSubmit }: { onSubmit: () => void }) {
  const tr = usePracticeText();
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4">
      <div className="relative max-h-full w-full max-w-lg overflow-y-auto rounded-lg border bg-background p-6 shadow-lg">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">{tr("Session Exit Form")}</h2>
          <Button variant="outline">{tr("The session did not happen")}</Button>
        </div>
        <div className="space-y-5">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox disabled />
            {tr("I have a question or a concern")}
          </label>
          <Textarea
            disabled
            value={tr(
              "Reviewed integer operations and practiced two-step equations. Jordan completed the examples independently.",
            )}
          />
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox checked disabled />
            <span>
              <span className="text-red-500">*</span>
              {tr("My student knows about our next class")}
            </span>
          </label>
          <Button className="w-full" data-tour="exit-form-submit" onClick={onSubmit}>
            {tr("Submit")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function StudentsPracticeView() {
  const tr = usePracticeText();
  return (
    <div className="p-8">
      <h1 className="mb-6 text-3xl font-bold">{tr("My Students")}</h1>
      <div className="flex space-x-6">
        <div className="flex-grow rounded-lg bg-white p-6 shadow">
          <Input className="mb-4 w-64" placeholder={tr("Filter students...")} readOnly />
          <div className="overflow-x-auto rounded-lg border" data-tour="student-contacts">
            <Table className="min-w-[1100px]">
              <TableHeader>
                <TableRow>
                  <TableHead>{tr("Start Date")}</TableHead>
                  <TableHead>{tr("Student Name")}</TableHead>
                  <TableHead>{tr("Availability")}</TableHead>
                  <TableHead>{tr("Subjects")}</TableHead>
                  <TableHead>{tr("Student Email")}</TableHead>
                  <TableHead>{tr("Parent Email")}</TableHead>
                  <TableHead>{tr("Parent Phone")}</TableHead>
                  <TableHead>{tr("Actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell>2026-08-03</TableCell>
                  <TableCell>Jordan Lee</TableCell>
                  <TableCell>
                    <Button variant="outline">{tr("View Availabilities")}</Button>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{tr("Math")}</span>
                      <span>{tr("Science")}</span>
                    </div>
                  </TableCell>
                  <TableCell>jordan.lee@example.test</TableCell>
                  <TableCell>parent.lee@example.test</TableCell>
                  <TableCell>(202) 555-0147</TableCell>
                  <TableCell>
                    <Button
                      aria-label={tr("Remove student pairing")}
                      className="text-red-500"
                      size="icon"
                      variant="ghost"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <span>{tr("1 row total.")}</span>
            <span>{tr("Rows per page · Page 1 of 1")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProfilePracticeView() {
  const tr = usePracticeText();
  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-6xl" data-tour="profile-form">
        <div className="mb-8 text-center">
          <div className="mb-4 flex items-center justify-center gap-2">
            <User className="h-8 w-8 text-blue-600" />
            <h1 className="text-4xl font-bold text-gray-900">{tr("Update Your Profile")}</h1>
          </div>
          <p className="mx-auto max-w-2xl text-lg text-gray-600">
            {tr(
              "Keep your profile information up to date to help others connect with you more effectively",
            )}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-8">
          <section className="h-fit rounded-lg border bg-card">
            <div className="p-6">
              <h2 className="flex items-center gap-2 text-2xl font-semibold">
                <Calendar className="h-5 w-5 text-blue-600" />
                {tr("Availability Schedule")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {tr("Set your available days and times for meetings or sessions")}
              </p>
            </div>
            <div className="px-6 pb-6">
              <div className="mb-4 grid grid-cols-3 gap-2 rounded-lg border bg-gray-50 p-4">
                <ProfileValue label="Day" value={tr("Monday")} />
                <ProfileValue label="Start Time" value="4:00 PM" />
                <ProfileValue label="End Time" value="6:00 PM" />
              </div>
              <Button className="w-full bg-transparent" variant="outline">
                <Plus className="mr-2 h-4 w-4" />
                {tr("Add Time Slot")}
              </Button>
            </div>
          </section>

          <div className="space-y-8">
            <ProfileEntryCard
              description="Add topics and subjects you're passionate about or knowledgeable in"
              icon={<BookOpen className="h-5 w-5 text-green-600" />}
              placeholder={tr("e.g., Mathematics, Physics, Literature")}
              title="Subjects of Interest"
              values={["Mathematics", "Science"]}
            />
            <ProfileEntryCard
              description="List the languages you can communicate in"
              icon={<Languages className="h-5 w-5 text-purple-600" />}
              placeholder={tr("e.g., English, Spanish, French")}
              title="Languages Spoken"
              values={["English"]}
            />
          </div>
        </div>

        <div className="flex justify-center pt-16">
          <Button className="px-12 py-3 text-lg" size="lg">
            <CheckCircle className="mr-2 h-5 w-5" />
            {tr("Update Profile")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ProfileValue({ label, value }: { label: string; value: string }) {
  const tr = usePracticeText();
  return (
    <div>
      <p className="text-xs text-gray-500">{tr(label)}</p>
      <div className="mt-1 rounded-md border bg-background px-3 py-2 text-sm">{tr(value)}</div>
    </div>
  );
}

function ProfileEntryCard({
  description,
  icon,
  placeholder,
  title,
  values,
}: {
  description: string;
  icon: ReactNode;
  placeholder: string;
  title: string;
  values: string[];
}) {
  const tr = usePracticeText();
  return (
    <section className="rounded-lg border bg-card">
      <div className="p-6">
        <h2 className="flex items-center gap-2 text-2xl font-semibold">
          {icon}
          {tr(title)}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{tr(description)}</p>
      </div>
      <div className="px-6 pb-6">
        <div className="flex gap-2">
          <Input placeholder={placeholder} readOnly />
          <Button size="sm">
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="mt-4 flex gap-2">
          {values.map((value) => (
            <span className="rounded-md bg-secondary px-3 py-1 text-sm" key={value}>
              {tr(value)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

const SAMPLE_RESOURCES = [
  {
    title: "ALL Khan Academy Math Exercises",
    description:
      "A compilation of K–8 Khan Academy math curriculum for targeted practice questions.",
    type: "Worksheet/practice questions",
    subject: "Math",
  },
  {
    title: "826 Digital Library",
    description: "ELA lessons, projects, videos, and educator tools across a range of topics.",
    type: "Activities, Lesson Plans, Videos",
    subject: "English",
  },
  {
    title: "Hand2Mind",
    description: "Downloadable worksheets and lesson plans for targeted practice.",
    type: "Activities, Lesson Plans",
    subject: "Math, Science",
  },
];

function ResourcesPracticeView() {
  const tr = usePracticeText();
  return (
    <div className="relative p-8">
      <h1 className="mb-6 text-3xl font-bold">{tr("Tutor Resources")}</h1>
      <div className="flex gap-6" data-tour="resource-list">
        <div className="flex-grow rounded-lg bg-white p-6 shadow">
          <input
            className="mb-4 w-64 rounded border p-2"
            placeholder={tr("Filter resources...")}
            readOnly
          />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr("Title")}</TableHead>
                <TableHead>{tr("Description")}</TableHead>
                <TableHead>{tr("Link")}</TableHead>
                <TableHead>{tr("Type")}</TableHead>
                <TableHead>{tr("Subject")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {SAMPLE_RESOURCES.map((resource) => (
                <TableRow key={resource.title}>
                  <TableCell>{tr(resource.title)}</TableCell>
                  <TableCell>{tr(resource.description)}</TableCell>
                  <TableCell>
                    <Button variant="outline">{tr("Open Resource")}</Button>
                  </TableCell>
                  <TableCell>{tr(resource.type)}</TableCell>
                  <TableCell>{tr(resource.subject)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="mt-4 flex items-center justify-between">
            <span>{tr("19 resources total.")}</span>
            <span>{tr("Rows per page · Page 1 of 2")}</span>
          </div>
        </div>

        <div className="w-[300px] space-y-8">
          <ResourceCard
            description="This handbook covers expectations, policy, attendance, and other necessary information for tutors."
            subtitle="Read before your first tutoring session!"
            title="Tutor Handbook"
          />
          <ResourceCard
            description="This manual contains helpful information for tutors."
            subtitle="Manual that tutors can refer to"
            title="Tutor Manual"
          />
          <ResourceCard
            description="Find answers to common questions asked by tutors."
            subtitle="Frequently asked questions for tutors."
            title="Tutor FAQs"
          />
        </div>
      </div>
    </div>
  );
}

function ResourceCard({
  description,
  subtitle,
  title,
}: {
  description: string;
  subtitle: string;
  title: string;
}) {
  const tr = usePracticeText();
  return (
    <section className="flex aspect-square flex-col justify-between rounded-lg border bg-card p-6">
      <div>
        <h2 className="text-2xl font-semibold">{tr(title)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{tr(subtitle)}</p>
        <p className="mt-8">{tr(description)}</p>
      </div>
      <Button className="w-full">{tr("Open {title}").replace("{title}", tr(title))}</Button>
    </section>
  );
}

function HoursPracticeView() {
  const tr = usePracticeText();
  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <h1 className="mb-6 text-3xl font-bold">{tr("My Hours")}</h1>
      <div className="mb-6 flex gap-1 rounded-lg bg-white p-1">
        <Button className="bg-blue-100 text-blue-700 hover:bg-blue-100" size="sm">
          {tr("Card Layout")}
        </Button>
        <Button className="bg-white text-gray-600 hover:bg-gray-100" size="sm">
          {tr("Unified Table")}
        </Button>
      </div>

      <section className="mb-6 rounded-lg border bg-card" data-tour="hours-summary">
        <div className="p-6">
          <h2 className="text-2xl font-semibold">{tr("Hours Summary")}</h2>
        </div>
        <div className="grid grid-cols-3 gap-5 px-6 pb-6 text-center">
          <HoursMetric label="Session Hours" value="12" />
          <HoursMetric label="Event Hours" value="1.5" />
          <HoursMetric label="Total Hours" value="13.5" />
        </div>
      </section>

      <HoursTable title="Students" leftHeading="Student" leftValue="Jordan Lee" hours="12" />
      <HoursTable
        title="Events"
        leftHeading="Summary"
        leftValue="Biweekly Meeting Attendance"
        hours="1.5"
      />
    </div>
  );
}

function HoursTable({
  hours,
  leftHeading,
  leftValue,
  title,
}: {
  hours: string;
  leftHeading: string;
  leftValue: string;
  title: string;
}) {
  const tr = usePracticeText();
  return (
    <section className="mb-6 rounded-lg border bg-card p-4">
      <h2 className="mb-6 text-lg font-semibold">{tr(title)}</h2>
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="bg-gray-50">
              <TableHead>{tr(leftHeading)}</TableHead>
              <TableHead>{tr("Hours")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>{tr(leftValue)}</TableCell>
              <TableCell>{hours}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function HoursMetric({ label, value }: { label: string; value: string }) {
  const tr = usePracticeText();
  return (
    <div>
      <div className="text-3xl font-bold text-blue-800">{value}</div>
      <div className="mt-1 text-sm text-gray-600">{tr(label)}</div>
    </div>
  );
}
