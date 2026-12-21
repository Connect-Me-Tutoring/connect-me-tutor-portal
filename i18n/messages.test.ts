import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ORIENTATION_TRAINING_CLIPS } from "@/constants/orientation-training-clips";
import { policyQuizQuestions } from "@/constants/policy-quiz";
import { locales, namespaces } from "./config";

function messages(locale: string, namespace: string) {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), "messages", locale, namespace + ".json"), "utf8"),
  );
}

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shape);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, shape(entry)]));
  }
  return typeof value;
}

describe("translation catalogs", () => {
  it.each(locales)("does not contain dotted namespace keys in %s", (locale) => {
    const checkKeys = (value: unknown, path: string) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      for (const [key, child] of Object.entries(value)) {
        expect(key, path).not.toContain(".");
        checkKeys(child, `${path}.${key}`);
      }
    };
    for (const namespace of namespaces) checkKeys(messages(locale, namespace), namespace);
  });

  it.each(namespaces)("%s has matching English and Spanish keys and array lengths", (namespace) => {
    const english = shape(messages("en", namespace));
    for (const locale of locales) expect(shape(messages(locale, namespace))).toEqual(english);
  });

  it.each(locales)("%s has a question and answer for every quiz option", (locale) => {
    const quiz = messages(locale, "tutorPages").quizContent;
    for (const question of policyQuizQuestions) {
      expect(quiz[question.id]?.question).toBeTruthy();
      expect(quiz[question.id]?.explanation).toBeTruthy();
      expect(quiz[question.id]?.options).toHaveLength(question.options.length);
    }
  });

  it.each(locales)("%s has text for every training clip", (locale) => {
    const clips = messages(locale, "orientation").training.clips;
    for (const clip of ORIENTATION_TRAINING_CLIPS) {
      expect(clips[clip.id]?.title).toBeTruthy();
      expect(clips[clip.id]?.reflectionPrompt).toBeTruthy();
      expect(clips[clip.id]?.transcript.length).toBeGreaterThan(0);
    }
  });
});
