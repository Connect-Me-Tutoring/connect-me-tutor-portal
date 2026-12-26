import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ExternalLink, Info } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

const linkClass =
  "font-medium text-connect-me-blue-3 underline underline-offset-2 hover:text-connect-me-blue-4";

// Headings sit closer to the text they introduce than to the text above, and a heading that is
// itself a link stays plain until hovered so a run of them doesn't read as a list of links.
const headingClass =
  "!mt-8 font-semibold text-connect-me-blue-4 first:!mt-0 [&_a]:font-semibold [&_a]:no-underline hover:[&_a]:underline";

// Section bodies are written by admins in Markdown. Map it onto the portal's shadcn
// components and brand colours so the manual looks like the rest of the portal.
const components: Components = {
  h1: ({ children }) => <h3 className={cn(headingClass, "text-xl")}>{children}</h3>,
  h2: ({ children }) => <h3 className={cn(headingClass, "text-xl")}>{children}</h3>,
  h3: ({ children }) => <h3 className={cn(headingClass, "text-lg")}>{children}</h3>,
  h4: ({ children }) => <h4 className={cn(headingClass, "!mt-6 text-base")}>{children}</h4>,
  p: ({ children }) => <p>{children}</p>,
  ul: ({ children }) => (
    <ul className="list-disc space-y-2 pl-6 marker:text-connect-me-gray-1">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal space-y-2 pl-6 marker:text-connect-me-gray-2">{children}</ol>
  ),
  a: ({ href = "", children }) =>
    href.startsWith("/") || href.startsWith("#") ? (
      <Link href={href} className={linkClass}>
        {children}
      </Link>
    ) : (
      <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
        {children}
        <ExternalLink aria-hidden="true" className="ml-0.5 inline h-3 w-3 align-baseline" />
      </a>
    ),
  blockquote: ({ children }) => (
    <Alert className="border-connect-me-blue-1 bg-connect-me-blue-1/20 pb-3">
      <Info className="h-4 w-4 !text-connect-me-blue-3" />
      <AlertDescription className="space-y-2 text-connect-me-gray-3">{children}</AlertDescription>
    </Alert>
  ),
  hr: () => <hr className="border-border" />,
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">{children}</code>
  ),
  table: ({ children }) => (
    <div className="overflow-hidden rounded-lg border border-border">
      <Table>{children}</Table>
    </div>
  ),
  thead: ({ children }) => <TableHeader className="bg-muted/50">{children}</TableHeader>,
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow className="hover:bg-transparent">{children}</TableRow>,
  th: ({ children }) => (
    <TableHead className="h-10 font-semibold text-connect-me-gray-2">{children}</TableHead>
  ),
  td: ({ children }) => <TableCell className="px-4 py-2.5 align-top">{children}</TableCell>,
  // Images aren't part of the manual; don't let a pasted one load third-party content.
  img: ({ alt }) => <span>{alt}</span>,
};

export default function ManualMarkdown({ children }: { children: string }) {
  return (
    <div className="space-y-4 text-base leading-7 text-connect-me-gray-3">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
