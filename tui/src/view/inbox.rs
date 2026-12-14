use super::{App, panel};
use crate::theme::*;
use ratatui::{
    prelude::*,
    widgets::{Clear, Paragraph},
};

pub(super) fn draw(f: &mut Frame, app: &App, middle: Rect) {
    let rect = middle.centered(Constraint::Max(92), Constraint::Max(24));
    let block = panel("Inbox", true)
        .title_bottom(Line::from(" j/k select · Enter open · Esc close ").fg(MUTED));
    let inner = block.inner(rect);
    f.render_widget(Clear, rect);
    f.render_widget(block, rect);
    let selected = app.inbox_index();
    let visible = (inner.height as usize / 2).max(1);
    let first = (selected.unwrap_or_default() + 1).saturating_sub(visible);
    let mut lines = vec![];
    let now = crate::transcript::now_ms();
    for (i, item) in app.inbox().iter().enumerate().skip(first).take(visible) {
        let (label, color) = match item["kind"].as_str() {
            Some("question") => ("Question", WARN),
            Some("confirmation") => ("Confirm", DANGER),
            Some("review") => ("Review", DANGER),
            _ => ("Unread", ACCENT),
        };
        let seconds = now.saturating_sub(item["at"].as_u64().unwrap_or(now)) / 1000;
        let age = match seconds {
            0..60 => format!("{seconds}s"),
            60..3600 => format!("{}m", seconds / 60),
            3600..86400 => format!("{}h", seconds / 3600),
            _ => format!("{}d", seconds / 86400),
        };
        let title = app.title(item["subject"].as_str().unwrap_or_default());
        let text = item["text"]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let heading = Line::from(vec![
            format!(" {label:<8} ").fg(color),
            format!("{age:>4} · ").fg(MUTED),
            title.bold(),
        ]);
        let detail = Line::from(format!("   {text}").fg(MUTED));
        if selected == Some(i) {
            lines.extend([heading.bg(SELECT), detail.bg(SELECT)]);
        } else {
            lines.extend([heading, detail]);
        }
    }
    if lines.is_empty() {
        lines.push(" No pending items".fg(MUTED).into());
    }
    f.render_widget(Paragraph::new(lines), inner);
}
