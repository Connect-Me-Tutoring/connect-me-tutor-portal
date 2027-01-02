import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migration = readFileSync(
  "supabase/migrations/20261228000000_session_transcripts.sql",
  "utf8",
);
const [a, b] = ["00000000-0000-0000-0000-00000000000a", "00000000-0000-0000-0000-00000000000b"];
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;
    create table public."Sessions"(id uuid primary key);
    insert into public."Sessions" values ('${a}'), ('${b}');
  `);
  await db.exec(migration);
  await db.exec(migration); // safe to run again
  await db.exec(`
    insert into public.session_transcripts
      (zoom_file_id, zoom_meeting_uuid, zoom_meeting_number, session_id, candidate_session_ids, match_status)
    values ('matched', 'u', '1', '${a}', '{}', 'matched'),
      ('review', 'u', '1', null, '{${a},${b}}', 'needs_review');
  `);
});
afterAll(() => db.close());

const rows = async () =>
  (
    await db.query(
      `select zoom_file_id as file, session_id, cardinality(candidate_session_ids) as candidates,
         delete_requested_at is not null as doomed
       from public.session_transcripts order by zoom_file_id`,
    )
  ).rows;

describe("session_transcripts migration", () => {
  it.each(["anon", "authenticated"])("gives %s no access", async (role) => {
    await db.exec(`set role ${role}`);
    await expect(db.query("select * from public.session_transcripts")).rejects.toThrow(
      "permission denied",
    );
    await db.exec("reset role");
  });

  it("queues transcripts for removal as their sessions are deleted", async () => {
    await db.query(`delete from public."Sessions" where id = $1`, [a]);
    expect(await rows()).toEqual([
      { file: "matched", session_id: null, candidates: 0, doomed: true },
      { file: "review", session_id: null, candidates: 1, doomed: false },
    ]);
    await db.query(`delete from public."Sessions" where id = $1`, [b]);
    expect((await rows())[1]).toMatchObject({ candidates: 0, doomed: true });
  });
});
