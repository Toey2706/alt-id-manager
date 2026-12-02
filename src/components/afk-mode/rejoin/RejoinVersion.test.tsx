import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../../store", async () => (await import("../../../test-utils/renderWithStore")).storeModuleMock());
vi.mock("@tauri-apps/api/core", async () => (await import("../../../test-utils/tauriMocks")).tauriCoreMock());
vi.mock("@tauri-apps/api/event", async () => (await import("../../../test-utils/tauriMocks")).tauriEventMock());

import { RejoinVersionRow, versionLabel } from "./RejoinVersion";
import { renderWithStore } from "../../../test-utils/renderWithStore";
import { resetTauriMocks, setInvokeMap } from "../../../test-utils/tauriMocks";

const OLD = { channel: "LIVE", versionHash: "version-abc12345ff", installPath: "C:/v/1", displayVersion: "0.650", userLabel: null };
const MINE = { channel: "LIVE", versionHash: "version-def67890aa", installPath: "C:/v/2", displayVersion: null, userLabel: "My build" };

beforeEach(() => {
  resetTauriMocks();
  setInvokeMap({ versions_list_installed: [OLD, MINE] });
});
afterEach(cleanup);

describe("Auto Rejoin version", () => {
  it("lists the installed versions and saves the one picked", async () => {
    const { store } = renderWithStore(<RejoinVersionRow />);
    await userEvent.click(screen.getByRole("button", { name: "Roblox Versions" }));
    await userEvent.click(await screen.findByRole("button", { name: "My build" }));
    expect(store.updateSetting).toHaveBeenCalledWith("General", "BottingRobloxVersion", "LIVE:version-def67890aa");
  });

  it("names a build by its label, its version number or its hash", () => {
    expect(versionLabel(MINE)).toBe("My build");
    expect(versionLabel(OLD)).toBe("LIVE · 0.650");
    expect(versionLabel({ ...OLD, displayVersion: null })).toBe("LIVE · abc12345");
  });
});
