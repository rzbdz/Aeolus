mod activity;
mod quota;
use crate::{
    shell::{App, Draft, Focus, ShortcutMenu, items},
    theme::*,
    transcript::transcript,
};
use ratatui::{
    prelude::*,
    widgets::{Block, Clear, Paragraph, Wrap},
};
fn panel(label: &str, active: bool) -> Block<'static> {
    Block::bordered()
        .border_type(ratatui::widgets::BorderType::Rounded)
        .title(format!(" {label} "))
        .border_style(Style::default().fg(if active { ACCENT } else { MUTED }))
}

fn header(f: &mut Frame, app: &App, area: Rect, counts: [usize; 3]) {
    let mut left = Line::from(vec![
        " Aeolus".bold(),
        "   ".into(),
        format!("Inbox {}  ", counts[0]).fg(DANGER),
        format!("Running {} ", counts[1]).fg(WARN),
    ]);
    let limit = area.width.saturating_sub(9) as usize;
    let tabs: Vec<_> = app
        .tabs
        .iter()
        .enumerate()
        .map(|(i, d)| {
            let title = app.title(&d.id).lines().next().unwrap_or("");
            let title =
                crate::markdown::wrap_plain_limited(title, limit.saturating_sub(2).clamp(1, 18), 1)
                    .pop()
                    .unwrap_or_default();
            let span = format!(" {title} ").fg(MUTED);
            if i == app.tab {
                span.fg(ACCENT).bg(SELECT).bold()
            } else {
                span
            }
        })
        .collect();
    let mut start = app.tab;
    let mut end = start + 1;
    let mut w = tabs[start].width();
    while start > 0 && w + tabs[start - 1].width() <= limit {
        start -= 1;
        w += tabs[start].width();
    }
    while end < tabs.len() && w + tabs[end].width() <= limit {
        w += tabs[end].width();
        end += 1;
    }
    let [info, bar] =
        Layout::horizontal([Constraint::Min(0), Constraint::Length(w as u16)]).areas(area);
    let version = concat!(" v", env!("CARGO_PKG_VERSION"), env!("AEOLUS_SUFFIX"));
    if left.width() + version.len() <= info.width as usize {
        left.spans.insert(1, version.fg(MUTED));
    }
    f.render_widget(left, info);
    f.render_widget(Line::from(tabs[start..end].to_vec()).right_aligned(), bar);
}
fn reader(f: &mut Frame, app: &App, draft: &Draft, rect: Rect, active: bool) {
    let id = draft.id.as_str();
    let cwd = if id == "main" {
        None
    } else {
        items(&app.data["subjects"])
            .iter()
            .find(|s| s["id"] == id)
            .and_then(|s| s["cwd"].as_str())
            .map(String::from)
    };
    let [dir, body] = Layout::vertical([
        Constraint::Length(u16::from(cwd.is_some())),
        Constraint::Min(0),
    ])
    .areas(rect);
    if let Some(cwd) = cwd {
        f.render_widget(Line::from(format!(" Directory {cwd}").fg(MUTED)), dir)
    }
    let width = body.width.saturating_sub(2) as usize;
    let (mut lines, starts) = if id == "main" {
        crate::transcript::stage(app, width)
    } else {
        transcript(app, id, draft.details, width)
    };
    if lines.is_empty() {
        lines.push(Line::from(
            " Press i to type or Space for shortcuts.".fg(MUTED),
        ))
    }
    let label = match items(&app.data["subjects"])
        .iter()
        .find(|s| s["id"] == id)
        .and_then(|s| s["adapter"].as_str())
    {
        Some(adapter) => format!("{} · {}", app.title(id), adapter),
        None => app.title(id).to_owned(),
    };
    let block = panel(&label, active);
    if active {
        let inner = block.inner(body);
        let mut reader = draft.reader.borrow_mut();
        reader.sync(&lines, &starts, width.saturating_sub(1).max(1));
        f.render_widget(block, body);
        reader.paint(f, inner, &lines);
    } else {
        let p = Paragraph::new(lines)
            .wrap(Wrap { trim: false })
            .block(block);
        let scroll = (p.line_count(body.width) as u16).saturating_sub(body.height);
        f.render_widget(p.scroll((scroll, 0)), body);
    }
}
fn editor(f: &mut Frame, app: &App, draft: &Draft, area: Rect, active: bool) {
    let name = if app
        .active(&draft.id)
        .is_some_and(|r| r["status"] == "waiting")
    {
        format!("Answer · {}", app.title(&draft.id))
    } else {
        format!("To {}", app.title(&draft.id))
    };
    let b = panel(&name, active && app.focus == Focus::Input);
    let inner = b.inner(area);
    f.render_widget(b, area);
    f.render_widget(&draft.text, inner);
}
fn tree(f: &mut Frame, app: &App, rect: Rect, ids: &[String], counts: [usize; 3], active: bool) {
    let mut tree = vec![];
    let mut sel = 0;
    for (n, name) in ["Inbox", "Running", "Idle"].iter().enumerate() {
        tree.push(Line::from(
            format!(" ▾ {name} {}", counts[n]).fg([DANGER, WARN, MUTED][n]),
        ));
        for (i, id) in ids.iter().enumerate().filter(|(_, id)| app.group(id) == n) {
            let t = format!("   ◎ {}", app.title(id));
            tree.push(Line::from(if i == app.selected {
                sel = tree.len();
                t.bg(SELECT).bold()
            } else {
                t.fg(FG)
            }));
        }
    }
    f.render_widget(Clear, rect);
    f.render_widget(
        Paragraph::new(tree)
            .block(panel("Subjects", active))
            .scroll(((sel as u16 + 3).saturating_sub(rect.height), 0)),
        rect,
    )
}
fn preview(f: &mut Frame, app: &App, d: &Draft, area: Rect) {
    let w = ((area.width as u32 * 85 / 100) as u16)
        .max(80)
        .min(area.width.saturating_sub(2));
    let h = ((area.height as u32 * 85 / 100) as u16)
        .max(12)
        .min(area.height.saturating_sub(2));
    let rect = area.centered(Constraint::Length(w), Constraint::Length(h));
    let hint = " p pin · Esc close ";
    let b = panel("Preview", true).title(Line::from(hint).right_aligned());
    let inner = b.inner(rect);
    f.render_widget(Clear, rect);
    f.render_widget(b, rect);
    let [body, input] = Layout::vertical([
        Constraint::Min(2),
        Constraint::Length(app.editor().lines().len().clamp(1, 6) as u16 + 2),
    ])
    .areas(inner);
    reader(f, app, d, body, app.focus == Focus::Read);
    editor(f, app, d, input, true);
}
fn menus(f: &mut Frame, app: &App, middle: Rect, ids: &[String]) {
    if app.shortcuts.is_none() && app.overlay.is_empty() {
        return;
    }
    let mut selected = 0;
    let mut lines: Vec<Line> = vec![];
    let (label, r) = if let Some(menu) = app.shortcuts {
        let title = match menu {
            ShortcutMenu::Root => {
                if app.preview.is_none() {
                    lines.extend([" e   Subjects panel".into(), " f   Activity panel".into()]);
                }
                if app.can_close_tab() {
                    lines.push(" b   Tabs".into());
                }
                if app.uncertain().is_some() {
                    lines.push(" r   Review interrupted run".into());
                }
                lines.push(" n   Inbox".into());
                if app.quota_enabled() {
                    lines.push(" u   Usage".into());
                }
                lines.push(" h   Help".into());
                "Space"
            }
            ShortcutMenu::Tabs => {
                lines.push(" d   Close current tab".into());
                "Space b"
            }
        };
        let width = middle.width.min(30);
        let bottom = f.area().bottom().saturating_sub(1).max(middle.y);
        let height = (bottom - middle.y).min(lines.len() as u16 + 2);
        (
            title,
            Rect::new(middle.right() - width, bottom - height, width, height),
        )
    } else {
        if let Some((id, issue, attempt)) = &app.recovery {
            lines.extend([
                "Confirm only after all related processes have stopped."
                    .fg(WARN)
                    .into(),
                "Y marks this run failed and releases the workspace. Esc cancels.".into(),
                "Queued work may start immediately. No input will be replayed.".into(),
                "".into(),
                format!("Run {id}").into(),
                format!("Cause: {}", issue.as_str().unwrap_or("unknown")).into(),
            ]);
            if let Some(r) = app
                .uncertain()
                .filter(|r| r["id"] == *id && r["issue"] == *issue && r["attempt"] == *attempt)
            {
                lines.push(r["result"].as_str().unwrap_or_default().into());
            } else {
                lines.push(
                    "Run changed. Close this dialog and check again."
                        .fg(WARN)
                        .into(),
                );
            }
        } else if app.overlay == "Architect quota" {
            return quota::draw(f, app);
        } else if app.overlay == "Inbox" {
            selected = app.selected;
            for (i, s) in ids.iter().take_while(|s| app.group(s) == 0).enumerate() {
                let l = Line::from(app.title(s));
                lines.push(if i == selected { l.bg(SELECT) } else { l })
            }
            if lines.is_empty() {
                lines.push(" No subjects need input".into())
            }
        } else {
            lines.extend([
                concat!(
                    "Aeolus v",
                    env!("CARGO_PKG_VERSION"),
                    "   Commit ",
                    env!("AEOLUS_REVISION"),
                    env!("AEOLUS_SUFFIX")
                )
                .bold()
                .into(),
                concat!("License ", env!("CARGO_PKG_LICENSE"))
                    .fg(MUTED)
                    .into(),
                "".into(),
                "Ctrl+H/L panes or tmux   Ctrl+K reader   Ctrl+J draft".into(),
                "i/a or Ctrl+J insert   Enter send   Alt+Enter newline".into(),
                "Esc normal mode   h/j/k/l move   w/b words   x/dd delete".into(),
                "Enter preview   p pin   H/L switch tabs   Esc close preview".into(),
                "Reader   v/V select   y copy   yy line   yi( inside parentheses".into(),
                "R rotate   X cancel   q quit".into(),
                if app.quota_enabled() {
                    "Space b d close pinned tab   Space u usage"
                } else {
                    "Space b d close pinned tab"
                }
                .into(),
                "Space e Subjects   Space f Activity   Space n Inbox".into(),
            ]);
        }
        (app.overlay.as_str(), middle.inner(Margin::new(3, 1)))
    };
    f.render_widget(Clear, r);
    f.render_widget(
        Paragraph::new(lines)
            .block(panel(label, true))
            .wrap(Wrap { trim: false })
            .scroll(((selected as u16 + 3).saturating_sub(r.height), 0)),
        r,
    );
}
pub fn render(f: &mut Frame, app: &App) {
    let area = f.area();
    let pinned = &app.tabs[app.tab];
    let [top, middle, input, status] = Layout::vertical([
        Constraint::Length(1),
        Constraint::Min(2),
        Constraint::Length(pinned.text.lines().len().clamp(1, 8) as u16 + 2),
        Constraint::Length(1),
    ])
    .areas(area);
    let ids = app.tree();
    let counts = std::array::from_fn(|n| ids.iter().filter(|s| app.group(s) == n).count());
    header(f, app, top, counts);
    let base = app.preview.is_none();
    let compact = middle.width < 100;
    let right = if app.feed {
        (middle.width / 3).clamp(16, 36)
    } else {
        0
    };
    let left = if app.tree_open && !compact { 32 } else { 0 };
    let [side, center, feed] = Layout::horizontal([
        Constraint::Length(left),
        Constraint::Min(1),
        Constraint::Length(right),
    ])
    .areas(middle);
    reader(f, app, pinned, center, base && app.focus == Focus::Read);
    if app.feed {
        activity::render(f, app, feed, base && app.focus == Focus::Feed)
    }
    if left > 0 || (app.tree_open && app.focus == Focus::Tree) {
        let rect = if left > 0 {
            side
        } else {
            Rect::new(middle.x, middle.y, middle.width.min(34), middle.height)
        };
        tree(f, app, rect, &ids, counts, base && app.focus == Focus::Tree)
    }
    editor(f, app, pinned, input, base);
    if let Some(d) = &app.preview {
        preview(f, app, d, area)
    }
    let reading = app.focus == Focus::Read;
    let reader = app.draft().reader.borrow();
    let mode = if app.inserting() {
        "INSERT"
    } else if reading {
        reader.mode()
    } else {
        "NORMAL"
    };
    let pending = if reading { reader.pending() } else { "" };
    let focus = match app.focus {
        Focus::Read => "Reader",
        Focus::Input => "Draft",
        Focus::Tree => "Subjects",
        Focus::Feed => "Activity",
    };
    f.render_widget(
        Line::from(vec![
            format!(" {mode} {pending} ").fg(ACCENT),
            format!("{focus}  ").fg(FG),
            if app.online {
                "● ".fg(OK)
            } else {
                "Offline ".fg(DANGER)
            },
            app.draft()
                .save_error
                .as_ref()
                .unwrap_or(&app.info)
                .clone()
                .fg(FG),
        ]),
        status,
    );
    menus(f, app, middle, &ids);
}
