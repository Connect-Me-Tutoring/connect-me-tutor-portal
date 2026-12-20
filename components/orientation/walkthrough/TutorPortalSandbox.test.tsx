import { renderToStaticMarkup } from "react-dom/server";
import { IntlWrapper } from "@/lib/test-utils/intl";
import { STATUS } from "react-joyride";
import { describe, expect, it } from "vitest";

import { isGuidedSandboxInteraction, TutorPortalSandbox } from "./TutorPortalSandbox";

describe("TutorPortalSandbox", () => {
  it("renders an isolated tutor practice environment with mock data", () => {
    const markup = renderToStaticMarkup(
      <IntlWrapper>
        <TutorPortalSandbox />
      </IntlWrapper>,
    );

    expect(markup).toContain("Exit walkthrough");
    expect(markup).toContain("Taylor Morgan");
    expect(markup).toContain("Jordan Lee");
    expect(markup).toContain('data-tour="practice-sidebar"');
    expect(markup).toContain('data-tour="session-actions"');
    expect(markup).toContain("Session Exit Form");
    expect(markup).toContain("best viewed on a larger screen");
    expect(markup).not.toContain("bg-connect-me-blue-5");
    expect(markup).toContain('href="/orientation"');
    expect(markup).not.toContain("supabase");
    expect(markup).not.toContain("/api/");
  });

  it("unlocks the practice navigation when the guided tour ends", () => {
    expect(isGuidedSandboxInteraction(STATUS.RUNNING, "open-students")).toBe(true);
    expect(isGuidedSandboxInteraction(STATUS.RUNNING, "finish")).toBe(false);
    expect(isGuidedSandboxInteraction(STATUS.FINISHED, undefined)).toBe(false);
    expect(isGuidedSandboxInteraction(STATUS.SKIPPED, undefined)).toBe(false);
  });

  it("renders the practice portal in Spanish", () => {
    const markup = renderToStaticMarkup(
      <IntlWrapper locale="es">
        <TutorPortalSandbox />
      </IntlWrapper>,
    );
    expect(markup).toContain("Salir del recorrido");
    expect(markup).toContain("Sesiones activas");
    expect(markup.toLowerCase()).toContain("mis estudiantes");
    expect(markup).not.toContain("Active Sessions");
  });
});
