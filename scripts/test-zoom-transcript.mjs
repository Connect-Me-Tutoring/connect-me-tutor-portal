/**
 * Pretends to be Zoom, to try transcript collection without turning anything on in Zoom.
 *
 *   npm run dev                                      # in one terminal
 *   node scripts/test-zoom-transcript.mjs            # a transcript that should match
 *   node scripts/test-zoom-transcript.mjs --review   # one that should need review
 *   node scripts/test-zoom-transcript.mjs --clean    # remove the test transcripts
 *
 * Add a session id to use that session, and APP_URL to target another deployment. If there
 * is no session with a Zoom room, it makes a test one, which --clean removes. Reads
 * .env.local and only runs against the dev or a local Supabase.
 */
import crypto from "node:crypto";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd(), true);

const DEV_PROJECT_REF = "kcobwdlcthrozetwfyhl"; // scripts/supabase-projects.sh
const BUCKET = "session-transcripts";
const TABLE = "session_transcripts";
const PREFIX = "test-";
const HOUR = 60 * 60 * 1000;
const TEST_ROOM = { name: "Transcript test room", meeting_id: "999 0001 1122" };
const TUTOR = "Jordan Rivera (Test Tutor)";
const STUDENT = "Sam Lee (Test Student)";

/** Made-up join and leave times, in minutes from the session's start. */
const ATTENDANCE = [
  [TUTOR, "joined", -4],
  [STUDENT, "joined", 2],
  [STUDENT, "left", 31],
  [STUDENT, "joined", 33],
  [STUDENT, "left", 58],
  [TUTOR, "left", 61],
];

/** A made-up lesson: minute, second, speaker, words. Matches the times above. */
const LESSON = [
  [0, 5, TUTOR, "Hi, can you hear me okay?"],
  [2, 10, STUDENT, "Yeah, I can hear you. Sorry, my mic was off."],
  [2, 18, TUTOR, "No problem. How was your week? Did you get your math test back?"],
  [2, 27, STUDENT, "I got a 72. I mostly missed the ones with fractions in them."],
  [2, 36, TUTOR, "That's really useful to know. Let's work on those today."],
  [5, 2, TUTOR, "Try this one: x over three, plus two, equals seven. What would you do first?"],
  [5, 14, STUDENT, "Um, multiply everything by three?"],
  [5, 20, TUTOR, "You can. What does the two turn into if you do that?"],
  [5, 29, STUDENT, "Oh. Six. So x plus six equals twenty-one."],
  [5, 38, TUTOR, "Exactly. And x is?"],
  [5, 42, STUDENT, "Fifteen."],
  [5, 46, TUTOR, "Nice. Now check it by putting fifteen back in."],
  [5, 55, STUDENT, "Fifteen over three is five, plus two is seven. It works."],
  [17, 8, TUTOR, "This next one has fractions on both sides. Take your time."],
  [17, 40, STUDENT, "I don't know what to multiply by when the bottoms are different."],
  [17, 49, TUTOR, "Look for a number both four and six go into."],
  [18, 5, STUDENT, "Twelve?"],
  [18, 8, TUTOR, "Twelve is perfect. Write out what each side becomes."],
  [30, 41, STUDENT, "I think my internet is, hold on, you're freezing."],
  [33, 15, STUDENT, "Okay, I'm back. It kicked me out."],
  [33, 22, TUTOR, "Welcome back. We had just found that x equals nine."],
  [44, 3, TUTOR, "Now you teach me. Walk me through this one from the start."],
  [44, 15, STUDENT, "First I find the number both bottoms go into, then I multiply every part."],
  [44, 29, TUTOR, "Every part, yes. That's the bit that tripped you up before."],
  [55, 10, TUTOR, "For next time, try numbers one through eight on the worksheet."],
  [55, 21, STUDENT, "Okay. Can we do word problems next week?"],
  [55, 27, TUTOR, "Sure. Bring one from class that you found confusing."],
  [57, 40, STUDENT, "Thanks. Bye!"],
  [57, 44, TUTOR, "Bye, Sam. Good work today."],
];

