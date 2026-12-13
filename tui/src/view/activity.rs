use crate::{
    feed::{rows, selection},
    markdown,
    shell::{App, items},
    theme::*,
    transcript::{elapsed, state},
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
        // Keep the parent row stable while its current child owns execution.
        let child = (r["status"] == "delegated")
            .then(|| {
                items(&app.data["runs"])
                    .iter()
                    .find(|c| c["parent"] == row.id && c["id"] == r["child"])
            })
            .flatten();
        let visible = child.unwrap_or(r);
        let color = match visible["status"].as_str() {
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
            format!(" {} ", state(visible)).fg(color),
            name.lines().next().unwrap_or("").to_owned().fg(FG),
        ]);
        if highlight {
            line = line.bg(SELECT)
        }
        lines.push(line);
        if let Some(c) = child {
            lines.push(Line::from(
                format!(
                    "  ↳ {} · {}",
                    c["category"].as_str().unwrap_or("Executor"),
                    elapsed(c)
                )
                .fg(MUTED),
            ));
        }
        if visible["status"] == "uncertain"
            && let Some(progress) = visible["progress"].as_str()
        {
            lines.push(Line::from(format!("  Last: {progress}").fg(MUTED)));
        }
        let detail = ["question", "result", "progress", "text"]
            .iter()
            .filter(|k| **k != "question" || visible["status"] == "waiting")
            .filter_map(|k| visible[*k].as_str())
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
