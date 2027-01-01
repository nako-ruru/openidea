wit_bindgen::generate!({
    inline: "package fixture:diff-agent; world diff-agent { include openidea:plugin/plugin@1.28.0; }",
    path: "../../wit",
    world: "fixture:diff-agent/diff-agent",
    generate_all,
});

use exports::openidea::plugin::{commands, event_handler, lifecycle};
use openidea::plugin::{agents, events, invocation::{DiffContext, DiffFileContext, DiffLineRange, DiffRanges, DiffSide, Invocation}, types};

struct DiffAgent;

impl lifecycle::Guest for DiffAgent {
    fn activate(_: types::Context) -> Result<(), types::Error> {
        Ok(())
    }

    fn deactivate() {}
}

impl commands::Guest for DiffAgent {
    fn run(id: String, invocation: &Invocation, provider: Option<String>) -> Result<Option<String>, types::Error> {
        let scope = match id.as_str() {
            "analyze" => "selection",
            "analyze-hunk" => "hunk",
            "analyze-file" => "file",
            "analyze-change" => "change",
            _ => return Err(types::Error::NotFound(id)),
        };
        let Some(diff) = invocation.diff() else {
            return Err(types::Error::Invalid("This command requires a diff context menu".into()));
        };
        if diff.scope != scope {
            return Err(types::Error::Invalid("The diff scope does not match the requested action".into()));
        }
        let prompt = review_prompt(&diff);
        agents::start_task(&agents::NewTask {
            provider: provider.as_deref().map(str::trim).filter(|id| !id.is_empty()).unwrap_or("codex").into(),
            prompt,
            fork: None,
        })
        .map_err(|error| types::Error::Invalid(format!("could not open an agent review draft: {error:?}")))?;
        Ok(None)
    }
}

fn review_prompt(diff: &DiffContext) -> String {
    let mut prompt = format!(
        "Review the {} scope of this diff. Do not edit files. Identify correctness bugs, regressions, security issues, and missing tests. Prioritize actionable findings and cite file paths and line numbers.\n\n",
        diff.scope
    );

    for file in relevant_files(diff) {
        prompt.push_str(&format!("File: {}\n", file.path));
        if let Some(repository) = &file.repository {
            prompt.push_str(&format!("  Repository: {repository}\n"));
        }
        append_ranges(
            &mut prompt,
            "left",
            &file.left,
            review_ranges(diff, file, "left"),
        );
        if let Some(middle) = &file.middle {
            append_ranges(
                &mut prompt,
                "middle",
                middle,
                review_ranges(diff, file, "middle"),
            );
        }
        append_ranges(
            &mut prompt,
            "right",
            &file.right,
            review_ranges(diff, file, "right"),
        );
        prompt.push('\n');
    }

    prompt.push_str("Review the changed lines in the listed files. The diff sides and zero-based ranges identify the relevant changes; use one-based line numbers when reporting findings.");
    prompt
}

fn relevant_files(diff: &DiffContext) -> Vec<&DiffFileContext> {
    if diff.scope == "change" && !diff.files.is_empty() {
        diff.files.iter().collect()
    } else {
        vec![&diff.file]
    }
}

fn review_ranges<'a>(diff: &'a DiffContext, file: &DiffFileContext, side: &str) -> Vec<&'a DiffLineRange> {
    if file.path != diff.file.path {
        return Vec::new();
    }
    match diff.scope.as_str() {
        "selection" => side_ranges(&diff.selection, side),
        "hunk" => side_ranges(&diff.hunk, side),
        _ => Vec::new(),
    }
}

fn side_ranges<'a>(ranges: &'a DiffRanges, side: &str) -> Vec<&'a DiffLineRange> {
    match side {
        "left" => ranges.left.iter().collect(),
        "middle" => ranges.middle.iter().collect(),
        _ => ranges.right.iter().collect(),
    }
}

fn append_ranges(prompt: &mut String, label: &str, source: &DiffSide, ranges: Vec<&DiffLineRange>) {
    let description = match source {
        DiffSide::Rev(revision) => match &revision.path {
            Some(path) => format!("revision {} at {path}", revision.rev),
            None => format!("revision {}", revision.rev),
        },
        DiffSide::Worktree => "working tree".into(),
        DiffSide::File(path) => format!("file {path}"),
        DiffSide::Absent => "absent".into(),
        DiffSide::Unavailable => "unavailable".into(),
    };
    let ranges = ranges.into_iter().map(|range| format!("{}-{}", range.first, range.last)).collect::<Vec<_>>();
    if ranges.is_empty() {
        prompt.push_str(&format!("  {label}: {description}\n"));
    } else {
        prompt.push_str(&format!("  {label}: {description}, zero-based changed lines {}\n", ranges.join(", ")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str) -> DiffFileContext {
        DiffFileContext {
            path: path.into(),
            repository: Some("C:/repo".into()),
            left: DiffSide::Rev(openidea::plugin::invocation::DiffRevision { rev: "HEAD".into(), path: None }),
            middle: None,
            right: DiffSide::Worktree,
        }
    }

    fn context(scope: &str) -> DiffContext {
        DiffContext {
            scope: scope.into(),
            file: file("src/main.rs"),
            selection: DiffRanges {
                left: vec![DiffLineRange { first: 2, last: 4 }],
                middle: vec![],
                right: vec![DiffLineRange { first: 5, last: 7 }],
            },
            hunk: DiffRanges {
                left: vec![DiffLineRange { first: 0, last: 9 }],
                middle: vec![],
                right: vec![DiffLineRange { first: 1, last: 10 }],
            },
            files: vec![file("src/main.rs"), file("src/lib.rs")],
        }
    }

    #[test]
    fn selected_scope_preserves_side_specific_ranges() {
        let prompt = review_prompt(&context("selection"));
        assert!(prompt.contains("left: revision HEAD, zero-based changed lines 2-4"));
        assert!(prompt.contains("right: working tree, zero-based changed lines 5-7"));
        assert!(!prompt.contains("0-9"));
    }

    #[test]
    fn hunk_scope_uses_hunk_ranges() {
        let prompt = review_prompt(&context("hunk"));
        assert!(prompt.contains("left: revision HEAD, zero-based changed lines 0-9"));
        assert!(prompt.contains("right: working tree, zero-based changed lines 1-10"));
    }

    #[test]
    fn change_scope_lists_every_file_without_reusing_clicked_file_ranges() {
        let prompt = review_prompt(&context("change"));
        assert!(prompt.contains("File: src/main.rs"));
        assert!(prompt.contains("File: src/lib.rs"));
        assert_eq!(prompt.matches("zero-based changed lines").count(), 0);
    }
}

impl event_handler::Guest for DiffAgent {
    fn handle(_: Vec<events::Event>, _: &Invocation) {}
}

export!(DiffAgent);
