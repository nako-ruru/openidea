/** Java `native` methods ↔ C++ JNI implementations. Ctrl+B on either
 * declaration jumps to the other side; the navigation provider does the same
 * for names that are not a declaration (C++ references, hover/⌘-click). */
import { EditorState } from "@codemirror/state";
import {
  CONTRIBUTED_DEFINITION,
  registerEditorContribution,
  registerNavigationProvider,
  type ContributedDefinition,
} from "@/editor/api";
import { docOf } from "@/editor/lsp/lsp";
import { navigateTo } from "@/editor/lsp/navigation";
import { onIdeEvent } from "@/platform/ipc";
import { javaNativeAt, jniSymbolAt, mangleJni, unmangleJni } from "./names";
import { findCppTargets, findJavaTargets, invalidateJniCache, type JniTarget } from "./search";

const CPP_LANGUAGES = new Set(["c", "cpp", "objective-c", "objective-cpp"]);

/** `languageDataAt` is called for many positions; never turn the whole
 * document into a string on each call. Cache by the immutable Text instance. */
const docTexts = new WeakMap<EditorState["doc"], string>();
function textOf(state: EditorState): string {
  let text = docTexts.get(state.doc);
  if (text === undefined) {
    text = state.doc.toString();
    docTexts.set(state.doc, text);
  }
  return text;
}

let precheckedText = "";
let precheckedJava = false;
let precheckedCpp = false;
function cheapHints(text: string): { java: boolean; cpp: boolean } {
  if (text !== precheckedText) {
    precheckedText = text;
    precheckedJava = text.includes("native");
    precheckedCpp = text.includes("Java_");
  }
  return { java: precheckedJava, cpp: precheckedCpp };
}

interface Hit {
  from: number;
  to: number;
  targets: () => Promise<JniTarget[]>;
}

function detect(language: string, text: string, offset: number): Hit | null {
  const hints = cheapHints(text);
  if (language === "java") {
    if (!hints.java) return null;
    const method = javaNativeAt(text, offset);
    if (!method) return null;
    const symbol = mangleJni(method.fqn);
    return { from: method.from, to: method.to, targets: () => findCppTargets(symbol) };
  }
  if (CPP_LANGUAGES.has(language)) {
    if (!hints.cpp) return null;
    const symbol = jniSymbolAt(text, offset);
    if (!symbol) return null;
    const decoded = unmangleJni(symbol.symbol);
    if (!decoded) return null;
    return {
      from: symbol.from,
      to: symbol.to,
      targets: () => findJavaTargets(decoded.fqn, decoded.method),
    };
  }
  return null;
}

export function activate(): () => void {
  const offProvider = registerNavigationProvider(async (view, offset) => {
    const doc = docOf(view);
    if (!doc || doc.virtual || doc.revision) return null;
    const hit = detect(doc.language, textOf(view.state), offset);
    if (!hit) return null;
    const targets = await hit.targets();
    return targets.length ? { from: hit.from, to: hit.to, targets } : null;
  });

  const offContribution = registerEditorContribution({
    id: "jni.navigation",
    extensions: (ctx) => {
      if (ctx.virtual || (ctx.language !== "java" && !CPP_LANGUAGES.has(ctx.language))) return [];
      const canHandle = (state: EditorState, pos: number) => detect(ctx.language, textOf(state), pos) !== null;
      const definition: ContributedDefinition = (view, pos) => {
        const hit = detect(ctx.language, textOf(view.state), pos);
        if (!hit) return false;
        void hit.targets().then((targets) => {
          if (targets.length) void navigateTo(targets[0]!);
        });
        return true;
      };
      definition.canHandle = canHandle;
      return EditorState.languageData.of((state, pos) =>
        canHandle(state, pos) ? [{ [CONTRIBUTED_DEFINITION]: definition }] : [],
      );
    },
  });

  const offEvents = onIdeEvent("fsChanged", () => invalidateJniCache());
  return () => {
    offProvider();
    offContribution();
    offEvents();
  };
}
