import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../store", async () => (await import("../test-utils/renderWithStore")).storeModuleMock());
vi.mock("@tauri-apps/api/core", async () => (await import("../test-utils/tauriMocks")).tauriCoreMock());
vi.mock("@tauri-apps/api/event", async () => (await import("../test-utils/tauriMocks")).tauriEventMock());

import { ForkOverlayWindow, overlayOpacity } from "./ForkOverlayWindow";
import { ForkOverlaySettings } from "./ForkOverlaySettings";
import { renderWithStore } from "../test-utils/renderWithStore";
import { invokeMock, resetTauriMocks, setInvokeMap } from "../test-utils/tauriMocks";

beforeEach(() => resetTauriMocks());
afterEach(cleanup);

describe("overlay window", () => {
  it("shows AFK mode, the accounts in game and recent drops", async () => {
    setInvokeMap({
      get_all_settings: { Overlay: { Opacity: "80" } },
      get_afk_mode_status: { active: true, accounts: [{}, {}] },
      get_running_instances: [
        { user_id: 10, adopted: false, health: { inGame: true, notResponding: false, drop: null } },
        { user_id: 20, adopted: false, health: { inGame: false, notResponding: false, drop: { code: 277 } } },
      ],
      get_auto_reconnect_status: { entries: [{ userId: 20, phase: "waiting", attempt: 1 }] },
      get_accounts: [
        { UserID: 10, Username: "MainAcc" },
        { UserID: 20, Username: "AltTwo", Alias: "Farm" },
      ],
      get_drop_report: { recent: [{ at: Date.now(), userId: 20, code: 277, category: "network" }] },
    });
    render(<ForkOverlayWindow />);
    await waitFor(() => expect(screen.getByTestId("overlay-running")).toHaveTextContent("MainAcc"));
    expect(screen.getByTestId("overlay-afk")).toHaveTextContent("On · 2");
    expect(screen.getByTestId("overlay-running")).toHaveTextContent("Farm");
    expect(screen.getByTestId("overlay-running")).toHaveTextContent("Reconnecting");
    expect(screen.getByTestId("overlay-drops")).toHaveTextContent("277");
    expect(invokeMock).not.toHaveBeenCalledWith("get_cookie", expect.anything());
  });

  it("closes through the backend", async () => {
    render(<ForkOverlayWindow />);
    await userEvent.click(screen.getByRole("button", { name: "Close overlay" }));
    expect(invokeMock).toHaveBeenCalledWith("fork_overlay_toggle");
  });

  it("keeps the opacity between 30 and 100 %", () => {
    expect(overlayOpacity("10")).toBe(0.3);
    expect(overlayOpacity("100")).toBe(1);
    expect(overlayOpacity("")).toBe(0.9);
  });
});

describe("overlay settings", () => {
  it("opens the overlay and turns the shortcut off", async () => {
    setInvokeMap({ fork_overlay_is_open: false, fork_overlay_toggle: true });
    renderWithStore(<ForkOverlaySettings />);
    await userEvent.click(screen.getByRole("button", { name: "Open overlay" }));
    expect(await screen.findByRole("button", { name: "Close overlay" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: /Keyboard shortcut/ }));
    expect(invokeMock).toHaveBeenCalledWith("fork_overlay_set_shortcut", { on: false });
  });
});
