export interface OrientationTrainingClip {
  id: string;
  src: string;
}

export const ORIENTATION_TRAINING_CLIPS: readonly OrientationTrainingClip[] = [
  {
    id: "productive-wait-time",
    src: "/api/orientation/videos/clip-01-productive-wait-time.mp4",
  },
  {
    id: "check-and-release",
    src: "/api/orientation/videos/clip-02-check-and-release.mp4",
  },
  {
    id: "diagnose-student-thinking",
    src: "/api/orientation/videos/clip-03-diagnose-student-thinking.mp4",
  },
  {
    id: "target-the-misconception",
    src: "/api/orientation/videos/clip-04-target-the-misconception.mp4",
  },
  {
    id: "use-guided-analogy",
    src: "/api/orientation/videos/clip-05-use-guided-analogy.mp4",
  },
  {
    id: "near-miss-to-success",
    src: "/api/orientation/videos/clip-06-turn-near-miss-into-success.mp4",
  },
  {
    id: "normalize-uncertainty",
    src: "/api/orientation/videos/clip-07-normalize-uncertainty.mp4",
  },
  {
    id: "plan-follow-up",
    src: "/api/orientation/videos/clip-08-plan-follow-up.mp4",
  },
] as const;

export const ORIENTATION_TRAINING_VIDEO_FILES = ORIENTATION_TRAINING_CLIPS.map(
  (clip) => clip.src.split("/").at(-1)!,
);