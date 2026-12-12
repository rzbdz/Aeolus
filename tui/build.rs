use std::process::Command;

fn main() {
    // Use the same source metadata as the CLI, captured at compile time.
    let status = Command::new("node")
        .arg("build.ts")
        .status()
        .expect("Node.js is required to build Aeolus");
    assert!(
        status.success(),
        "failed to capture Aeolus build information"
    );
}
