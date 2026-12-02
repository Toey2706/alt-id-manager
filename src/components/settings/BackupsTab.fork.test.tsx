import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../store", async () => (await import("../../test-utils/renderWithStore")).storeModuleMock());
vi.mock("@tauri-apps/api/core", async () => (await import("../../test-utils/tauriMocks")).tauriCoreMock());
vi.mock("@tauri-apps/api/event", async () => (await import("../../test-utils/tauriMocks")).tauriEventMock());
vi.mock("../../hooks/usePrompt", async () => (await import("../../test-utils/promptMocks")).promptModuleMock());
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn(async () => "3.0.1") }));
vi.mock("../../pro/edition", () => ({ IS_PRO_BUILD: false }));
vi.mock("../../pro/upgradeDialogState", () => ({ openUpgradeDialog: vi.fn() }));
// The Alt ID Manager build: backups are part of the app.
vi.mock("../../fork/flags", () => ({ FORK_FEATURES: true, forkImplements: () => true }));

import { BackupsTab } from "./BackupsTab";
import { openUpgradeDialog } from "../../pro/upgradeDialogState";
import { setStore } from "../../test-utils/renderWithStore";
import { confirmMock, promptMock, resetPromptMocks } from "../../test-utils/promptMocks";
import { invokeMock, resetTauriMocks, setInvokeMap } from "../../test-utils/tauriMocks";
import type { BackupEntry } from "../../types";

const SAVED: BackupEntry = {
  id: "b1",
  fileName: "backup-20260924-100000-before-the-move.zip",
  createdAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
  label: "Before the move",
  sizeBytes: 1024,
  files: ["AccountData.json", "RAMSettings.ini"],
  valid: true,
};

beforeEach(() => {
  resetTauriMocks();
  resetPromptMocks();
  vi.mocked(openUpgradeDialog).mockClear();
  setInvokeMap({
    list_backups: [SAVED],
    backups_info: { dir: "C:/x", portable: false, totalBytes: 1024, count: 1 },
    create_backup: null,
    preview_backup_restore: { accounts: null, accountsHeldBack: false },
    restore_backup: {
      backupId: "b1",
      safetyBackupId: "s1",
      restored: ["RAMSettings.ini"],
      skipped: [],
      accountsReloaded: false,
      requiresRestart: true,
      restartReasons: ["reload:RAMSettings.ini"],
      accounts: null,
      accountsHeldBack: false,
    },
  });
  setStore({});
});
afterEach(cleanup);

describe("Settings › Backups in Alt ID Manager", () => {
  it("creates a backup with the name typed", async () => {
    promptMock.mockResolvedValue("before update");
    render(<BackupsTab active />);
    await screen.findByTestId("backup-b1");
    expect(screen.queryByTestId("backups-pro-hint")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Create backup/ }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("create_backup", { label: "before update", appVersion: expect.anything() })
    );
    expect(openUpgradeDialog).not.toHaveBeenCalled();
  });

  it("restores after confirming", async () => {
    confirmMock.mockResolvedValue(true);
    render(<BackupsTab active />);
    const row = await screen.findByTestId("backup-b1");
    await userEvent.click(within(row).getByRole("button", { name: /Restore/ }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("restore_backup", expect.objectContaining({ id: "b1" })));
    expect(openUpgradeDialog).not.toHaveBeenCalled();
  });
});
