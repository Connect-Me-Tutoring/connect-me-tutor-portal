import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ChatPageHeaderProps {
  title: string;
  back: { href: string; label: string };
}

export function ChatPageHeader({ title, back }: ChatPageHeaderProps) {
  return (
    <div className="mb-6">
      <Button asChild variant="link" className="h-auto p-0 text-connect-me-blue-3">
        <Link href={back.href}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          {back.label}
        </Link>
      </Button>
      <h1 className="mt-2 text-2xl font-bold">{title}</h1>
    </div>
  );
}
