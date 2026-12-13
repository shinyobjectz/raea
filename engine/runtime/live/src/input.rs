//! A window's events as a live composition's input: the keys held, the pointer in composition px and the wheel turned,
//! read the same way by `raea play` and raea-game.

use winit::event::{ElementState, MouseButton, TouchPhase, WindowEvent};
use winit::keyboard::{Key, NamedKey};

use crate::{Live, R, keys_with_wheel, wheel_px};

#[derive(Default)]
pub struct Input {
    pub keys: Vec<String>,
    pub pointer: Option<(f64, f64, bool)>,
    /// the wheel turned since the last frame (CSS px, down positive): an app screen's scroll (engine/runtime/page/src/screen.rs)
    pub wheel: f64,
}

fn key_name(k: &Key) -> Option<String> {
    Some(match k {
        Key::Named(NamedKey::ArrowLeft) => "ArrowLeft".into(),
        Key::Named(NamedKey::ArrowRight) => "ArrowRight".into(),
        Key::Named(NamedKey::ArrowUp) => "ArrowUp".into(),
        Key::Named(NamedKey::ArrowDown) => "ArrowDown".into(),
        Key::Named(NamedKey::Space) => " ".into(),
        Key::Named(NamedKey::Enter) => "Enter".into(),
        Key::Named(NamedKey::Escape) => "Escape".into(),
        Key::Named(NamedKey::Shift) => "Shift".into(),
        Key::Named(NamedKey::Tab) => "Tab".into(),
        Key::Named(NamedKey::Backspace) => "Backspace".into(),
        Key::Character(c) => c.to_string(),
        _ => return None,
    })
}

impl Input {
    fn hold(&mut self, k: String, state: ElementState) {
        match state {
            ElementState::Pressed if !self.keys.contains(&k) => self.keys.push(k),
            ElementState::Released => self.keys.retain(|x| *x != k),
            _ => {}
        }
    }

    /// Takes `ev` when it is a resize or input (any other event is left alone); input counts once the composition is
    /// open. It is shown whole in the window, centred (object-fit contain), and the pointer and touches are in its px.
    pub fn event(&mut self, ev: &WindowEvent, window: &winit::window::Window, stage: Option<&mut raea_gpu_device::present::Present>, live: Option<&mut Live>) {
        if let (WindowEvent::Resized(px), Some(s)) = (ev, stage) {
            let _ = s.resize(px.width, px.height);
        }
        let Some(live) = live else { return };
        let (w, h) = (live.w as f64, live.h as f64);
        let at = |x: f64, y: f64| {
            let s = window.inner_size();
            let k = (s.width as f64 / w).min(s.height as f64 / h);
            ((x - (s.width as f64 - w * k) / 2.0) / k, (y - (s.height as f64 - h * k) / 2.0) / k)
        };
        match ev {
            WindowEvent::Resized(px) => live.resize(px.width, px.height),
            WindowEvent::KeyboardInput { event, .. } => {
                if let Some(k) = key_name(&event.logical_key) {
                    self.hold(k, event.state);
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                let (x, y) = at(position.x, position.y);
                self.pointer = Some((x, y, self.pointer.is_some_and(|p| p.2)));
            }
            WindowEvent::MouseWheel { delta, .. } => self.wheel += wheel_px(delta, window.scale_factor()),
            WindowEvent::MouseInput { state, button: MouseButton::Left, .. } => {
                if let Some(p) = self.pointer.as_mut() {
                    p.2 = *state == ElementState::Pressed;
                }
            }
            // the other buttons held, as marked keys a game's useInput() reads as `buttons` (games.ts wireKeys)
            WindowEvent::MouseInput { state, button, .. } => {
                let name = match button {
                    MouseButton::Other(n) => format!("Other{n}"),
                    b => format!("{b:?}"),
                };
                self.hold(format!("Mouse:{name}"), *state);
            }
            // fingers, as marked keys "Touch:ID:X:Y" in composition px (useInput().touches)
            WindowEvent::Touch(t) => {
                let prefix = format!("Touch:{}:", t.id);
                self.keys.retain(|x| !x.starts_with(&prefix));
                if matches!(t.phase, TouchPhase::Started | TouchPhase::Moved) {
                    let (x, y) = at(t.location.x, t.location.y);
                    self.keys.push(format!("{prefix}{x}:{y}"));
                }
            }
            _ => {}
        }
    }
}

impl Live {
    /// Steps every frame due `elapsed` seconds in, each with this moment's input (four at most when behind; past that
    /// the clock jumps), and returns how many. `late`: each step is told how far behind its own time it runs, so its
    /// sound is placed where it should be now.
    pub fn catch_up(&mut self, frame: &mut i64, elapsed: f64, input: &mut Input, late: bool) -> R<u64> {
        let due = (elapsed * self.fps).floor() as i64;
        let mut n = 0;
        while *frame < due && n < 4 {
            *frame += 1;
            let lag = if late { elapsed - *frame as f64 / self.fps } else { 0.0 };
            let keys = keys_with_wheel(&input.keys, &mut input.wheel);
            self.step_at(*frame, &keys, input.pointer, lag)?;
            n += 1;
        }
        *frame = (*frame).max(due);
        Ok(n)
    }
}
