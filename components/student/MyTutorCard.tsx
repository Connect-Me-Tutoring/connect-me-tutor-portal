"use client";

import Link from "next/link";
import { MessageCircle, Video } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useSessionTimeZone } from "@/lib/hooks/useSessionTimeZone";
import type { MyTutor } from "@/lib/student/my-tutors.server";
import { formatSessionDate } from "@/lib/utils/timezone";

export function MyTutorCard({ tutor }: { tutor: MyTutor }) {
  const timeZone = useSessionTimeZone();
  const details = [
    {
      label: "Next session",
      value: tutor.nextSession
        ? formatSessionDate(tutor.nextSession.date, timeZone)
        : "None scheduled",
    },
    { label: "Weekly time", value: tutor.weeklyTimes.join("; ") || "Not set yet" },
    { label: "Subjects", value: tutor.subjects.join(", ") || "Not listed" },
    { label: "Languages", value: tutor.languages.join(", ") || "Not listed" },
  ];

  return (
    <Card>
      <CardHeader className="flex-row items-center gap-4 space-y-0">
        <Avatar className="h-14 w-14">
          <AvatarFallback className="bg-connect-me-blue-1 text-lg font-medium text-connect-me-blue-5">
            {tutor.name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <CardTitle className="text-xl">{tutor.name}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          {details.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
      {(tutor.nextSession?.meetingId || tutor.pairingId) && (
        <CardFooter className="flex-wrap gap-2">
          {tutor.nextSession?.meetingId && (
            <Button asChild className="bg-connect-me-blue-3 hover:bg-connect-me-blue-4">
              <Link href={`/meeting/${tutor.nextSession.meetingId}`}>
                <Video className="mr-2 h-4 w-4" />
                Join meeting
              </Link>
            </Button>
          )}
          {tutor.pairingId && (
            <Button asChild variant="outline">
              <Link href={`/dashboard/pairings/${tutor.pairingId}/chat`}>
                <MessageCircle className="mr-2 h-4 w-4" />
                Message
              </Link>
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
