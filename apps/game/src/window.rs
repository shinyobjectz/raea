use super::*;

use winit::application::ApplicationHandler;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{Key, ModifiersState, NamedKey};
use winit::window::{Fullscreen, Window, WindowId};

pub(crate) struct Player {
    pub(crate) game: Game,
    pub(crate) window: Option<Arc<Window>>,
    pub(crate) stage: Option<raea_gpu_device::present::Present>,
    pub(crate) live: Option<Live>,
    pub(crate) input: raea_runtime_live::Input,
    pub(crate) mods: ModifiersState,
    pub(crate) start: Option<Instant>,
    pub(crate) frame: i64,
    pub(crate) error: Option<String>,
    /// when the window was asked for, and when its first paint (the splash) went up (lightspeed F5)
    pub(crate) launched: Instant,
}

impl Player {
    pub(crate) fn frame(&mut self) -> R<()> {
        // the game opened behind the splash, on the first redraw: a 3D game's first launch compiles its pipelines here
        // (seconds while the system's shader cache is cold). Its clock starts at the next frame, from nothing: keys and
        // pointer from the splash's time are let go, so frame 0 is a render's frame 0
        if self.live.is_none() {
            if self.stage.is_none() {
                let Some(window) = self.window.clone() else { return Ok(()) };
                let px = window.inner_size();
                self.stage = Some(raea_gpu_device::present::window(window, px.width, px.height, true)?);
            }
            let Some(stage) = self.stage.as_ref() else { return Ok(()) };
            let (w, h) = (stage.w, stage.h);
            let mut live = self.game.open((w, h))?;
            if self.game.has_3d {
                live.scene_3d();
            }
            live.open_mixer();
            self.live = Some(live);
            (self.start, self.frame) = (None, -1);
            self.input = Default::default();
            if probing() {
                eprintln!("raea game: playable {:.0} ms after launch", self.launched.elapsed().as_secs_f64() * 1e3);
            }
            return Ok(());
        }
        let (Some(live), Some(stage)) = (self.live.as_mut(), self.stage.as_mut()) else { return Ok(()) };
        if self.start.is_none() {
            // input winit queued while the open blocked is delivered before this frame: let go of it too
            self.input = Default::default();
        }
        let start = *self.start.get_or_insert_with(Instant::now);
        // every frame due by now; presented every refresh (vsync paces the loop), a new frame or not
        live.catch_up(&mut self.frame, start.elapsed().as_secs_f64(), &mut self.input, true)?;
        live.present(stage, true)?;
        Ok(())
    }

    /// A resize, or the game's input once it has opened (what came during the splash is let go).
    fn take(&mut self, ev: &WindowEvent) {
        if let Some(w) = self.window.as_ref() {
            self.input.event(ev, w, self.stage.as_mut(), self.live.as_mut());
        }
    }

    /// A key that is the player's own, not the game's: Cmd+Q or Cmd+W quits, F11 or Cmd+F toggles fullscreen, and
    /// anything else held with Cmd is left to the system.
    fn shortcut(&self, el: &ActiveEventLoop, event: &winit::event::KeyEvent) -> bool {
        let cmd = self.mods.super_key();
        if event.state == ElementState::Pressed && !event.repeat {
            let ch = match &event.logical_key {
                Key::Character(c) => c.to_lowercase(),
                _ => String::new(),
            };
            if cmd && (ch == "q" || ch == "w") {
                el.exit();
                return true;
            }
            if matches!(event.logical_key, Key::Named(NamedKey::F11)) || (cmd && ch == "f") {
                self.toggle_fullscreen();
                return true;
            }
        }
        cmd
    }

    pub(crate) fn toggle_fullscreen(&self) {
        if let Some(w) = &self.window {
            w.set_fullscreen(if w.fullscreen().is_some() { None } else { Some(Fullscreen::Borderless(None)) });
        }
    }
}

impl ApplicationHandler for Player {
    fn resumed(&mut self, el: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        // the composition's shape, as large as fits in most of the screen
        let (cw, ch) = (self.game.w as f64, self.game.h as f64);
        let (sw, sh) = el.primary_monitor().map(|m| { let s = m.size().to_logical::<f64>(m.scale_factor()); (s.width, s.height) }).unwrap_or((1440.0, 900.0));
        let k = (sw * 0.85 / cw).min(sh * 0.85 / ch).min(1.0);
        let attrs = Window::default_attributes().with_title(&self.game.name).with_inner_size(winit::dpi::LogicalSize::new((cw * k).round(), (ch * k).round()));
        // RAEA_PLAYER_PROBE=1: the launch measured with no window on anyone's screen (hidden, never active), its first
        // paint and playable times printed, and the player gone 2 s after it's playable
        let attrs = if probing() { attrs.with_visible(false).with_active(false) } else { attrs };
        let window = match el.create_window(attrs) {
            Ok(w) => Arc::new(w),
            Err(e) => {
                self.error = Some(format!("window: {e}"));
                el.exit();
                return;
            }
        };
        // the first paint at once, with nothing of ours compiled (lightspeed F5): the window's own background, dark, with
        // the game's name as its title; the stage (whose pipelines compile on a first launch) and the game open on the
        // first redraw, so the window never sits empty however long that takes
        raea_gpu_device::present::window_background(&*window, [0.05, 0.05, 0.063]);
        if probing() {
            eprintln!("raea game: first paint {:.0} ms after launch", self.launched.elapsed().as_secs_f64() * 1e3);
        }
        window.request_redraw();
        self.window = Some(window);
    }

    fn window_event(&mut self, el: &ActiveEventLoop, _id: WindowId, ev: WindowEvent) {
        match ev {
            WindowEvent::CloseRequested => el.exit(),
            WindowEvent::ModifiersChanged(m) => self.mods = m.state(),
            WindowEvent::Focused(false) => self.input.keys.clear(),
            WindowEvent::KeyboardInput { ref event, .. } if self.shortcut(el, event) => {}
            WindowEvent::RedrawRequested => {
                if probing() && self.start.is_some_and(|s| s.elapsed().as_secs_f64() > 2.0) {
                    el.exit();
                    return;
                }
                if let Err(e) = self.frame() {
                    self.error = Some(e);
                    el.exit();
                }
                if let Some(w) = self.window.as_ref() {
                    w.request_redraw();
                }
            }
            ev => self.take(&ev),
        }
    }
}

pub(crate) fn probing() -> bool {
    raea_io_home::env_on("RAEA_PLAYER_PROBE")
}

pub(crate) fn windowed(game: Game) -> R<String> {
    let el = EventLoop::new().map_err(|e| format!("event loop: {e}"))?;
    el.set_control_flow(ControlFlow::Poll);
    let mut p = Player { game, window: None, stage: None, live: None, input: Default::default(), mods: ModifiersState::empty(), start: None, frame: -1, error: None, launched: Instant::now() };
    el.run_app(&mut p).map_err(|e| format!("event loop: {e}"))?;
    if let Some(l) = p.live.as_mut() {
        l.silence();
    }
    match p.error {
        Some(e) => Err(e),
        None => Ok(String::new()),
    }
}
