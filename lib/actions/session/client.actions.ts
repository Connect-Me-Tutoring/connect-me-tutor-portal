"use client";

import type { Session } from "@/types";
import type { Database } from "@/types/database.types";
import { supabase } from "@/lib/supabase/client";
import toast from "react-hot-toast";
import { getStudentFromSession } from "../profile/client.actions";
import { Table } from "../../supabase/tables";
import { tableToInterfaceSessions } from "../../utils/type-utils";

type SessionStatus = Database["public"]["Enums"]["session_status"];

export async function getStudentSessions(
  profileId: string,
  params?: {
    startDate?: string;
    endDate?: string;
    status?: SessionStatus | SessionStatus[];
    orderBy?: string;
    ascending?: boolean;
  },
): Promise<Session[]> {
  const { startDate, endDate, status, orderBy, ascending } = params ? params : {};

  let query = supabase
    .from(Table.Sessions)
    .select(
      `
      *,
      student:Profiles!student_id(*),
      tutor:Profiles!tutor_id(*),
      meeting:Meetings!meeting_id(*)
    `,
    )
    .eq("student_id", profileId);

  if (startDate) {
    query = query.gte("date", startDate);
  }
  if (endDate) {
    query = query.lte("date", endDate);
  }

  if (status) {
    if (Array.isArray(status)) {
      query = query.in("status", status);
    } else {
      query = query.eq("status", status);
    }
  }

  if (orderBy && ascending !== undefined) {
    query = query.order(orderBy, { ascending });
  }

  const { data, error } = await query;

  if (error) {
    console.error("Error fetching student sessions:", error.message);
    throw error;
  }

  // Map the result to the Session interface
  const sessions: Session[] = data
    .filter((session) => session.meeting && session.tutor_id && session.student_id)
    .map((session: any) => tableToInterfaceSessions(session));

  return sessions;
}

export async function getTutorSessions(
  profileId: string,
  params: {
    startDate?: string;
    endDate?: string;
    status?: SessionStatus | SessionStatus[];
    orderBy?: string;
    ascending?: boolean;
  },
): Promise<Session[]> {
  const { startDate, endDate, status, orderBy, ascending } = params ? params : {};

  let query = supabase
    .from(Table.Sessions)
    .select(
      `
     *,
     meeting:Meetings!meeting_id(*),
     student:Profiles!student_id(*),
     tutor:Profiles!tutor_id(*)
    `,
    )
    .eq("tutor_id", profileId);

  if (startDate) {
    query = query.gte("date", startDate);
  }
  if (endDate) {
    query = query.lte("date", endDate);
  }

  if (status) {
    if (Array.isArray(status)) {
      query = query.in("status", status);
    } else {
      query = query.eq("status", status);
    }
  }

  if (orderBy && ascending !== undefined) {
    query = query.order(orderBy, { ascending });
  }

  const { data, error } = await query;

  if (error) {
    console.error("Error fetching student sessions:", error.message);
    throw error;
  }

  // Map the result to the Session interface
  const sessions: Session[] = data
    .filter((data) => data.meeting && data.student && data.tutor)
    .map((session: any) => tableToInterfaceSessions(session));

  return sessions;
}

export async function getSessionTimePassed(sessionId: string): Promise<number> {
  const { data } = await supabase
    .from("Sessions")
    .select("date")
    .eq("id", sessionId)
    .single()
    .throwOnError();
  if (!data || !data.date) throw new Error("Session Date Not Found");
  const sessionDate: Date = new Date(data.date);
  const now: Date = new Date();
  const diff = now.getTime() - sessionDate.getTime();
  return diff;
}

export async function getAllSessions(
  startDate?: string,
  endDate?: string,
  orderBy?: string,
  ascending?: boolean,
): Promise<Session[]> {
  try {
    let query = supabase.from(Table.Sessions).select(`
      *,
      meeting:Meetings!meeting_id(*),
      student:Profiles!student_id(*),
      tutor:Profiles!tutor_id(*)
    `);

    if (startDate) {
      query = query.gte("date", startDate);
    }
    if (endDate) {
      query = query.lte("date", endDate);
    }

    if (orderBy && ascending !== undefined) {
      query = query.order(orderBy, { ascending });
    }

    const { data, error } = await query;

    if (error) {
      console.error("Error fetching student sessions:", error.message);
      throw error;
    }

    const sessions: Session[] = data
      .filter((session: any) => session.student && session.tutor)
      .map((session: any) => tableToInterfaceSessions(session));

    console.log(sessions.length);
    return sessions;
  } catch (error) {
    console.error("Error fetching sessions", error);
    return [];
  }
}

export async function sendStudentSEFFeedbackEmail(session: Session): Promise<void> {
  try {
    if (!session.tutor) {
      throw new Error("Session has no tutor assigned");
    }
    const { studentName, studentEmail } = getStudentFromSession(session);
    const response = await fetch("/api/admin/email/student-SEF-feedback", {
      method: "POST",
      body: JSON.stringify({
        studentName,
        studentEmail,
        userId: session.tutor.userId,
        sessionDate: session.date,
      }),
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: "Unknown error" }));
      throw new Error(
        errorData.message || `HTTP ${response.status}: Unable to send student SEF feedback email`,
      );
    }

    toast.success("Feedback email sent to student");
  } catch (error) {
    console.error("Unable to send student SEF feedback email", error);
    toast.error("Failed to send feedback email to student");
    throw error;
  }
}
