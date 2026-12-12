use crate::{
    feed::{rows, selection},
    markdown,
    shell::App,
    theme::*,
    transcript::state,
};
use ratatui::{prelude::*, widgets::Paragraph};
pub fn render(f: &mut Frame, app: &App, area: Rect, active: bool) {
    let id = &app.tabs[app.tab].id;
    let title = if id == "main" { "All" } else { app.title(id) };
    let b = super::panel(&format!("Activity · {title}"), active);
    let inner = b.inner(area);
    f.render_widget(b, area);
    let rows = rows(&app.data, id);
    let mut lines = Vec::new();
    if rows.is_empty() {
        lines.push(Line::from(" No activity".fg(MUTED)))
    }
    let mut selected = 0;
    let cursor = selection(&rows, app.feed_target.as_deref());
    for (i, row) in rows.iter().enumerate() {
        let r = row.run;
        let highlight = active && i == cursor;
        if highlight {
            selected = lines.len()
        }
        let color = match r["status"].as_str() {
            Some("failed" | "waiting" | "uncertain") => DANGER,
            Some("completed") => OK,
            Some("cancelled") => MUTED,
            _ => WARN,
        };
        let name = if id == "main" {
            app.title(row.subject)
        } else {
            r["text"].as_str().unwrap_or("")
        };
        let mut line = Line::from(vec![
            format!(" {} ", state(r)).fg(color),
            name.lines().next().unwrap_or("").to_owned().fg(FG),
        ]);
        if highlight {
            line = line.bg(SELECT)
        }
        lines.push(line);
        let detail = ["question", "result", "text"]
            .iter()
            .filter_map(|k| r[*k].as_str())
            .find(|v| !v.trim().is_empty() && v.trim() != name.trim());
        if let Some(v) = detail {
            let sample: String = v.trim().chars().take(240).collect();
            let snippets = markdown::render(
                &sample,
                inner.width.saturating_sub(2) as usize,
                &Theme::default(),
            );
            for mut line in snippets.into_iter().filter(|l| l.width() > 0).take(2) {
                line.spans.insert(0, Span::raw("  "));
                lines.push(line);
            }
        }
        lines.push(Line::default());
    }
    f.render_widget(
        Paragraph::new(lines).scroll(((selected as u16 + 3).saturating_sub(inner.height), 0)),
        inner,
    );
}
