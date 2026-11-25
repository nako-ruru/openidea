import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { commands } from "@/platform/ipc";

const { lspGoto, fsReadText } = vi.hoisted(() => ({
  lspGoto: vi.fn<typeof commands.lspGoto>(),
  fsReadText: vi.fn<typeof commands.fsReadText>(async () => ({
    status: "error" as const,
    error: { kind: "notFound" as const, message: "not found" },
  })),
}));
vi.mock("@/platform/ipc", async (orig) => {
  const real = await orig<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, lspGoto, fsReadText } };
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

/** A revision pane is built from the same extensions as any editor; the backend
 * gives its doc the real file path, so navigation is the ordinary LSP goto. */
function revisionView(language = "go") {
  return new EditorView({
    state: EditorState.create({
      doc: "package p\n\nfunc f() { _ = http.StatusTemporaryRedirect }\n",
      extensions: [
        lspDoc.of({ doc: 2, path: "/p/sunshine.go", language, uiMode: "Go", readOnly: true }),
        navigationExtension(),
      ],
    }),
    parent: document.body,
  });
}

let view: EditorView;
beforeEach(() => {
  usePlatform.setState({ os: "macos" });
  vi.clearAllMocks();
});
afterEach(() => {
  view?.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("revision pane navigation uses the same LSP path as the editor", () => {
  it("asks its own doc id via lspGoto and opens the returned target", async () => {
    view = revisionView();
    lspGoto.mockResolvedValue({
      status: "ok",
      data: [
        {
          path: "/usr/local/go/src/net/http/status.go",
          range: { start: { line: 20, col: 1 }, end: { line: 20, col: 1 } },
          uri: null,
        },
      ],
    });
    const caret = view.state.doc.toString().indexOf("StatusTemporaryRedirect") + 3;
    view.dispatch({ selection: { anchor: caret } });
    await gotoTargets(view, "definition");
    expect(lspGoto).toHaveBeenCalledWith(2, expect.objectContaining({ line: 2 }), "definition");
    expect(openFile).toHaveBeenCalledWith("/usr/local/go/src/net/http/status.go", {
      selection: { line: 20, col: 1 },
      focus: true,
    });
  });
});
