import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../store", async () => (await import("../../test-utils/renderWithStore")).storeModuleMock());
vi.mock("../../pro/edition", () => ({ IS_PRO_BUILD: false }));
vi.mock("../../fork/flags", () => ({ FORK_FEATURES: true, forkImplements: () => true }));

import { WindowSizeSection } from "./WindowSizeSection";
import { setStore } from "../../test-utils/renderWithStore";

afterEach(cleanup);

function access(values: Record<string, string>) {
  const get = (_section: string, key: string, fallback = "") => values[key] ?? fallback;
  return {
    get,
    getBool: (section: string, key: string) => get(section, key) === "true",
    getNumber: (section: string, key: string, fallback: number) => Number(get(section, key, String(fallback))),
    set: vi.fn(),
    setBool: vi.fn(),
    setNumber: vi.fn(),
  };
}

describe("Best size for each monitor in Alt ID Manager", () => {
  it("saves a 200 pixel size instead of clamping it to the former minimum", async () => {
    setStore({});
    const s = access({ OverrideClientWindowSize: "true", ClientWindowWidth: "320", ClientWindowHeight: "240" });
    render(<WindowSizeSection s={s as never} isWindows />);
    for (const [label, key] of [["Window Width", "ClientWindowWidth"], ["Window Height", "ClientWindowHeight"]]) {
      const input = screen.getByLabelText(label);
      await userEvent.clear(input);
      await userEvent.type(input, "200");
      await userEvent.tab();
      expect(s.setNumber).toHaveBeenLastCalledWith("General", key, 200);
    }
  });

  it("is a real switch that saves GridAutoFit, and turns off width and height", async () => {
    setStore({});
    const s = access({ GridAutoFit: "true", OverrideClientWindowSize: "true" });
    render(<WindowSizeSection s={s as never} isWindows />);
    expect(screen.queryByTestId("pro-locked-setting-best_window_size")).toBeNull();
    const toggle = screen.getByRole("switch", { name: /Best size for each monitor/ });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Window Width")).toBeDisabled();
    await userEvent.click(toggle);
    expect(s.setBool).toHaveBeenCalledWith("General", "GridAutoFit", false);
  });
});
