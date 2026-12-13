use super::*;
use serde_json::Value;

fn reset(seconds: u64) -> String {
    let minutes = seconds.div_ceil(60);
    match minutes {
        0..60 => format!("{minutes}m"),
        60..1440 => format!("{}h {}m", minutes / 60, minutes % 60),
        _ => format!("{}d {}h", minutes / 1440, minutes / 60 % 24),
    }
}

fn age(seconds: u64) -> String {
    match seconds {
        0..5 => "just now".into(),
        5..60 => format!("{seconds}s ago"),
        60..3600 => format!("{}m ago", seconds / 60),
        3600..86400 => format!("{}h ago", seconds / 3600),
        _ => format!("{}d ago", seconds / 86400),
    }
}

fn section(lines: &mut Vec<Line<'static>>, name: &str, q: &Value, width: usize, now: u64) {
    let windows = items(&q["windows"]);
    let elapsed = q["checkedAt"].as_u64().map(|t| now.saturating_sub(t));
    let stale = elapsed.is_none_or(|ms| ms > 60000);
    let reset_due = windows
        .iter()
        .any(|w| w["resetsAt"].as_u64().is_some_and(|t| t <= now / 1000));
    let state = match q["state"].as_str() {
        Some("available") if !stale && !reset_due => "available".fg(ACCENT),
        Some("exhausted") if !stale && !reset_due => "exhausted".fg(DANGER),
        _ if reset_due => "reset · refresh".fg(WARN),
        _ if stale && !windows.is_empty() => "cached".fg(MUTED),
        _ if !windows.is_empty() => "reported".fg(CURSOR),
        _ => "no current data".fg(MUTED),
    };
    let mut header = Line::from(vec![
        "  ".into(),
        name.to_owned().bold(),
        "   ".into(),
        state,
    ]);
    // An empty unknown snapshot can carry the request time even without an observation.
    if let Some(ms) = elapsed
        && (!windows.is_empty() || matches!(q["state"].as_str(), Some("available" | "exhausted")))
    {
        let age = age(ms / 1000);
        let room = width.saturating_sub(header.width() + 4);
        if room > age.len() {
            let label = if room > age.len() + "Updated ".len() {
                format!("Updated {age}")
            } else {
                age
            };
            let pad = room - label.len();
            header.push_span(" ".repeat(pad).fg(MUTED));
            header.push_span(label.fg(ACCENT));
        }
    }
    lines.push(header);
    if reset_due {
        return;
    }
    for w in windows {
        let label = match w["minutes"].as_u64() {
            Some(300) => "5h".to_owned(),
            Some(10080) => "7d".to_owned(),
            Some(n) => format!("{n}m"),
            None => "—".to_owned(),
        };
        let left = w["usedPercent"]
            .as_f64()
            .map(|n| (100.0 - n).clamp(0., 100.));
        let until = w["resetsAt"]
            .as_u64()
            .map(|t| reset(t.saturating_sub(now / 1000)));
        let mut row = vec![format!("  {label:<6}").fg(FG)];
        if let Some(n) = left {
            let color = if n <= 10.0 { WARN } else { ACCENT };
            let count = width.saturating_sub(39).min(22);
            if count >= 4 {
                let fill = (count as f64 * n / 100.).round() as usize;
                row.push("━".repeat(fill).fg(color));
                row.push("━".repeat(count - fill).fg(SELECT));
                row.push("  ".into());
            }
            let percent = if n.fract() == 0.0 {
                format!("{n:.0}")
            } else {
                format!("{n:.2}").trim_end_matches('0').to_owned()
            };
            row.push(format!("{percent:>3}% left").fg(FG));
        } else {
            row.push("—".fg(MUTED));
        }
        if let Some(t) = until {
            row.push(
                if width >= 39 {
                    format!("   resets in {t}")
                } else {
                    format!("  ↻ {t}")
                }
                .fg(CURSOR),
            );
        }
        lines.push(Line::from(row));
    }
}

