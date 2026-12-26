"use client";
import { supabase } from "@/lib/supabase/client";
import type { Session, Meeting } from "@/types";
import { tableToInterfaceMeetings } from "../../utils/type-utils";
import { getAvailableSessionRooms } from "./occupancy.server.actions";

export async function getMeeting(meetingId: string): Promise<Meeting | null> {
  try {
    // Fetch meeting details from Supabase
    const { data, error } = await supabase
      .from("Meetings")
      .select(
        `
          id,
          meeting_id,
          link,
          password,
          created_at,
          name
        `,
      )
      .eq("id", meetingId)
      .single();

    // Check for errors and log them
    if (error) {
      console.error("Error fetching meeting details:", error.message);
      return null;
    }

    // Check if data exists
    if (!data) {
      return null;
    }

    // Map the fetched data to the Meeting object
    const meeting: Meeting = tableToInterfaceMeetings(data);

    return meeting;
  } catch (error) {
    console.error("Unexpected error in getMeeting:", error);
    return null;
  }
}

export const checkAvailableMeeting = (session: Session, meetings: Meeting[]) =>
  getAvailableSessionRooms(
    { date: session.date, durationHours: session.duration || 1 },
    meetings.map((meeting) => meeting.id),
    session.id || undefined,
  );
