"use client";

import { useEffect, useMemo, useState } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { tutorManualSectionIds, type TutorManualSection } from "@/constants/tutor-manual";
import { cn } from "@/lib/utils";

import ManualMarkdown from "./ManualMarkdown";

// A section counts as current once its top is this close to the top of the screen. It has to
// be larger than the sections' scroll margin, so jumping to a section also makes it current.
const CURRENT_SECTION_OFFSET = 120;

function useCurrentSection(ids: string[]) {
  const [currentId, setCurrentId] = useState(ids[0]);

  useEffect(() => {
    const update = () => {
      const passed = ids.filter((id) => {
        const section = document.getElementById(id);
        return section && section.getBoundingClientRect().top <= CURRENT_SECTION_OFFSET;
      });
      setCurrentId(passed.at(-1) ?? ids[0]);
    };

    update();
    // The dashboard scrolls inside its own pane, and scroll events don't bubble, so capture them.
    document.addEventListener("scroll", update, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", update, { capture: true });
  }, [ids]);

  return currentId;
}

/** The read-only manual: one continuous page with a contents list that follows the reader. */
export default function TutorManualView({ sections }: { sections: TutorManualSection[] }) {
  const ids = useMemo(() => tutorManualSectionIds(sections), [sections]);
  const currentId = useCurrentSection(ids);

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
      <div className="sticky top-0 z-10 -mx-4 border-b border-border bg-background px-4 py-3 sm:-mx-6 sm:px-6 lg:hidden">
        <Select
          value={currentId}
          onValueChange={(id) => document.getElementById(id)?.scrollIntoView()}
        >
          <SelectTrigger aria-label="Jump to a section">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sections.map((section, index) => (
              <SelectItem key={ids[index]} value={ids[index]}>
                {index + 1}. {section.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <nav
        aria-label="Manual contents"
        className="hidden lg:sticky lg:top-6 lg:block lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto"
      >
        <p className="mb-3 text-sm font-semibold text-foreground">Contents</p>
        <ol className="border-l border-border">
          {sections.map((section, index) => {
            const isCurrent = ids[index] === currentId;
            return (
              <li key={ids[index]}>
                <a
                  href={`#${ids[index]}`}
                  aria-current={isCurrent ? "location" : undefined}
                  className={cn(
                    "-ml-px flex gap-2 border-l-2 border-transparent py-1.5 pl-3 pr-2 text-sm text-connect-me-gray-2 transition-colors hover:text-connect-me-blue-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isCurrent && "border-connect-me-blue-3 font-medium text-connect-me-blue-3",
                  )}
                >
                  <span className="w-6 shrink-0 tabular-nums">{index + 1}.</span>
                  <span>{section.title}</span>
                </a>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0 max-w-3xl divide-y divide-border">
        {sections.map((section, index) => (
          <section
            key={ids[index]}
            id={ids[index]}
            aria-labelledby={`${ids[index]}-title`}
            // The last section is tall enough that the ones before it can still reach the top.
            className="scroll-mt-16 py-10 last:min-h-[85vh] lg:scroll-mt-0 lg:first:pt-0"
          >
            <h2
              id={`${ids[index]}-title`}
              className="mb-5 text-2xl font-semibold tracking-tight text-connect-me-blue-4"
            >
              {section.title}
            </h2>
            <ManualMarkdown>{section.body}</ManualMarkdown>
          </section>
        ))}
      </div>
    </div>
  );
}
