import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAnalysis } from "./runner";

const TOTALS = "Overall (all tutors): all_pairs=3 avg_span_days=40.0";
const PER_TUTOR = "Per tutor_id:\ntutor_id\tall_pairs\n3f0c6c1e-tutor\t3";

function serviceReturns(sections: unknown[]) {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ sections, rowsRead: { Sessions: 9 } })));
  vi.stubGlobal("fetch", fetchMock);
}

describe("runAnalysis", () => {
  beforeEach(() => {
    vi.stubEnv("ANALYSIS_SERVICE_URL", "https://analysis.test");
    vi.stubEnv("ANALYSIS_SERVICE_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("drops the per-tutor rows and keeps the totals", async () => {
    serviceReturns([{ kind: "text", title: "Pairings", body: `${TOTALS}\n\n${PER_TUTOR}` }]);

    const result = await runAnalysis("session_span_forgotten_pairs");

    expect(result).toMatchObject({ ok: true, sections: [{ title: "Pairings", body: TOTALS }] });
    expect(JSON.stringify(result)).not.toContain("3f0c6c1e-tutor");
  });

  it("returns nothing when it cannot tell where the per-tutor rows start", async () => {
    serviceReturns([
      { kind: "text", title: "Pairings", body: "3f0c6c1e-tutor\t3" },
      { kind: "table", title: "Pairings", columns: ["tutor_id"], rows: [["3f0c6c1e-tutor"]] },
    ]);

    const result = await runAnalysis("session_span_forgotten_pairs");

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("3f0c6c1e-tutor");
  });

  it("passes other analyses through unchanged", async () => {
    const sections = [{ kind: "text", title: "Population", body: "Students: 10" }];
    serviceReturns(sections);

    expect(await runAnalysis("profile_population_metrics")).toMatchObject({ ok: true, sections });
  });
});
