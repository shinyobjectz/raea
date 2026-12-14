//! A frame drawn with as many path-traced samples as it asks for (<Pathtracer samples={N}>, RAEA_LIGHT_SPP=N).

use super::*;

impl Engine {
    /// The frame at `f` with its path-traced samples, from a fresh accumulation: each sample after the first is the app
    /// updated again at the same clock, its plugins' clock not armed so they hold (`draw` itself leaves a frame drawn
    /// again as it was, so N draws were one sample). Without ray tracing in the build, one draw.
    pub fn draw_samples(&mut self, f: i64) {
        // and after a load or a cut, raea GI's world cache learned at this frame first (as many updates again)
        #[cfg(feature = "raytracing")]
        let (spp, warm) = (raea_runtime_render_raytrace::fresh_samples(self.app.world_mut()), raea_runtime_render_raytrace::gi::take_warm(self.app.world_mut()));
        #[cfg(not(feature = "raytracing"))]
        let (spp, warm) = (1, 0);
        self.draw(f);
        for _ in 1..spp as usize + warm {
            self.app.update();
        }
    }
}
