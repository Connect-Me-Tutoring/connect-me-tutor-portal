import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = readFileSync("supabase/migrations/20270101000000_sub_hotline.sql", "utf8");
const tutor = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
const student = "00000000-0000-0000-0000-000000000003";

it("protects membership and returns only available hotline tutors", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create role service_role bypassrls;
      create schema private;
      create schema auth;
      create function private.is_admin() returns boolean language sql as
        $$ select current_setting('test.admin')::boolean $$;
      create function auth.uid() returns uuid language sql as $$ select '${tutor}'::uuid $$;
      create table "Profiles"(id uuid primary key, user_id uuid, role text, status text, email text);
      create table "Sessions"(tutor_id uuid, date timestamptz, duration real, status text);
      grant select on "Profiles", "Sessions" to authenticated, service_role;
      insert into "Profiles" values
        ('${tutor}', '${tutor}', 'Tutor', 'Active', 'a@example.org'),
        ('${other}', null, 'Tutor', 'Inactive', 'b@example.org'),
        ('${student}', null, 'Student', 'Active', null);
      insert into "Sessions" values
        ('${tutor}', '2027-01-02 10:00Z', 1.5, 'Active'),
        ('${tutor}', '2027-01-02 11:30Z', 1, 'Cancelled');
    `);
    await db.exec(migration);
    const add = (id: string) => db.query("insert into sub_hotline(tutor_id) values ($1)", [id]);
    const free = async (start: string, end: string) =>
      (
        await db.query(
          "select * from free_hotline_tutors($1,$2)",
          [start, end].map((t) => "2027-01-02 " + t + "Z"),
        )
      ).rows;
    await db.exec("set role authenticated; set test.admin = 'false'");
    await expect(add(tutor)).rejects.toThrow(/row-level security/);
    await expect(free("09:00", "10:00")).rejects.toThrow(/permission denied/);
    await db.exec("set test.admin = 'true'");
    await expect(add(student)).rejects.toThrow(/row-level security/);
    await add(tutor);
    await add(other);
    expect(
      (await db.query("delete from sub_hotline where tutor_id=$1 returning *", [other])).rows,
    ).toHaveLength(1);
    await add(other);
    await db.exec("set role service_role");
    const available = [{ tutor_id: tutor, email: "a@example.org" }];
    expect(await free("09:00", "10:00")).toEqual(available);
    expect(await free("09:45", "10:15")).toEqual([]);
    expect(await free("11:15", "12:00")).toEqual([]);
    expect(await free("11:30", "12:00")).toEqual(available);
    expect(await free("12:00", "12:00")).toEqual([]);
    await db.exec("set role authenticated; set test.admin = 'false'");
    expect((await db.query("delete from sub_hotline returning tutor_id")).rows).toEqual([
      { tutor_id: tutor },
    ]);
    await db.exec("set role service_role");
    expect(await free("11:30", "12:00")).toEqual([]);
    expect((await db.query("select tutor_id from sub_hotline")).rows).toEqual([
      { tutor_id: other },
    ]);
  } finally {
    await db.close();
  }
}, 15000);
