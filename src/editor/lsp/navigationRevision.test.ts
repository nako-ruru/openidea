import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { commands } from "@/platform/ipc";

const { lspGoto, lspGotoRevision, fsReadText } = vi.hoisted(() => ({
  lspGoto: vi.fn<typeof commands.lspGoto>(),
  lspGotoRevision: vi.fn<typeof commands.lspGotoRevision>(),
  fsReadText: vi.fn<typeof commands.fsReadText>(async () => ({
    status: "error" as const,
    error: { kind: "notFound" as const, message: "not found" },
  })),
}));
vi.mock("@/platform/ipc", async (orig) => {
  const real = await orig<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, lspGoto, lspGotoRevision, fsReadText } };
});
vi.mock("@tauri-apps/api/core", async (orig) => ({
  ...(await orig<object>()),
  Channel: class {
    onmessage = () => {};
  },
}));

const { navigationExtension, gotoTargets } = await import("./navigation");
const { lspDoc } = await import("./lsp");
const { usePlatform } = await import("@/platform/platformInfo");
const { provideEditorService } = await import("@/workbench/contributions");
const openFile = vi.fn(async () => {});
provideEditorService({ openFile } as never);

let view: EditorView;
const target = {
  path: "/usr/local/go/src/net/http/status.go",
  range: { start: { line: 20, col: 1 }, end: { line: 20, col: 1 } },
  uri: null,
};
function editor(revision: boolean) {
  return new EditorView({
    state: EditorState.create({
      doc: "package p\n\nfunc f() { _ = http.StatusTemporaryRedirect }\n",
      extensions: [
        lspDoc.of({ doc: 2, path: "/p/sunshine.go", language: "go", uiMode: "Go", readOnly: revision, revision }),
        navigationExtension(),
      ],
    }),
    parent: document.body,
  });
}
beforeEach(() => {
  usePlatform.setState({ os: "macos" });
  vi.clearAllMocks();
});
afterEach(() => {
  view?.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("revision navigation is isolated from the worktree document", () => {
  it("uses the revision command on click and opens its precise target", async () => {
    view = editor(true);
    lspGotoRevision.mockResolvedValue({ status: "ok", data: [target] });
    const caret = view.state.doc.toString().indexOf("StatusTemporaryRedirect") + 3;
    view.dispatch({ selection: { anchor: caret } });
    await gotoTargets(view, "definition");
    expect(lspGotoRevision).toHaveBeenCalledWith(2, expect.objectContaining({ line: 2 }), "definition");
    expect(lspGoto).not.toHaveBeenCalled();
    expect(openFile).toHaveBeenCalledWith(target.path, { selection: { line: 20, col: 1 }, focus: true });
  });

  it("keeps the worktree pane on the ordinary lspGoto path", async () => {
    view = editor(false);
    lspGoto.mockResolvedValue({ status: "ok", data: [target] });
    const caret = view.state.doc.toString().indexOf("StatusTemporaryRedirect") + 3;
    view.dispatch({ selection: { anchor: caret } });
    await gotoTargets(view, "definition");
    expect(lspGoto).toHaveBeenCalledWith(2, expect.objectContaining({ line: 2 }), "definition");
    expect(lspGotoRevision).not.toHaveBeenCalled();
  });
});
