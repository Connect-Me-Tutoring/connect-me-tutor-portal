"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

/** Desktop contents: one row of section links that scrolls sideways to follow the reader. */
function SectionNav({
  sections,
  ids,
  currentId,
}: {
  sections: TutorManualSection[];
  ids: string[];
  currentId: string;
}) {
  const rowRef = useRef<HTMLOListElement>(null);
  const [canScroll, setCanScroll] = useState({ left: false, right: false });

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const update = () => {
      const left = row.scrollLeft > 1;
      const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      setCanScroll((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };

    update();
    row.addEventListener("scroll", update, { passive: true });
    // Collapsing the sidebar or loading a font changes these widths without a window resize.
    const observer = new ResizeObserver(update);
    observer.observe(row);
    for (const item of row.children) observer.observe(item);
    return () => {
      row.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [sections]);

  // Center the current link. Only the row moves, so this can't disturb the page's own scrolling.
  useEffect(() => {
    const row = rowRef.current;
    const link = row?.querySelector<HTMLElement>("[aria-current]");
    if (!row || !link) return;
    const offset = link.getBoundingClientRect().left - row.getBoundingClientRect().left;
    row.scrollLeft += offset - (row.clientWidth - link.offsetWidth) / 2;
  }, [currentId]);

  const scrollRow = (direction: 1 | -1) => {
    const row = rowRef.current;
    if (row) row.scrollLeft += direction * row.clientWidth * 0.7;
  };

  return (
    <nav aria-label="Manual contents" className="hidden items-center gap-1 lg:flex">
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        aria-label="Show earlier sections"
        disabled={!canScroll.left}
        onClick={() => scrollRow(-1)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <ol
        ref={rowRef}
        className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden"
      >
        {sections.map((section, index) => {
          const isCurrent = ids[index] === currentId;
          return (
            <li key={ids[index]} className="shrink-0">
              <a
                href={`#${ids[index]}`}
                aria-current={isCurrent ? "location" : undefined}
                className={cn(
                  "block whitespace-nowrap border-b-2 border-transparent px-3 py-3 text-sm font-medium text-connect-me-gray-2 transition-colors hover:text-connect-me-blue-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isCurrent && "border-connect-me-blue-3 text-connect-me-blue-3",
                )}
              >
                {section.title}
              </a>
            </li>
          );
        })}
      </ol>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        aria-label="Show later sections"
        disabled={!canScroll.right}
        onClick={() => scrollRow(1)}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </nav>
  );
}

/** The read-only manual: one continuous page under a contents bar that stays in view. */
export default function TutorManualView({ sections }: { sections: TutorManualSection[] }) {
  const ids = useMemo(() => tutorManualSectionIds(sections), [sections]);
  const currentId = useCurrentSection(ids);
  const currentIndex = Math.max(ids.indexOf(currentId), 0);

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-4 border-b border-border bg-background px-4 py-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:p-0">
        <SectionNav sections={sections} ids={ids} currentId={currentId} />
        {/* A menu rather than a Select, which ignores picking the section you're already in. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="w-full justify-between px-3 font-normal lg:hidden">
              <span className="truncate">
                <span className="sr-only">Jump to a section, current: </span>
                {currentIndex + 1}. {sections[currentIndex]?.title}
              </span>
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-[var(--radix-dropdown-menu-trigger-width)]">
            <DropdownMenuRadioGroup
              value={currentId}
              onValueChange={(id) => document.getElementById(id)?.scrollIntoView()}
            >
              {sections.map((section, index) => (
                <DropdownMenuRadioItem key={ids[index]} value={ids[index]}>
                  {index + 1}. {section.title}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="divide-y divide-border">
        {sections.map((section, index) => (
          <section
            key={ids[index]}
            id={ids[index]}
            aria-labelledby={`${ids[index]}-title`}
            // The last section is tall enough that the ones before it can still reach the top.
            className="scroll-mt-16 py-10 last:min-h-[85vh] lg:scroll-mt-11"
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
