import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { commands } from "@/platform/ipc";

const { lspGoto, navIndexDefinitions, fsReadText } = vi.hoisted(() => ({
  lspGoto: vi.fn<typeof commands.lspGoto>(),
  navIndexDefinitions: vi.fn<typeof commands.navIndexDefinitions>(),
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
    commands: { ...real.commands, lspGoto, navIndexDefinitions, fsReadText },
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
  lspGoto.mockResolvedValue({
    status: "error",
    error: { kind: "notFound", message: "2 is not open" },
  });
  // The project index still knows the symbol, reached via the real file path.
  navIndexDefinitions.mockResolvedValue({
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
    await vi.waitFor(() => expect(document.querySelector(".cm-lsp-link")).not.toBeNull());
    expect(navIndexDefinitions).toHaveBeenCalled();
  });

  it("jumps to the indexed definition on ⌘-click when the server rejects the virtual doc", async () => {
    view.dispatch({ selection: { anchor: 1 } });
    await gotoTargets(view, "definition");
    expect(openFile).toHaveBeenCalledWith("/p/Util.java", { selection: { line: 2, col: 8 }, focus: true });
  });
});
