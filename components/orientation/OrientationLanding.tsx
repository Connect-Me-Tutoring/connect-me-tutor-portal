import {
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  MousePointerClick,
  Presentation,
  Video,
} from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

const MODULES = [
  {
    key: "slideshow",
    title: "Orientation slideshow",
    description: "Review Connect Me policies, expectations, and frequently asked questions.",
    href: "/orientation/slideshow",
    action: "View slideshow",
    icon: Presentation,
  },
  {
    key: "portal_walkthrough",
    title: "Portal walkthrough",
    description: "Follow a guided tour of the tools and features you will use as a tutor.",
    href: "/orientation/walkthrough",
    action: "Start walkthrough",
    icon: MousePointerClick,
  },
  {
    key: "experienced_tutor",
    title: "Experienced Tutor Examples",
    description:
      "Watch real tutoring moments, identify effective teaching moves, and reflect on how you would apply them.",
    href: "/orientation/experienced-tutor",
    action: "Watch training clips",
    icon: Video,
  },
  {
    key: "quiz",
    title: "Knowledge check",
    description: "Complete a short quiz to reinforce the most important orientation details.",
    href: "/orientation/quiz",
    action: "Take knowledge check",
    icon: ClipboardCheck,
  },
] as const;

export function OrientationLanding({
  previewMode = false,
  optional = false,
  completed = false,
}: {
  previewMode?: boolean;
  /** Existing tutors aren't required to finish orientation; they can take it at their own pace. */
  optional?: boolean;
  completed?: boolean;
}) {
  return (
    <div className="p-8">
      <header className="mb-8">
        {completed && (
          <div
            role="status"
            className="mb-6 flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-green-900"
          >
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />

            <div>
              <p className="font-semibold">Orientation completed</p>
              <p className="mt-1 text-sm">
                You have successfully completed the orientation modules! You can still revisit any
                module below whenever you need a refresher.
              </p>
            </div>
          </div>
        )}
        <div className="mb-3 flex items-center gap-2">
          <BookOpenCheck aria-hidden="true" className="h-7 w-7" />
          <h1 className="text-3xl font-bold">New Tutor Orientation</h1>
        </div>
        <p className="max-w-3xl text-muted-foreground">
          {previewMode
            ? "Preview the orientation experience available to tutors."
            : optional
              ? "Refresh your knowledge with these modules anytime. Your portal access isn't affected."
              : "Complete each module before your first tutoring session."}
        </p>
      </header>

      <section aria-labelledby="orientation-modules-heading">
        <h2 className="mb-4 text-xl font-semibold" id="orientation-modules-heading">
          Orientation Modules
        </h2>

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {MODULES.map((module, index) => {
            const Icon = module.icon;

            return (
              <Card className="flex min-h-64 flex-col" key={module.key}>
                <CardHeader>
                  <div className="mb-4 flex items-center justify-between">
                    <Icon aria-hidden="true" className="h-6 w-6" />
                    <span className="text-sm text-muted-foreground">Module {index + 1}</span>
                  </div>
                  <CardTitle>{module.title}</CardTitle>
                </CardHeader>
                <CardContent className="flex-1">
                  <p className="text-sm leading-6 text-muted-foreground">{module.description}</p>
                </CardContent>
                <CardFooter>
                  <Button asChild className="w-full">
                    <Link href={module.href}>{module.action}</Link>
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
