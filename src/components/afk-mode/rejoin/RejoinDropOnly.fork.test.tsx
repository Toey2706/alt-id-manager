import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../../store", async () => (await import("../../../test-utils/renderWithStore")).storeModuleMock());
vi.mock("@tauri-apps/api/core", async () => (await import("../../../test-utils/tauriMocks")).tauriCoreMock());
vi.mock("../../../fork/flags", () => ({ FORK_FEATURES: true, forkImplements: () => true }));

import { TimingCard } from "./RejoinConfig";
import { CyclePanel } from "../RejoinTab";
import { renderWithStore } from "../../../test-utils/renderWithStore";

afterEach(cleanup);

function ctl() {
  return {
    running: false,
    intervalMinutes: 30,
    intervalMaxMinutes: 60,
    intervalRandom: false,
    launchDelaySeconds: 10,
    delayMaxSeconds: 20,
    delayRandom: false,
    setIntervalMinutes: vi.fn(),
    setIntervalMaxMinutes: vi.fn(),
    setIntervalRandom: vi.fn(),
    setLaunchDelaySeconds: vi.fn(),
    setDelayMaxSeconds: vi.fn(),
    setDelayRandom: vi.fn(),
    saveDraft: vi.fn(async () => {}),
  } as never;
}

describe("Auto Rejoin: Only after a drop", () => {
  it("is off by default and keeps the timed rejoin", () => {
    renderWithStore(<TimingCard ctl={ctl()} />, { settings: { General: {} } as never });
    expect(screen.getByRole("switch", { name: "Only after a drop" })).not.toBeChecked();
    expect(screen.getByText("Rejoin every")).toBeInTheDocument();
  });

  it("hides the interval when on, and saves the choice", async () => {
    const { store } = renderWithStore(<TimingCard ctl={ctl()} />, {
      settings: { General: { BottingRejoinOnlyAfterDrop: "true" } } as never,
    });
    const toggle = screen.getByRole("switch", { name: "Only after a drop" });
    expect(toggle).toBeChecked();
    expect(screen.queryByText("Rejoin every")).toBeNull();
    await userEvent.click(toggle);
    expect(store.updateSetting).toHaveBeenCalledWith("General", "BottingRejoinOnlyAfterDrop", "false");
  });

  it("the running cycle shows Only after a drop instead of the interval", () => {
    const running = { ...(ctl() as object), t: (s: string) => s, runningGame: null, status: null, nextRejoinAtMs: null, nowMs: 0 } as never;
    renderWithStore(<CyclePanel ctl={running} />, { settings: { General: { BottingRejoinOnlyAfterDrop: "true" } } as never });
    expect(screen.getByText("Only after a drop")).toBeInTheDocument();
    expect(screen.queryByText("Rejoin every")).toBeNull();
    cleanup();
    renderWithStore(<CyclePanel ctl={running} />, { settings: { General: {} } as never });
    expect(screen.getByText("Rejoin every")).toBeInTheDocument();
  });
});
