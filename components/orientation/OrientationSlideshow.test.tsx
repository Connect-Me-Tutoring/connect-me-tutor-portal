import { renderToStaticMarkup } from "react-dom/server";
import { IntlWrapper } from "@/lib/test-utils/intl";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

import { ORIENTATION_SLIDES } from "@/constants/orientation-slides";
import {
  canAdvanceOrientationSlide,
  getOrientationSlideRetrySource,
  OrientationSlideshow,
} from "./OrientationSlideshow";

describe("OrientationSlideshow", () => {
  it("uses the 20 protected orientation slides", () => {
    expect(ORIENTATION_SLIDES).toHaveLength(20);
    expect(ORIENTATION_SLIDES[0]).toBe("/api/orientation/slides/slide-01.webp?v=3");
    expect(
      ORIENTATION_SLIDES.every((slide) =>
        /^\/api\/orientation\/slides\/slide-(0[1-9]|1\d|20)\.webp\?v=\d+$/.test(slide),
      ),
    ).toBe(true);
  });

  it("renders the exact first slide as the primary portal component", () => {
    const markup = renderToStaticMarkup(
      <IntlWrapper>
        <OrientationSlideshow />
      </IntlWrapper>,
    );

    expect(markup).toContain("/api/orientation/slides/slide-01.webp?v=3");
    expect(markup).toContain('alt="Connect Me tutor orientation slide 1 of 20"');
    expect(markup).toContain("1 / 20");
    expect(markup).not.toContain("transcript");
  });

  it("provides restart and optional fullscreen controls", () => {
    const markup = renderToStaticMarkup(
      <IntlWrapper>
        <OrientationSlideshow />
      </IntlWrapper>,
    );

    expect(markup).toContain('aria-label="Restart orientation"');
    expect(markup).toContain('aria-label="Enter fullscreen"');
  });

  it("only uses the invisible advance target before the final slide", () => {
    expect(canAdvanceOrientationSlide(0)).toBe(true);
    expect(canAdvanceOrientationSlide(ORIENTATION_SLIDES.length - 2)).toBe(true);
    expect(canAdvanceOrientationSlide(ORIENTATION_SLIDES.length - 1)).toBe(false);
  });

  it("creates a cache-busting URL when a failed slide is retried", () => {
    expect(getOrientationSlideRetrySource("/slide.webp", 0)).toBe("/slide.webp");
    expect(getOrientationSlideRetrySource("/slide.webp", 2)).toBe("/slide.webp?retry=2");
    expect(getOrientationSlideRetrySource("/slide.webp?v=3", 2)).toBe("/slide.webp?v=3&retry=2");
  });
});
