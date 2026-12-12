use ratatui::style::Color;
pub const FG: Color = Color::Rgb(0xc0, 0xca, 0xf5);
pub const MUTED: Color = Color::Rgb(0x56, 0x5f, 0x89);
pub const SELECT: Color = Color::Rgb(0x2e, 0x3c, 0x64);
pub const ACCENT: Color = Color::Rgb(0x7a, 0xa2, 0xf7);
pub const CURSOR: Color = Color::Rgb(0xa1, 0xb0, 0xc6);
pub const OK: Color = Color::Rgb(0x9e, 0xce, 0x6a);
pub const WARN: Color = Color::Rgb(0xe0, 0xaf, 0x68);
pub const DANGER: Color = Color::Rgb(0xf7, 0x76, 0x8e);

pub struct Theme {
    pub fg: Color,
    pub muted: Color,
    pub surface: Color,
    pub info: Color,
    pub subtle: Color,
    pub accent: Color,
}
impl Default for Theme {
    fn default() -> Self {
        Self {
            fg: FG,
            muted: MUTED,
            surface: SELECT,
            info: OK,
            subtle: MUTED,
            accent: ACCENT,
        }
    }
}
