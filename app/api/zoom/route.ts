import { NextRequest, NextResponse } from "next/server";
import { config } from "@/config";
import { logZoomMetadata } from "@/lib/actions/zoom.server.actions";
import { logEvent } from "@/lib/posthog";
import { logUnauthorizedAccess } from "@/lib/security/log-unauthorized-access";
import { answerZoomUrlValidation, safeEqual } from "@/lib/security/zoom-webhook";
// import { logZoomMetadata } from "@/lib/actions/zoom.server.actions";
// import { getActiveSessionFromMeetingID } from "@/lib/actions/session/session.server.actions";

// Use a single signing secret for all Zoom webhooks
const validationSecret = config.zoom.ZOOM_WEBHOOK_SECRET;

export async function POST(req: NextRequest) {
  const body = await req.json();

  if (!validationSecret) {
    return NextResponse.json(
      {
        err: "Webhook secret not configured",
      },
      { status: 500 },
    );
  }

  //  Handle Zoom's URL validation challenge
  if (body.event === "endpoint.url_validation") {
    const validation = answerZoomUrlValidation(body.payload?.plainToken, validationSecret);
    if (!validation) {
      return NextResponse.json({ error: "Missing or invalid plainToken" }, { status: 400 });
    }
    return NextResponse.json(validation);
  }
  // Verify authorization header from Zoom
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !safeEqual(authHeader, `Bearer ${validationSecret}`)) {
    await logUnauthorizedAccess(req, "zoom");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // console.log("Authorization header verified");

  // Handle actual Zoom events
  const event = body?.event;
  const payload = body?.payload;

  // const session = await getActiveSessionFromMeetingID(params.meeting);

  switch (event) {
    case "meeting.started":
      // console.log("Meeting started:", payload?.object?.id);
      break;

    case "meeting.participant_joined":
      {
        const participant = payload?.object?.participant;
        // console.log("JOINED: ", participant);

        await logZoomMetadata({
          session_id: null,
          zoom_meeting_uuid: payload?.object?.uuid ?? null,
          participant_id: participant?.user_id || "",
          name: participant?.user_name || "Unknown",
          email: participant?.email || null,
          action: "joined",
          timestamp: participant?.join_time ?? new Date().toISOString(),
        });
      }
      break;

    case "meeting.participant_left":
      {
        const participant = payload?.object?.participant;

        await logZoomMetadata({
          session_id: null,
          zoom_meeting_uuid: payload?.object?.uuid ?? null,
          participant_id: participant?.user_id || "",
          name: participant?.user_name || "Unknown",
          email: participant?.email || null,
          action: "left",
          timestamp: participant?.leave_time ?? new Date().toISOString(),
        });

        // console.log("Participant left:", participant?.user_name);
      }
      break;

    default:
      await logEvent("zoom_unhandled_event", { event });
  }

  return NextResponse.json({ status: "received" });
}
