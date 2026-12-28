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
  for (const { id } of rooms.length ? rooms : []) {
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
  const sample = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
Test Tutor: This is a made-up transcript.

2
00:00:05.000 --> 00:00:08.000
Test Student: Nobody was recorded.
`;
  must(
    await supabase.storage.from(BUCKET).upload(path, new Blob([sample], { type: "text/vtt" }), {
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
  const fileId = await send(session, args.includes("--review"));
  const match = await addSample(fileId);
  console.log(`Saved as "${match}". Open ${new URL("/dashboard/transcripts", APP_URL)}`);
}

await main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
