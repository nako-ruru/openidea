import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Commit, LogDetails } from "@/bindings";

vi.mock("../logDetails", () => ({
  useCommitDetails: () => ({
    details: {
      message: "Fix",
      containingBranches: ["main", "origin/dev"],
      signature: "N",
      signer: "",
      key: "",
      fingerprint: "",
    } satisfies LogDetails,
    error: false,
  }),
}));

import { registerAction } from "@/platform/actions";
import { ContextMenuHost } from "@/ui";
import { CommitMessage } from "../log/CommitMessage";

const commit: Commit = {
  id: "f".repeat(40),
  shortId: "ffffffff",
  parents: [],
  author: "A",
  email: "a@example.com",
  timeMs: 0,
  summary: "Fix",
  message: "Fix",
  refs: [],
};

const writeText = vi.fn(async (_text: string) => undefined);
const hint = vi.fn();
const disposers: Array<() => void> = [];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("navigator", { clipboard: { writeText }, userAgent: navigator.userAgent });
  disposers.push(
    registerAction({
      id: "editor.showHint",
      title: "Hint",
      run: ({ arg }) => hint(arg),
    }),
  );
});

afterEach(() => {
  disposers
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose());
  vi.unstubAllGlobals();
});

describe("containing branches", () => {
  it("copies the right-clicked branch from its context menu", async () => {
    render(
      <>
        <CommitMessage commit={commit} />
        <ContextMenuHost />
      </>,
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: "origin/dev" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Copy Branch Name" }));
    await waitFor(() => expect(hint).toHaveBeenCalledWith({ text: "Copied origin/dev" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith("origin/dev");
  });

  it("keeps a plain click navigating to the branch", () => {
    const goToLink = vi.fn();
    render(<CommitMessage commit={commit} goToLink={goToLink} />);
    fireEvent.click(screen.getByRole("button", { name: "main" }));
    expect(goToLink).toHaveBeenCalledWith("main", null);
  });
});
