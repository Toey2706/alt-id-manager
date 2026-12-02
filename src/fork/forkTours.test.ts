import { describe, expect, it, vi } from "vitest";

vi.mock("../pro/edition", () => ({ IS_PRO_BUILD: false }));
vi.mock("./flags", () => ({ FORK_FEATURES: true, forkImplements: () => true }));

import { TOURS } from "../components/tour/tours";
import { FORK_TOUR_TH, forkTourText } from "./forkTours";

describe("Alt ID Manager walkthrough", () => {
  it("explains the new features on their screens", () => {
    const ids = (tour: keyof typeof TOURS) => TOURS[tour].steps.map((s) => s.id);
    expect(ids("accounts")).toContain("fork-account-panel");
    expect(ids("session")).toEqual(expect.arrayContaining(["fork-row-chips", "fork-while-you-play", "fork-history"]));
    expect(ids("windows")).toContain("fork-best-size");
    expect(ids("afk")).toContain("fork-rejoin-version");
    expect(ids("afk")).toContain("fork-rejoin-drop-only");
    expect(ids("afk")).not.toContain("recordings-slots");
    expect(ids("avatars")).toEqual(["fork-avatars-save", "fork-avatars-apply"]);
    expect(ids("groups")).toEqual(["fork-groups-search", "fork-groups-open"]);
    expect(ids("settings")).toContain("fork-settings-new");
  });

  it("never mentions Recordings in the AFK tour", () => {
    const text = TOURS.afk.steps.map((s) => `${s.title} ${s.description}`).join(" ");
    expect(text).not.toMatch(/Recording/);
  });

  it("has Thai for every new line and falls back to English elsewhere", () => {
    for (const tour of Object.values(TOURS)) {
      for (const step of tour.steps.filter((s) => s.id.startsWith("fork-"))) {
        expect(FORK_TOUR_TH[step.title], step.title).toBeTruthy();
        expect(FORK_TOUR_TH[step.description], step.description).toBeTruthy();
      }
    }
    expect(forkTourText("Save a look", "th")).toBe("บันทึกชุด");
    expect(forkTourText("Save a look", "en")).toBe("Save a look");
    expect(forkTourText("Your accounts", "th")).toBeNull();
  });
});