function sampleVtt() {
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = (total) =>
    `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}.000`;
  const cues = LESSON.map(([minute, second, speaker, words], index) => {
    const start = minute * 60 + second;
    return `${index + 1}\n${stamp(start)} --> ${stamp(start + 4)}\n${speaker}: ${words}`;
  });
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

const {
  NEXT_PUBLIC_SUPABASE_URL: url,
  SUPABASE_SERVICE_ROLE_KEY: key,
  ZOOM_WEBHOOK_SECRET: secret,
  APP_URL = "http://localhost:3000",
} = process.env;

function fail(message) {
  throw new Error(message);
}

let supabase;

function connect() {
  if (!url || !key || !secret) {
    fail("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ZOOM_WEBHOOK_SECRET.");
  }
  const { hostname } = new URL(url);
  if (![`${DEV_PROJECT_REF}.supabase.co`, "localhost", "127.0.0.1"].includes(hostname)) {
    fail(`Refusing to write test data to ${hostname}. Point .env.local at dev.`);
  }
  supabase = createClient(url, key, { auth: { persistSession: false } });
}

const must = ({ data, error }) => (error ? fail(error.message) : data);

async function clean() {
  const rows = must(await supabase.from(TABLE).select("id").like("zoom_file_id", `${PREFIX}%`));
  if (rows.length) {
    must(await supabase.storage.from(BUCKET).remove(rows.map(({ id }) => `${id}.vtt`)));
    must(await supabase.from(TABLE).delete().like("zoom_file_id", `${PREFIX}%`));
  }
  const rooms = must(
    await supabase.from("Meetings").select("id").eq("meeting_id", TEST_ROOM.meeting_id),
  );
  // Attendance rows block deleting their session, so they go first.
  must(
    await supabase.from("zoom_participant_events").delete().like("participant_id", `${PREFIX}%`),
  );
  for (const { id } of rooms) {
    must(await supabase.from("Sessions").delete().eq("meeting_id", id));
    must(await supabase.from("Meetings").delete().eq("id", id).eq("name", TEST_ROOM.name));
  }
  console.log(`Removed ${rows.length} test transcript(s).`);
}

async function findSession(sessionId) {
  let query = supabase
    .from("Sessions")
    .select("id, date, duration, meeting:Meetings!meeting_id!inner(meeting_id)")
    .in("status", ["Active", "Complete"])
    .not("date", "is", null)
    .gt("duration", 0);
  query = sessionId
    ? query.eq("id", sessionId)
    : query.lte("date", new Date().toISOString()).order("date", { ascending: false });
  const [session] = must(await query.limit(1));
  if (session?.meeting?.meeting_id) return session;
  if (sessionId) fail("That session isn't Active or Complete, or it has no Zoom room.");
  return createTestSession();
}

/** Join and leave rows for the test session, once. */
async function addAttendance(session) {
  const existing = must(
    await supabase
      .from("zoom_participant_events")
      .select("id")
      .eq("session_id", session.id)
      .limit(1),
  );
  if (existing.length) return;
  const uuid = `${PREFIX}${crypto.randomUUID()}`;
  must(
    await supabase.from("zoom_participant_events").insert(
      ATTENDANCE.map(([name, action, minutes]) => ({
        session_id: session.id,
        zoom_meeting_uuid: uuid,
        participant_id: name === TUTOR ? `${PREFIX}tutor` : `${PREFIX}student`,
        name,
        action,
        timestamp: new Date(Date.parse(session.date) + minutes * 60 * 1000).toISOString(),
      })),
    ),
  );
}

/** A finished session yesterday, in a made-up room, with no tutor or student. */
async function createTestSession() {
  let [room] = must(
    await supabase.from("Meetings").select("id").eq("meeting_id", TEST_ROOM.meeting_id).limit(1),
  );
  room ??= must(
    await supabase
      .from("Meetings")
      .insert({ ...TEST_ROOM, link: "https://zoom.us/j/99900011122" })
      .select("id")
      .single(),
  );
  const session = must(
    await supabase
      .from("Sessions")
      .insert({
        meeting_id: room.id,
        date: new Date(Date.now() - 24 * HOUR).toISOString(),
        duration: 1,
        status: "Complete",
      })
      .select("id, date, duration")
      .single(),
  );
  console.log("No session with a Zoom room was found, so a test one was created.");
  return { ...session, meeting: { meeting_id: TEST_ROOM.meeting_id } };
}

async function send(session, review) {
  const start = Date.parse(session.date);
  const length = Number(session.duration) * HOUR;
  // For review: a recording that is mostly outside the session it touches.
  const from = review ? start - 2 * length : start;
  const to = review ? start + Math.min(length, HOUR / 3) : start + length;
  const fileId = `${PREFIX}${crypto.randomUUID()}`;
  const times = {
    recording_start: new Date(from).toISOString(),
    recording_end: new Date(to).toISOString(),
  };
  const body = JSON.stringify({
    event: "recording.transcript_completed",
    download_token: "test-token",
    payload: {
      object: {
        id: session.meeting.meeting_id.replace(/\D+/g, ""),
        uuid: `${PREFIX}${crypto.randomUUID()}`,
        start_time: times.recording_start,
        duration: Math.round((to - from) / 60000),
        recording_files: [
          {
            id: fileId,
            file_type: "TRANSCRIPT",
            status: "completed",
            download_url: `https://zoom.us/rec/webhook_download/${fileId}`,
            ...times,
          },
        ],
      },
    },
  });

  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac("sha256", secret).update(`v0:${timestamp}:${body}`);
  const response = await fetch(new URL("/api/zoom/webhooks", APP_URL), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-zm-request-timestamp": timestamp,
      "x-zm-signature": `v0=${signature.digest("hex")}`,
    },
    body,
  }).catch(() => fail(`Nothing answered at ${APP_URL}. Is the app running?`));
  if (!response.ok) fail(`The portal answered ${response.status}. Check its terminal output.`);
  return fileId;
}

