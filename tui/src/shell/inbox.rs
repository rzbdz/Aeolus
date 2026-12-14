use super::{App, items};
use ratatui::crossterm::event::KeyCode::{self, *};
use serde_json::{Value, json};

impl App {
    pub(crate) fn inbox(&self) -> &[Value] {
        items(&self.data["inbox"])
    }
    pub(crate) fn count(&self, id: &str) -> usize {
        self.inbox().iter().filter(|i| i["subject"] == id).count()
    }
    pub(crate) fn inbox_index(&self) -> Option<usize> {
        let id = self.inbox_target.as_deref()?;
        self.inbox().iter().position(|row| row["id"] == id)
    }
    pub(super) fn show_inbox(&mut self) {
        self.overlay = "Inbox".into();
        self.inbox_target = self
            .inbox()
            .first()
            .and_then(|v| v["id"].as_str())
            .map(String::from);
    }
    pub(super) fn inbox_key(&mut self, key: KeyCode) {
        let index = self.inbox_index();
        match key {
            Down | Char('j') | Up | Char('k') => {
                let n = if matches!(key, Up | Char('k')) {
                    index.unwrap_or_default().saturating_sub(1)
                } else {
                    index
                        .map(|i| (i + 1).min(self.inbox().len() - 1))
                        .unwrap_or_default()
                };
                self.inbox_target = self
                    .inbox()
                    .get(n)
                    .and_then(|v| v["id"].as_str())
                    .map(String::from);
            }
            Enter => {
                // A refresh can remove the selected item while Enter is in flight.
                // Never substitute whichever item moved into the same row.
                if let Some(i) = index {
                    let item = self.inbox()[i].clone();
                    self.overlay.clear();
                    self.open_notice(&item);
                } else {
                    self.show_inbox();
                }
            }
            Esc | Char('q') => self.overlay.clear(),
            _ => {}
        }
    }
    pub(super) fn open_notice(&mut self, item: &Value) {
        if let (Some(subject), Some(key)) = (item["subject"].as_str(), item["id"].as_str()) {
            self.open(subject.to_owned());
            *self.draft_mut().seek.get_mut() = Some(key.to_owned());
        }
    }
    pub fn take_read(&self) -> Option<(String, Value)> {
        let id = self.viewed.take()?;
        self.online.then(|| {
            (
                format!("inbox/{id}/read"),
                json!({"requestId":format!("read-{id}")}),
            )
        })
    }
}
