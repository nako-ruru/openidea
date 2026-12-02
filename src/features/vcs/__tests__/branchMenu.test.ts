import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Branch } from "@/bindings";
import { registerAction } from "@/platform/actions";
import type { MenuItem } from "@/ui";
import { branchMenu, tagMenu } from "../branchMenu";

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

const runItem = (items: MenuItem[], label: string) => {
  const item = items.find((i) => "label" in i && i.label === label);
  if (!item || !("run" in item) || !item.run) throw new Error(`no ${label} item`);
  item.run();
};

describe("Copy Branch/Tag Name in context menus", () => {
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

  describe("branchMenu Copy Branch Name", () => {
    it("copies a local branch's own name", async () => {
      runItem(branchMenu(branch("feature"), "main", undefined, { repo: "/w" }), "Copy Branch Name");
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("feature"));
      await vi.waitFor(() => expect(hint).toHaveBeenCalledWith({ text: "Copied feature" }));
    });

    it("copies a remote branch's name with its remote prefix", async () => {
      runItem(
        branchMenu(branch("origin/dev", { remote: true }), "main", undefined, { repo: "/w" }),
        "Copy Branch Name",
      );
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("origin/dev"));
    });

    it("copies the current branch's name", async () => {
      runItem(branchMenu(branch("main", { current: true }), "main", undefined, { repo: "/w" }), "Copy Branch Name");
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("main"));
    });
  });

  describe("tagMenu Copy Tag Name", () => {
    it("copies the tag's name", async () => {
      runItem(tagMenu("v1.2.3", undefined, { repo: "/w", remotes: [] }), "Copy Tag Name");
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("v1.2.3"));
      await vi.waitFor(() => expect(hint).toHaveBeenCalledWith({ text: "Copied v1.2.3" }));
    });

    it("is offered alongside Delete and the push entries", () => {
      const labels = tagMenu("v1.2.3", undefined, { repo: "/w", remotes: ["origin"] })
        .filter((i) => "label" in i && i.label)
        .map((i) => ("label" in i ? i.label : ""));
      expect(labels).toContain("Copy Tag Name");
      expect(labels.indexOf("Copy Tag Name")).toBeLessThan(labels.indexOf("Delete"));
    });
  });
});
