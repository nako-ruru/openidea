import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Branch } from "@/bindings";
import { registerAction } from "@/platform/actions";
import type { MenuItem } from "@/ui";
import { branchMenu } from "../branchMenu";

const branch = (name: string, opts: Partial<Branch> = {}): Branch => ({
  name,
  remote: false,
  current: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  lastCommitMs: 0,
  commit: "c0ffee",
  ...opts,
});

const runCopy = (items: MenuItem[]) => {
  const item = items.find((i) => "label" in i && i.label === "Copy Branch Name");
  if (!item || !("run" in item) || !item.run) throw new Error("no Copy Branch Name item");
  item.run();
};

describe("branchMenu Copy Branch Name", () => {
  const writeText = vi.fn(async (_text: string) => undefined);
  const hint = vi.fn();
  const disposers: Array<() => void> = [];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("navigator", { clipboard: { writeText }, userAgent: navigator.userAgent });
    disposers.push(registerAction({ id: "editor.showHint", title: "Hint", run: ({ arg }) => hint(arg) }));
  });

  afterEach(() => {
    disposers
      .splice(0)
      .reverse()
      .forEach((dispose) => dispose());
    vi.unstubAllGlobals();
  });

  it("copies a local branch's own name", async () => {
    runCopy(branchMenu(branch("feature"), "main", undefined, { repo: "/w" }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("feature"));
    await vi.waitFor(() => expect(hint).toHaveBeenCalledWith({ text: "Copied feature" }));
  });

  it("copies a remote branch's name with its remote prefix", async () => {
    runCopy(branchMenu(branch("origin/dev", { remote: true }), "main", undefined, { repo: "/w" }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("origin/dev"));
  });

  it("copies the current branch's name", async () => {
    runCopy(branchMenu(branch("main", { current: true }), "main", undefined, { repo: "/w" }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("main"));
  });
});
