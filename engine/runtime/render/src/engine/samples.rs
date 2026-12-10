//! A frame drawn with as many path-traced samples as it asks for (<Pathtracer samples={N}>, RAEA_LIGHT_SPP=N).

use super::*;

impl Engine {
    /// The frame at `f` with its path-traced samples, from a fresh accumulation: each sample after the first is the app
    /// updated again at the same clock, its plugins' clock not armed so they hold (`draw` itself leaves a frame drawn
    /// again as it was, so N draws were one sample). Without ray tracing in the build, one draw.
    pub fn draw_samples(&mut self, f: i64) {
        #[cfg(feature = "raytracing")]
        let spp = raea_render_raytrace::fresh_samples(self.app.world_mut());
        #[cfg(not(feature = "raytracing"))]
        let spp = 1;
        self.draw(f);
        for _ in 1..spp {
            self.app.update();
        }
    }
}
