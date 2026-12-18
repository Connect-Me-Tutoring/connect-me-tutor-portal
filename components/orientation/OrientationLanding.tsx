import {
  BookOpenCheck,
  ClipboardCheck,
  MousePointerClick,
  Presentation,
  Video,
} from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

import { useTranslations } from "next-intl";

const MODULES = [
  {
    titleKey: "slideshow",
    href: "/orientation/slideshow",
    icon: Presentation,
  },
  {
    titleKey: "portalWalkthrough",
    href: "/orientation/walkthrough",
    icon: MousePointerClick,
  },
  {
    titleKey: "experiencedTutor",
    href: "/orientation/experienced-tutor",
    icon: Video,
  },
  {
    titleKey: "quiz",
    href: "/orientation/quiz",
    icon: ClipboardCheck,
  },
] as const;

export function OrientationLanding({
  previewMode = false,
  optional = false,
}: {
  previewMode?: boolean;
  /** Existing tutors aren't required to finish orientation; they can take it at their own pace. */
  optional?: boolean;
}) {

  const t = useTranslations("orientation");

  return (
    <div className="p-8">
      <header className="mb-8">
        <div className="mb-3 flex items-center gap-2">
          <BookOpenCheck aria-hidden="true" className="h-7 w-7" />
          <h1 className="text-3xl font-bold">{t("landing.title")}</h1>
        </div>
        <p className="max-w-3xl text-muted-foreground">
          {previewMode
            ? t("landing.previewDescription")
            : optional
              ? t("landing.optionalDescription")
              : t("landing.requiredDescription")}
        </p>
      </header>

      <section aria-labelledby="orientation-modules-heading">
        <h2 className="mb-4 text-xl font-semibold" id="orientation-modules-heading">
          {t("landing.modulesHeading")}
        </h2>

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {MODULES.map((module, index) => {
            const Icon = module.icon;
            const translationKey = `landing.modules.${module.titleKey}` as const;

            return (
              <Card className="flex min-h-64 flex-col" key={module.titleKey}>
                <CardHeader>
                  <div className="mb-4 flex items-center justify-between">
                    <Icon aria-hidden="true" className="h-6 w-6" />
                    <span className="text-sm text-muted-foreground">
                      {t(`landing.moduleLabel`, { number: index + 1 })}
                    </span>
                  </div>
                  <CardTitle>{t(`${translationKey}.title`)}</CardTitle>
                </CardHeader>
                <CardContent className="flex-1">
                  <p className="text-sm leading-6 text-muted-foreground">{t(`${translationKey}.description`)}</p>
                </CardContent>
                <CardFooter>
                  <Button asChild className="w-full">
                    <Link href={module.href}>{t(`${translationKey}.action`)}</Link>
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
