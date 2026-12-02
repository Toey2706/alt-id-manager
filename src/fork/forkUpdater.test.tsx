import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@tauri-apps/api/core", async () => (await import("../test-utils/tauriMocks")).tauriCoreMock());

import { ForkUpdateBanner, ForkUpdateSettingsRow } from "./ForkUpdater";
import { invokeMock, resetTauriMocks, setInvokeMap } from "../test-utils/tauriMocks";

beforeEach(() => resetTauriMocks());
afterEach(cleanup);

const UPDATE = { version: "1.0.1", currentVersion: "1.0.0", notes: null, date: null };

describe("Alt ID Manager updater", () => {
  it("shows nothing at start when there is no update", async () => {
    setInvokeMap({ fork_update_check: null });
    render(<ForkUpdateBanner />);
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("fork_update_check"));
    expect(screen.queryByTestId("fork-update-banner")).toBeNull();
  });

  it("offers a newer version and installs it only when asked", async () => {
    setInvokeMap({ fork_update_check: UPDATE, fork_update_install: null });
    render(<ForkUpdateBanner />);
    expect(await screen.findByTestId("fork-update-banner")).toHaveTextContent("1.0.0 → 1.0.1");
    expect(invokeMock).not.toHaveBeenCalledWith("fork_update_install");
    await userEvent.click(screen.getByRole("button", { name: "Update now" }));
    expect(invokeMock).toHaveBeenCalledWith("fork_update_install");
  });

  it("Later hides the banner", async () => {
    setInvokeMap({ fork_update_check: UPDATE });
    render(<ForkUpdateBanner />);
    await userEvent.click(await screen.findByRole("button", { name: "Later" }));
    expect(screen.queryByTestId("fork-update-banner")).toBeNull();
  });

  it("Settings says when it is already the latest version", async () => {
    setInvokeMap({ fork_update_check: null });
    render(<ForkUpdateSettingsRow />);
    await userEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText("You have the latest version")).toBeInTheDocument();
  });
});
