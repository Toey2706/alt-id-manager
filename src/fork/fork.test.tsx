import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../store", async () => (await import("../test-utils/renderWithStore")).storeModuleMock());
vi.mock("@tauri-apps/api/core", async () => (await import("../test-utils/tauriMocks")).tauriCoreMock());
vi.mock("@tauri-apps/api/event", async () => (await import("../test-utils/tauriMocks")).tauriEventMock());
vi.mock("../pro/edition", () => ({ IS_PRO_BUILD: false }));
// The Alt ID Manager build turns the fork features on.
vi.mock("./flags", () => ({
  FORK_FEATURES: true,
  forkImplements: (f: string | undefined) => ["session_history", "drop_report", "auto_reconnect"].includes(f ?? ""),
}));

import { DropReasonsView } from "../components/session/DropReasonsView";
import { ForkGameSessionDetails } from "./ForkGameSessionDetails";
import { ForkChipMenu } from "./ForkChipMenu";
import { makeAccount, renderWithStore } from "../test-utils/renderWithStore";
import { invokeMock, resetTauriMocks, setInvokeHandler } from "../test-utils/tauriMocks";
import type { DropReport, GameSession } from "../types";

const NOW = Date.now();
const accounts = [makeAccount({ UserID: 10, Username: "MainAcc" }), makeAccount({ UserID: 20, Username: "AltTwo" })];

const report: DropReport = {
  periodDays: 7,
  since: NOW - 7 * 86_400_000,
  asOf: NOW,
  total: 3,
  accountsDropped: 2,
  accountsPlayed: 2,
  playMs: 3 * 3_600_000,
  togetherMoments: 1,
  togetherDrops: 2,
  recovered: 1,
  notRecovered: 0,
  lowMemoryDrops: 0,
  categories: [
    {
      category: "network",
      count: 2,
      together: 2,
      codes: [{ code: 277, count: 2, uncertain: false }],
      accounts: [{ id: 10, count: 1 }],
      games: [],
      message: "Lost connection",
    },
    { category: "kicked", count: 1, together: 0, codes: [], accounts: [{ id: 20, count: 1 }], games: [], message: null },
  ],
  points: [
    { at: NOW - 3_600_000, userId: 10, category: "network", together: true },
    { at: NOW - 3_590_000, userId: 20, category: "network", together: true },
    { at: NOW - 600_000, userId: 20, category: "kicked", together: false },
  ],
  recent: [
    {
      at: NOW - 600_000,
      userId: 20,
      placeId: null,
      region: null,
      category: "kicked",
      uncertain: false,
      code: 267,
      message: null,
      detected: "log",
      inGameMs: 1_800_000,
      othersNearby: 0,
      concurrent: 2,
      freeMemoryMb: null,
      totalMemoryMb: null,
      lowMemory: false,
      dialogTitle: null,
      dialogText: null,
      lastLogError: null,
      ranMs: null,
      crashDump: null,
      afterRejoin: false,
      recovery: "reconnected",
    },
  ],
  diagnosis: null,
  diagnosisLocked: true,
};

beforeEach(() => {
  resetTauriMocks();
  setInvokeHandler((cmd) => (cmd === "get_drop_report" ? report : undefined));
});
afterEach(cleanup);

describe("Alt ID Manager drop report", () => {
  it("asks the backend for the report and shows real numbers instead of the locked preview", async () => {
    renderWithStore(<DropReasonsView />, { accounts });
    expect(await screen.findByText("Top reasons")).toBeInTheDocument();
    expect(screen.queryByTestId("drop-report-locked")).toBeNull();
    expect(invokeMock).toHaveBeenCalledWith("get_drop_report", { periodDays: 7 });
    expect(screen.getByText("Lost connection")).toBeInTheDocument();
    expect(screen.getByText("Each drop")).toBeInTheDocument();
    expect(screen.getByText("Reconnected")).toBeInTheDocument();
    expect(screen.getByText("AltTwo")).toBeInTheDocument();
  });

  it("asks again when another period is picked", async () => {
    renderWithStore(<DropReasonsView />, { accounts });
    await screen.findByText("Top reasons");
    await userEvent.click(screen.getByRole("button", { name: "30 days" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("get_drop_report", { periodDays: 30 }));
  });
});

describe("Alt ID Manager session details", () => {
  it("lists each account of the session with its time and how it ended", () => {
    const session: GameSession = {
      id: "s1",
      placeId: 1,
      startedAt: NOW - 7_200_000,
      endedAt: NOW - 3_600_000,
      ongoing: false,
      accountCount: 2,
      durationMs: 3_600_000,
      playMs: 5_400_000,
      playingAccounts: 2,
      drops: 1,
      rejoins: 0,
      end: "left",
      accounts: [
        { userId: 10, joinedAt: NOW - 7_200_000, leftAt: NOW - 3_600_000, playMs: 3_600_000, drops: 0, rejoins: 0, teleports: 0, servers: [], region: null, end: "left", dropKind: null, reason: null, code: null, message: null },
        { userId: 20, joinedAt: NOW - 5_400_000, leftAt: NOW - 3_600_000, playMs: 1_800_000, drops: 1, rejoins: 0, teleports: 0, servers: [], region: null, end: "dropped", dropKind: null, reason: null, code: 277, message: null },
      ],
    };
    renderWithStore(<ForkGameSessionDetails session={session} asOf={NOW} now={NOW} />, { accounts });
    const list = screen.getByTestId("fork-session-details");
    expect(list).toHaveTextContent("MainAcc");
    expect(list).toHaveTextContent("AltTwo");
    expect(list).toHaveTextContent("Dropped (277)");
    expect(list).toHaveTextContent("1 drop");
  });
});

describe("ForkChipMenu", () => {
  it("opens, reports the picked option and closes", async () => {
    const picked = vi.fn();
    renderWithStore(
      <ForkChipMenu
        ariaLabel="Reconnect"
        menuLabel="Reconnect menu"
        options={[
          { value: "on", label: "On", checked: true },
          { value: "off", label: "Off" },
        ]}
        onSelect={picked}
      >
        Reconnect: on
      </ForkChipMenu>,
      { accounts }
    );
    await userEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Off" }));
    expect(picked).toHaveBeenCalledWith("off");
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
