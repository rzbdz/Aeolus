use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    io::{self, Write},
    process::{Command, Stdio},
};

pub fn send(text: &str) -> io::Result<()> {
    if std::env::var_os("TMUX").is_some() {
        let mut child = Command::new("tmux")
            .args(["load-buffer", "-w", "-"])
            .stdin(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let sent = child.stdin.take().unwrap().write_all(text.as_bytes());
        let status = child.wait()?;
        sent?;
        if !status.success() {
            return Err(io::Error::other("tmux load-buffer failed"));
        }
        return Ok(());
    }
    let mut out = io::stdout().lock();
    write!(out, "\x1b]52;c;{}\x07", STANDARD.encode(text))?;
    out.flush()
}