pub(super) fn draw(f: &mut Frame, app: &App) {
    let area = f.area();
    let width = area.width.saturating_sub(2).min(70);
    let mut cards = Vec::new();
    let mut lines = Vec::new();
    match (&app.quota, &app.quota_error) {
        (None, _) if !app.online => lines.push("  Daemon offline".fg(WARN).into()),
        (None, None) => lines.push("  Checking quota…".fg(CURSOR).into()),
        (None, Some(e)) => {
            if e == "not found" {
                lines.push(
                    "  This daemon does not support usage queries."
                        .fg(WARN)
                        .into(),
                );
                lines.push("  Restart the daemon when idle.".into());
            } else {
                lines.push("  Cannot query the daemon.".fg(WARN).into());
                lines.push(format!("  {e}").fg(CURSOR).into());
            }
        }
        (Some(data), error) => {
            if !app.online {
                lines.push("  Offline · last snapshot".fg(WARN).into());
            } else if error.is_some() {
                lines.push("  Refresh failed · last snapshot".fg(WARN).into());
            }
            let now = crate::transcript::now_ms();
            if let Some(values) = data.as_object() {
                let order = items(&app.data["architects"]);
                let mut entries: Vec<_> = values.iter().collect();
                entries.sort_by_key(|(id, _)| {
                    order
                        .iter()
                        .position(|v| v == id.as_str())
                        .unwrap_or(usize::MAX)
                });
                for (id, quota) in entries {
                    let mut name = id.clone();
                    if let Some(first) = name.get_mut(..1) {
                        first.make_ascii_uppercase();
                    }
                    let mut card = Vec::new();
                    section(
                        &mut card,
                        &name,
                        quota,
                        width.saturating_sub(4) as usize,
                        now,
                    );
                    cards.push(card);
                }
            }
        }
    }
    let rows = lines.len() + cards.iter().map(Vec::len).sum::<usize>();
    let framed = width >= 35 && rows + cards.len() * 2 + 3 <= area.height as usize;
    let height =
        (rows + if framed { cards.len() * 2 } else { 0 } + 3).min(area.height as usize) as u16;
    let r = Rect::new(
        area.x + (area.width - width) / 2,
        area.y + (area.height - height) / 2,
        width,
        height,
    );
    f.render_widget(Clear, r);
    let outer = panel("Usage", true);
    let inner = outer.inner(r);
    f.render_widget(outer, r);
    let footer = inner.bottom().saturating_sub(1);
    let mut y = inner.y + lines.len() as u16;
    f.render_widget(Paragraph::new(lines), inner);
    for card in cards {
        let h = (card.len() as u16 + if framed { 2 } else { 0 }).min(footer.saturating_sub(y));
        let rect = Rect::new(inner.x, y, inner.width, h);
        let body = Paragraph::new(card);
        if framed {
            let border = Block::bordered()
                .border_type(ratatui::widgets::BorderType::Rounded)
                .border_style(Style::default().fg(MUTED));
            f.render_widget(body.block(border), rect.inner(Margin::new(1, 0)));
        } else {
            f.render_widget(body, rect);
        }
        y += h;
    }
    if inner.height > 0 {
        f.render_widget(
            Line::from("r refresh   Esc close  ")
                .right_aligned()
                .fg(CURSOR),
            Rect::new(inner.x, footer, inner.width, 1),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn usage_age_tracks_each_observation_and_fits_the_header() {
        let now = 200_000_000;
        for (seconds, expected) in [
            (0, "just now"),
            (59, "59s ago"),
            (60, "1m ago"),
            (3600, "1h ago"),
            (86400, "1d ago"),
        ] {
            let q = json!({"checkedAt":now-seconds*1000,"windows":[{"usedPercent":25}]});
            let mut lines = Vec::new();
            section(&mut lines, "Claude", &q, 66, now);
            assert!(
                lines[0]
                    .to_string()
                    .ends_with(&format!("Updated {expected}"))
            );
            assert_eq!(lines[0].width(), 62);
        }
        let mut lines = Vec::new();
        let q = json!({"checkedAt":now+1000,"state":"available"});
        section(&mut lines, "Codex", &q, 33, now);
        assert!(lines[0].to_string().ends_with("just now"));
        section(&mut lines, "Codex", &q, 24, now);
        assert_eq!(lines[1].to_string(), "  Codex   available");
        section(
            &mut lines,
            "Claude",
            &json!({"checkedAt":now,"state":"unknown"}),
            66,
            now,
        );
        assert_eq!(lines[2].to_string(), "  Claude   no current data");
    }
}
