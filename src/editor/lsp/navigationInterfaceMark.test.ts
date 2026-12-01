/** Interface markers in the implementation chooser (`locationItems(..., true)`). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutlineItem } from "@/bindings";

const { readManyFileLines, withDocument, docOutline } = vi.hoisted(() => ({
  readManyFileLines: vi.fn<() => Promise<Map<string, string[] | null>>>(async () => new Map()),
  withDocument: vi.fn<(path: string, fn: (doc: number) => Promise<unknown>) => Promise<unknown>>(async (_path, fn) =>
    fn(1),
  ),
  docOutline: vi.fn<(doc: number) => Promise<OutlineItem[]>>(async () => []),
}));

vi.mock("./files", async (orig) => {
  const real = await orig<typeof import("./files")>();
  return { ...real, readManyFileLines, withDocument };
});
vi.mock("@/platform/ipc", async (orig) => {
  const real = await orig<typeof import("@/platform/ipc")>();
  return { ...real, call: (p: Promise<unknown>) => p, commands: { ...real.commands, docOutline } };
});
vi.mock("./lsp", async (orig) => {
  const real = await orig<typeof import("./lsp")>();
  return { ...real, lspRequest: (run: () => Promise<unknown>) => run() };
});

const { locationItems } = await import("./navigation");
const { useProject } = await import("@/platform/project");

const PATH = "/p/sunshine.go";
const item = (
  name: string,
  kind: OutlineItem["kind"],
  line: number,
  col: number,
  children: OutlineItem[] = [],
): OutlineItem => ({
  name,
  detail: null,
  kind,
  range: { start: { line, col }, end: { line, col: col + name.length } },
  selection_range: { start: { line, col }, end: { line, col: col + name.length } },
  children,
  visibility: null,
});
const target = (line: number, col: number): Parameters<typeof locationItems>[0][number] => ({
  path: PATH,
  uri: null,
  range: { start: { line, col }, end: { line, col: col + 11 } },
});

const OUTLINE: OutlineItem[] = [
  item("Sunshine", "interface", 25, 5, [item("PreparePort", "method", 30, 1)]),
  item("(*base).PreparePort", "method", 266, 18),
  item("official", "struct", 33, 5, [item("InputPin", "method", 37, 25)]),
];

beforeEach(() => {
  useProject.setState({ project: { root: "/p" } as never, settings: null });
  readManyFileLines.mockResolvedValue(
    new Map([[PATH, ["", "", "type Sunshine interface {", "", "func (this *base) PreparePort()"]]]),
  );
  withDocument.mockImplementation(async (_path, fn) => fn(1));
  docOutline.mockResolvedValue(OUTLINE);
});
afterEach(() => {
  useProject.setState({ project: null, settings: null });
  vi.clearAllMocks();
});

describe("implementation chooser interface markers", () => {
  it("marks an interface method but not the implementing method", async () => {
    const rows = await locationItems([target(30, 1), target(266, 18)], true);
    expect(rows.map((r) => r.leadingSymbol)).toEqual(["interface", undefined]);
    // The language/file icon is left alone.
    expect(rows[0]!.icon).toBeTruthy();
    expect(rows[0]!.symbol).toBeUndefined();
  });

  it("marks an interface type itself", async () => {
    const rows = await locationItems([target(25, 5)], true);
    expect(rows[0]!.leadingSymbol).toBe("interface");
  });

  it("does not mark a concrete method of a struct", async () => {
    const rows = await locationItems([target(37, 25)], true);
    expect(rows[0]!.leadingSymbol).toBeUndefined();
  });

  it("does nothing without the flag (other choosers)", async () => {
    const rows = await locationItems([target(30, 1), target(266, 18)]);
    expect(rows.map((r) => r.leadingSymbol)).toEqual([undefined, undefined]);
    expect(docOutline).not.toHaveBeenCalled();
  });

  it("leaves rows unmarked when the target outline is unavailable", async () => {
    docOutline.mockRejectedValueOnce(new Error("no document symbols"));
    const rows = await locationItems([target(30, 1)], true);
    expect(rows[0]!.leadingSymbol).toBeUndefined();
  });
});
