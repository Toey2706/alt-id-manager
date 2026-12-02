import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../store", async () => (await import("../test-utils/renderWithStore")).storeModuleMock());
vi.mock("@tauri-apps/api/core", async () => (await import("../test-utils/tauriMocks")).tauriCoreMock());
vi.mock("@tauri-apps/api/event", async () => (await import("../test-utils/tauriMocks")).tauriEventMock());
vi.mock("../pro/edition", () => ({ IS_PRO_BUILD: false }));
vi.mock("./flags", () => ({ FORK_FEATURES: true, forkImplements: () => true }));

import { ForkCpuChip, ForkMemoryChip, ForkResourceDefaults } from "./ForkResourceChips";
import { ForkDiscordPage, isDiscordWebhookUrl } from "./ForkDiscordPage";
import { makeAccount, renderWithStore } from "../test-utils/renderWithStore";
import { invokeMock, resetTauriMocks, setInvokeHandler } from "../test-utils/tauriMocks";

const URL_OK = "https://discord.com/api/webhooks/123456/abcdefghijk";

beforeEach(() => resetTauriMocks());
afterEach(cleanup);

describe("Discord webhook address", () => {
  it("accepts only Discord webhooks, like the backend", () => {
    expect(isDiscordWebhookUrl(URL_OK)).toBe(true);
    expect(isDiscordWebhookUrl("https://example.com/api/webhooks/123456/abcdefghijk")).toBe(false);
    expect(isDiscordWebhookUrl("http://discord.com/api/webhooks/123456/abcdefghijk")).toBe(false);
    expect(isDiscordWebhookUrl("https://discord.com.evil.io/api/webhooks/1/abcdefghijk")).toBe(false);
  });
});

describe("ForkDiscordPage", () => {
  it("sends a test message to the saved webhook", async () => {
    setInvokeHandler((cmd) => {
      if (cmd === "get_all_settings") return { Webhook: { Url: URL_OK, Enabled: "true" } };
      return undefined;
    });
    renderWithStore(<ForkDiscordPage active onLeave={() => {}} />);
    await waitFor(() => expect(screen.getByLabelText("Webhook URL")).toHaveValue(URL_OK));
    await userEvent.click(screen.getByRole("button", { name: "Send test message" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("fork_webhook_test", { url: URL_OK }));
    expect(await screen.findByTestId("fork-webhook-test-result")).toHaveTextContent("Test message sent");
  });

  it("does not send without a Discord address", async () => {
    renderWithStore(<ForkDiscordPage active onLeave={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Send test message" }));
    expect(invokeMock).not.toHaveBeenCalledWith("fork_webhook_test", expect.anything());
    expect(screen.getByTestId("fork-webhook-test-result")).toHaveTextContent("Paste the webhook URL first.");
  });
});

describe("resource chips", () => {
  it("memory chip reports the picked limit", async () => {
    const picked = vi.fn();
    renderWithStore(
      <ForkMemoryChip
        name="AltTwo"
        choice={{ own: null, defaultMb: 2048, effectiveMb: 2048 }}
        memory={{ memoryMb: 1500, limitMb: 2048, over: false, trimmedAtMs: null }}
        onChange={picked}
      />
    );
    expect(screen.getByTestId("memory-chip")).toHaveTextContent("1,500 MB / 2 GB");
    await userEvent.click(screen.getByTestId("memory-chip"));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "No limit" }));
    expect(picked).toHaveBeenCalledWith(0);
  });

  it("CPU chip saves the account's own priority and cap", async () => {
    const account = makeAccount({ UserID: 20, Username: "AltTwo" });
    const { store } = renderWithStore(<ForkCpuChip userId={20} name="AltTwo" />, { accounts: [account] });
    await userEvent.click(screen.getByTestId("cpu-chip"));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "CPU priority: Low" }));
    expect(store.updateAccount).toHaveBeenCalledWith(expect.objectContaining({ Fields: expect.objectContaining({ CpuPriority: "low" }) }));
    await userEvent.click(screen.getByTestId("cpu-chip"));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "CPU limit: 10%" }));
    expect(store.updateAccount).toHaveBeenCalledWith(expect.objectContaining({ Fields: expect.objectContaining({ CpuCap: "10" }) }));
  });

  it("defaults write the Optimization settings", async () => {
    const { store } = renderWithStore(<ForkResourceDefaults />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Close a client that stays over its limit" }));
    expect(store.updateSetting).toHaveBeenCalledWith("Optimization", "CloseOverMemoryLimit", "true");
  });
});

describe("ForkHideFromCapture", () => {
  it("asks the backend to apply the choice", async () => {
    const { ForkHideFromCapture } = await import("./ForkHideFromCapture");
    const s = { getBool: () => false, load: vi.fn(async () => {}) } as never;
    renderWithStore(<ForkHideFromCapture s={s} />);
    await userEvent.click(screen.getByRole("switch", { name: /Hide Alt ID Manager from recordings/ }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("fork_set_hide_from_capture", { hide: true }));
  });
});
