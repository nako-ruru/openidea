import type { EditorView } from "@codemirror/view";
import type { MenuItem } from "@/ui/Menu";
import type {
  DiffFileContext,
  DiffLineRange,
  DiffRanges,
  DiffSide as InvocationSide,
} from "@/bindings";
import { menuGroupItems, type DiffContext } from "@/workbench/contributions";
import { diffSideSource, type DiffData, type DiffSide } from "./diffInput";
import { repoOf } from "./store";

function source(side: DiffSide): InvocationSide {
  const origin = diffSideSource(side);
  switch (origin.type) {
    case "rev":
      return origin.svn ? { type: "unavailable" } : { type: "rev", rev: origin.rev, path: origin.path ?? null };
    case "worktree":
      return { type: "worktree" };
    case "file":
      return { type: "file", path: origin.path };
    case "text":
      return origin.absent ? { type: "absent" } : { type: "unavailable" };
    default:
      return { type: "unavailable" };
  }
}

function comparison(data: DiffData): DiffFileContext {
  const repository = repoOf(data.path) ?? null;
  const left = source(data.left);
  const middle = data.middle ? source(data.middle) : null;
  const right = source(data.right);
  return {
    path: data.path,
    repository,
    left,
    middle,
    right,
  };
}

export function diffSelection(view: EditorView, line: number): DiffLineRange[] | undefined {
  const { doc, selection } = view.state;
  const ranges = selection.ranges
    .filter(({ empty }) => !empty)
    .map(({ from, to }) => ({ first: doc.lineAt(from).number - 1, last: doc.lineAt(to - 1).number - 1 }));
  return ranges.some(({ first, last }) => first <= line && line <= last) ? ranges : undefined;
}

function allSides({ left = [], middle = [], right = [] }: Partial<DiffRanges>): DiffRanges {
  return { left, middle, right };
}

export function diffMenuItems(
  data: DiffData,
  selection: Partial<DiffRanges>,
  hunk: Partial<DiffRanges>,
  change: readonly DiffData[] = data.chain ?? [],
): MenuItem[] {
  const file = comparison(data);
  const files = change.map(comparison);
  const scopes: DiffContext["scope"][] = ["selection", "hunk", "file", "change"];
  const items: MenuItem[] = [];
  for (const scope of scopes) {
    if (scope === "selection" && !Object.values(selection).some((ranges) => ranges.length)) continue;
    if (scope === "hunk" && !Object.values(hunk).some((ranges) => ranges.length)) continue;
    const diff: DiffContext = {
      scope,
      file,
      selection: allSides(selection),
      hunk: allSides(hunk),
      files,
    };
    items.push(...menuGroupItems("diff", { paths: [file.path], diff }));
  }
  return items;
}
