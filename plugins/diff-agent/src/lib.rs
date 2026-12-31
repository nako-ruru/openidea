wit_bindgen::generate!({
    inline: "package fixture:diff-agent; world diff-agent { include openidea:plugin/plugin@1.28.0; }",
    path: "../../wit",
    world: "fixture:diff-agent/diff-agent",
    generate_all,
});

use exports::openidea::plugin::{commands, event_handler, lifecycle};
use openidea::plugin::{events, invocation::Invocation, types};

struct DiffAgent;

impl lifecycle::Guest for DiffAgent {
    fn activate(_: types::Context) -> Result<(), types::Error> {
        Ok(())
    }

    fn deactivate() {}
}

impl commands::Guest for DiffAgent {
    fn run(id: String, invocation: &Invocation, _: Option<String>) -> Result<Option<String>, types::Error> {
        if id != "analyze" {
            return Err(types::Error::NotFound(id));
        }
        let Some(diff) = invocation.diff() else {
            return Err(types::Error::Invalid("This command requires a diff context menu".into()));
        };
        Err(types::Error::Invalid(format!("captured {} diff; choose an available agent provider to review it", diff.scope)))
    }
}

impl event_handler::Guest for DiffAgent {
    fn handle(_: Vec<events::Event>, _: &Invocation) {}
}

export!(DiffAgent);
