import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { commands } from "@/platform/ipc";

const { lspGoto, lspGotoRevision, navIndexDefinitions, findSymbols, fsReadText } = vi.hoisted(() => ({
  lspGoto: vi.fn<typeof commands.lspGoto>(),
  lspGotoRevision: vi.fn<typeof commands.lspGotoRevision>(),
  navIndexDefinitions: vi.fn<typeof commands.navIndexDefinitions>(),
  findSymbols: vi.fn<typeof commands.findSymbols>(),
  fsReadText: vi.fn<typeof commands.fsReadText>(async () => ({
    status: "error" as const,
    error: { kind: "notFound" as const, message: "not found" },
  })),
}));
vi.mock("@/platform/ipc", async (orig) => {
  const real = await orig<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    commands: { ...real.commands, lspGoto, lspGotoRevision, navIndexDefinitions, findSymbols, fsReadText },
  };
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
const span = (line: number, col: number) => ({ start: { line, col }, end: { line, col } });

beforeEach(() => {
  usePlatform.setState({ os: "macos" });
  vi.clearAllMocks();
  // A revision's virtual doc id is unknown to the language server.
  lspGotoRevision.mockResolvedValue({
    status: "error",
    error: { kind: "notFound", message: "2 is not open" },
  });
  lspGoto.mockResolvedValue({
    status: "error",
    error: { kind: "notFound", message: "2 is not open" },
  });
  // The project index still knows the symbol, reached via the real file path.
  findSymbols.mockResolvedValue({
    status: "ok",
    data: [{ path: "/p/Util.java", range: span(2, 8), name: "run", kind: "function", container: null }],
  } as never);
  view = new EditorView({
    state: EditorState.create({
      doc: "run()",
      extensions: [
        lspDoc.of({
          doc: 2,
          path: "/p/Main.java",
          language: "java",
          uiMode: "Java",
          readOnly: true,
          revision: true,
        }),
        navigationExtension(),
      ],
    }),
    parent: document.body,
  });
  vi.spyOn(view, "posAtCoords").mockReturnValue(1);
});
afterEach(() => {
  view.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("navigation in a Git revision pane", () => {
  it("underlines a symbol via the project index when the server rejects the virtual doc", async () => {
    expect(view.state.doc.toString()).toBe("run()");
    view.contentDOM.dispatchEvent(
      new MouseEvent("mousemove", { metaKey: true, bubbles: true, clientX: 4, clientY: 4 }),
    );
    // Revision panes show the link affordance on any identifier; the exact
    // target is resolved from the index on click, not during hover.
    await vi.waitFor(() => expect(document.querySelector(".cm-lsp-link")).not.toBeNull());
    expect(findSymbols).not.toHaveBeenCalled();
  });

  it("jumps to the indexed definition on ⌘-click when the server rejects the virtual doc", async () => {
    view.dispatch({ selection: { anchor: 1 } });
    await gotoTargets(view, "definition");
    expect(openFile).toHaveBeenCalledWith("/p/Util.java", { selection: { line: 2, col: 8 }, focus: true });
  });

  it("uses the sibling worktree LSP doc for a standard-library symbol", async () => {
    view.destroy();
    const text = "package p\n\nfunc f() {\n  _ = http.StatusTemporaryRedirect\n}\n";
    view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [
          lspDoc.of({
            doc: 2,
            path: "/p/main.go",
            language: "go",
            uiMode: "Go",
            readOnly: true,
            revision: true,
            worktreeDoc: 9,
            worktreeText: "package p\n\n// more lines\nfunc f() {\n  _ = http.StatusTemporaryRedirect\n}\n",
          }),
          navigationExtension(),
        ],
      }),
      parent: document.body,
    });
    lspGoto.mockResolvedValue({
      status: "ok",
      data: [{ path: "/usr/local/go/src/net/http/status.go", range: span(20, 1), uri: null }],
    });
    findSymbols.mockResolvedValue({ status: "ok", data: [] } as never);
    const caret = text.indexOf("StatusTemporaryRedirect") + 3;
    view.dispatch({ selection: { anchor: caret } });
    await gotoTargets(view, "definition");
    expect(lspGoto).toHaveBeenCalledWith(9, expect.objectContaining({ line: 4 }), "definition");
    expect(openFile).toHaveBeenCalledWith("/usr/local/go/src/net/http/status.go", {
      selection: { line: 20, col: 1 },
      focus: true,
    });
  });

  it("narrows Go pkg.Name matches to the written import instead of showing a chooser", async () => {
    view.destroy();
    const text = 'package sunshine\n\nimport "orbital/pkg/spawn"\n\nfunc go(a string) {\n  return spawn.Spawn(a)\n}\n';
    view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [
          lspDoc.of({
            doc: 2,
            path: "/p/sunshine/spawn_linux.go",
            language: "go",
            uiMode: "Go",
            readOnly: true,
            revision: true,
          }),
          navigationExtension(),
        ],
      }),
      parent: document.body,
    });
    findSymbols.mockResolvedValue({
      status: "ok",
      data: [
        { path: "/p/sunshine/spawn_linux.go", range: span(6, 0), name: "Spawn", kind: "function", container: null },
        { path: "/p/pkg/spawn/spawn_linux.go", range: span(9, 0), name: "Spawn", kind: "function", container: null },
        { path: "/p/sunshine/spawn_darwin.go", range: span(14, 0), name: "Spawn", kind: "function", container: null },
        { path: "/p/sunshine/spawn_windows.go", range: span(15, 0), name: "Spawn", kind: "function", container: null },
      ],
    } as never);
    const caret = text.indexOf("spawn.Spawn") + "spawn.Spawn".length - 1;
    view.dispatch({ selection: { anchor: caret } });
    await gotoTargets(view, "definition");
    // The import is orbital/pkg/spawn → only that package's targets remain; single → direct jump.
    expect(openFile).toHaveBeenCalledWith("/p/pkg/spawn/spawn_linux.go", {
      selection: { line: 9, col: 0 },
      focus: true,
    });
    expect(openFile).toHaveBeenCalledTimes(1);
  });
});
