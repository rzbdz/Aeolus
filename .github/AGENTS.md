# Continuous integration

Keep workflow permissions read-only. Run checks on pull requests without
repository secrets or write access. Pin external actions to reviewed commit
IDs and record the major version next to each pin.

- Keep runtime and terminal results independent. Both need the daemon's
  locked dependencies because PTY tests launch the CLI.
- Keep models and architect commands on fixtures. Exclude live tests,
  subscription probes, personal profiles and signing material.
- Use the commands in the [test matrix](../docs/development/testing.md).
  Report skipped capabilities and keep builds out of the source tree.

## Verification

For workflow changes, run actionlint and exercise both suites with act in
a disposable checkout. Check job conditions, test discovery and runner
prerequisites. Confirm the new cases actually ran and investigate unexpected
skips. Distinguish local runner limitations from results on GitHub-hosted
runners. See the [repository rules](../AGENTS.md).
