// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { SubjectsOfInterestField } from "./SubjectsOfInterestField";

function Harness({ title }: { title?: string }) {
  const [subjects, setSubjects] = useState<string[]>([]);
  return <SubjectsOfInterestField subjects={subjects} onChange={setSubjects} title={title} />;
}

const pick = (subject: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Subject of interest" }), {
    key: "Enter",
  });
  fireEvent.keyDown(screen.getByRole("option", { name: subject }), { key: "Enter" });
};

describe("SubjectsOfInterestField", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {};
  });
  afterEach(cleanup);

  it("adds a listed subject as soon as it is picked, and removes it", () => {
    render(<Harness />);
    pick("Science");
    fireEvent.click(screen.getByRole("button", { name: "Remove Science" }));
    expect(screen.queryByRole("button", { name: "Remove Science" })).toBeNull();
  });

  it("adds a typed subject with the add button", () => {
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Add subject" })).toBeNull();
    pick("Other");
    fireEvent.change(screen.getByLabelText("Other subject"), { target: { value: " Chess " } });
    fireEvent.click(screen.getByRole("button", { name: "Add subject" }));
    expect(screen.getByRole("button", { name: "Remove Chess" })).toBeTruthy();
  });

  it("renders no heading when the title is empty", () => {
    render(<Harness title="" />);
    expect(screen.queryByRole("heading")).toBeNull();
  });
});
