"use server";

import { requireAuthenticatedProfile } from "@/lib/actions/auth/authz.server";

import { policyQuizQuestions } from "@/constants/policy-quiz";
import {
  appendOrientationQuestionToSheet,
  getOrientationQuestionAssignees,
} from "@/lib/google-sheet";
import { hasTutorOrientationAccess } from "@/lib/orientation/config.server";
import {
  parseOperationsRoster,
  pickNextOperationsMember,
  type OperationsMember,
} from "@/lib/orientation/question-rotation";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const submitQuizPayloadSchema = z
  .object({
    totalQuestions: z.number().int().positive(),
    totalAttempts: z.number().int().positive().max(10_000),
    retries: z.number().int().nonnegative().max(10_000),
    questionsText: z.string().max(4000).nullish(),
  })
  .refine((payload) => payload.totalQuestions === policyQuizQuestions.length, {
    message: "Quiz question count does not match the current orientation quiz.",
  })
  .refine(
    (payload) =>
      payload.totalAttempts >= payload.totalQuestions &&
      payload.retries === payload.totalAttempts - payload.totalQuestions,
    { message: "Quiz attempt statistics are invalid." },
  );

type SubmitQuizPayload = z.infer<typeof submitQuizPayloadSchema>;

/**
 * Persists a quiz completion and sends the tutor's questions to the
 * Operations sheet and a Discord channel via webhook. Each question is
 * assigned to the next Operations member in the rotation, who is recorded in
 * the sheet and pinged in Discord.
 */
export async function submitQuizCompletion(payload: SubmitQuizPayload) {
  const parsedPayload = submitQuizPayloadSchema.parse(payload);
  const { profile, user } = await requireAuthenticatedProfile();
  if (profile.role !== "Tutor") {
    throw new Error("Only tutors can complete the orientation quiz.");
  }
  if (!(await hasTutorOrientationAccess(profile))) {
    throw new Error("Tutor orientation is not enabled.");
  }

  // Completion is a protected field. Authenticate and authorize above, then
  // use the server-only service client because authenticated users cannot
  // update orientation_completed_at directly.
  const supabase = await createAdminClient();

  const tutorName = `${profile.firstName ?? ""} ${profile.lastName ?? ""}`.trim() || "A tutor";

  if (!profile.orientationCompletedAt) {
    const { data: updatedProfile, error: updateError } = await supabase
      .from(Table.Profiles)
      .update({
        orientation_completed_at: new Date().toISOString(),
      })
      .eq("id", profile.id)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();

    if (updateError || !updatedProfile) {
      console.error(
        "Failed to update profile orientation status:",
        updateError ?? "No profile row was updated.",
      );
      throw new Error("Unable to save orientation completion.");
    }

    revalidatePath("/dashboard", "layout");
  }

  const questionsText = parsedPayload.questionsText?.trim();
  if (questionsText) {
    const assignee = await pickQuestionAssignee();

    // Both helpers log their own failures; run them together so neither delays the other.
    await Promise.allSettled([
      appendOrientationQuestionToSheet({
        submittedAt: new Date().toLocaleString("en-US", {
          timeZone: "America/Los_Angeles",
          dateStyle: "medium",
          timeStyle: "short",
        }),
        userName: tutorName,
        userEmail: profile.email ?? "",
        questionText: questionsText,
        quizStats: {
          totalQuestions: parsedPayload.totalQuestions,
          retries: parsedPayload.retries,
        },
        status: "New",
        operationMember: assignee?.name,
      }),
      sendDiscordWebhook(tutorName, questionsText, parsedPayload, assignee),
    ]);
  }

  return { success: true };
}

const ASSIGNEE_LOOKUP_TIMEOUT_MS = 5_000;

/**
 * The sheet's "Operation Member" column is the rotation's memory: the next
 * assignee is whoever follows the most recent name there. If the sheet can't
 * be read, the question still goes out, just without an assignee or ping.
 */
async function pickQuestionAssignee(): Promise<OperationsMember | null> {
  const roster = parseOperationsRoster(process.env.ORIENTATION_QUESTION_ROTATION);
  if (roster.length === 0) {
    console.warn("ORIENTATION_QUESTION_ROTATION not set — posting without an assignee");
    return null;
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    // Don't let a slow Sheets API stall the tutor's submit; fall back to unassigned.
    const history = await Promise.race([
      getOrientationQuestionAssignees(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Timed out reading orientation question rotation")),
          ASSIGNEE_LOOKUP_TIMEOUT_MS,
        );
      }),
    ]);
    return pickNextOperationsMember(history, roster);
  } catch (err) {
    console.error("Failed to read orientation question rotation from sheet:", err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function sendDiscordWebhook(
  tutorName: string,
  question: string,
  stats: SubmitQuizPayload,
  assignee: OperationsMember | null,
) {
  const webhookUrl = process.env.ORIENTATION_QUESTION_WEBHOOK;
  if (!webhookUrl) {
    console.warn("ORIENTATION_QUESTION_WEBHOOK not set — skipping Discord notification");
    return;
  }

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // Mentions only notify from `content`, not from inside an embed.
        content: assignee ? `<@${assignee.discordId}>` : null,
        // Never let tutor-written text trigger @everyone/@here or role pings.
        allowed_mentions: { parse: [], users: assignee ? [assignee.discordId] : [] },
        embeds: [
          {
            title: "New Orientation Quiz Question",
            description: question,
            color: 0x3b82f6,
            fields: [
              {
                name: "Tutor",
                value: tutorName,
                inline: true,
              },
              {
                name: "Quiz Stats",
                value: `${stats.totalQuestions} questions, ${stats.retries} retries`,
                inline: true,
              },
              {
                name: "Submitted",
                value: new Date().toLocaleString("en-US", {
                  timeZone: "America/Los_Angeles",
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
                inline: true,
              },
              {
                name: "Assigned To",
                value: assignee?.name ?? "Unassigned",
                inline: true,
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      console.error(`Discord webhook returned ${res.status}: ${res.statusText}`);
    }
  } catch (err) {
    console.error("Discord webhook failed:", err);
  }
}