const findRow = async (fileId) =>
  must(
    await supabase
      .from(TABLE)
      .select("id, match_status, processing_status")
      .eq("zoom_file_id", fileId)
      .maybeSingle(),
  );

/** The fake file can't come from Zoom, so wait for that to fail, then add a sample. */
async function addSample(fileId) {
  let row = await findRow(fileId);
  if (!row) fail("The portal accepted the message but saved nothing. Check its terminal output.");
  for (let i = 0; i < 30 && ["pending", "processing"].includes(row.processing_status); i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    row = await findRow(fileId);
  }

  const path = `${row.id}.vtt`;
  must(
    await supabase.storage
      .from(BUCKET)
      .upload(path, new Blob([sampleVtt()], { type: "text/vtt" }), {
        contentType: "text/vtt",
        upsert: true,
      }),
  );
  must(
    await supabase
      .from(TABLE)
      .update({
        processing_status: "completed",
        storage_path: path,
        download_url: null,
        download_token: null,
        last_error: null,
      })
      .eq("id", row.id),
  );
  return row.match_status;
}

async function main() {
  connect();
  const args = process.argv.slice(2);
  if (args.includes("--clean")) return clean();
  const session = await findSession(args.find((arg) => !arg.startsWith("--")));
  console.log(`Using session ${session.id} (${session.date})`);
  // Never add made-up attendance to a session this script didn't create.
  const isTest = session.meeting.meeting_id === TEST_ROOM.meeting_id;
  if (isTest) await addAttendance(session);
  const fileId = await send(session, args.includes("--review"));
  const match = await addSample(fileId);
  console.log(`Saved as "${match}". Open ${new URL("/dashboard/transcripts", APP_URL)}`);
  if (isTest) {
    const page = new URL(`/dashboard/session/${session.id}/participation`, APP_URL);
    console.log(`Join and leave times: ${page}`);
  }
}

await main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
