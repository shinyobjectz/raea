//! Fixed binary layouts of the components a stripped build keeps no TypeTree for, read from their bytes and refused
//! unless they end exactly where the layout says.

use super::*;

/// A little-endian cursor over one object's bytes.
pub(super) struct Cur<'b> {
    pub(super) b: &'b [u8],
    pub(super) at: usize,
}

impl<'b> Cur<'b> {
    pub(super) fn new(b: &'b [u8]) -> Self {
        Cur { b, at: 0 }
    }
    pub(super) fn take(&mut self, n: usize) -> Option<&'b [u8]> {
        let s = self.b.get(self.at..self.at.checked_add(n)?)?;
        self.at += n;
        Some(s)
    }
    pub(super) fn u8(&mut self) -> Option<u8> {
        self.take(1).map(|s| s[0])
    }
    pub(super) fn i32(&mut self) -> Option<i32> {
        self.take(4).and_then(|s| crate::le::at(s, 0))
    }
    pub(super) fn f32(&mut self) -> Option<f32> {
        self.take(4).and_then(|s| crate::le::at::<f32>(s, 0)).filter(|v| v.is_finite())
    }
    pub(super) fn align(&mut self) {
        self.at = (self.at + 3) & !3;
    }
    pub(super) fn bool(&mut self) -> Option<bool> {
        let v = self.u8()?;
        self.align();
        (v <= 1).then_some(v == 1)
    }
    pub(super) fn pptr(&mut self) -> Option<ObjectReference> {
        let file_id = self.i32()?;
        let s = self.take(8)?;
        Some(ObjectReference { file_id, path_id: i64::from_le_bytes(s.try_into().ok()?) })
    }
    pub(super) fn string(&mut self) -> Option<()> {
        let n = usize::try_from(self.i32()?).ok()?;
        self.take(n)?;
        self.align();
        Some(())
    }
    pub(super) fn floats<const N: usize>(&mut self) -> Option<[f32; N]> {
        let mut o = [0.0; N];
        for v in &mut o {
            *v = self.f32()?;
        }
        Some(o)
    }
    pub(super) fn done(&self) -> bool {
        self.at == self.b.len()
    }
}


pub(super) struct RectLayout {
    pub(super) anchored: [f32; 2],
    pub(super) anchor_min: [f32; 2],
    pub(super) anchor_max: [f32; 2],
    pub(super) size_delta: [f32; 2],
    pub(super) pivot: [f32; 2],
}

impl RectLayout {
    /// Its rect's size, and its place in its parent's rect from its anchors (Unity computes the local position from
    /// these; a build may store that position as zero).
    pub(super) fn place(&self, parent: Option<Rect>) -> ([f32; 2], Option<[f32; 2]>) {
        let parent_size = parent.map(|r| r.size).unwrap_or(self.size_delta);
        let size = [0, 1].map(|a| parent_size[a] * (self.anchor_max[a] - self.anchor_min[a]) + self.size_delta[a]);
        let at = parent.map(|pr| {
            [0, 1].map(|a| {
                let anchor = self.anchor_min[a] + (self.anchor_max[a] - self.anchor_min[a]) * self.pivot[a];
                (anchor - pr.pivot[a]) * pr.size[a] + self.anchored[a]
            })
        });
        (size, at)
    }
}

/// RectTransform: Transform's fields, then anchors, anchored position, size delta and pivot.
pub(super) fn rect_transform(b: &[u8]) -> Option<RectLayout> {
    let mut c = Cur::new(b);
    c.pptr()?;
    c.floats::<10>()?;
    let n = usize::try_from(c.i32()?).ok()?;
    c.take(n.checked_mul(12)?)?;
    c.pptr()?;
    let [ax, ay, bx, by, x, y, w, h, px, py] = c.floats::<10>()?;
    c.done().then_some(RectLayout {
        anchored: [x, y],
        anchor_min: [ax, ay],
        anchor_max: [bx, by],
        size_delta: [w, h],
        pivot: [px, py],
    })
}

pub(super) struct SpriteRendererLayout {
    pub(super) enabled: bool,
    pub(super) layer_id: i32,
    pub(super) order: i16,
    pub(super) sprite: ObjectReference,
    pub(super) color: [f32; 4],
    pub(super) flip: [bool; 2],
    pub(super) draw_mode: i32,
    pub(super) size: [f32; 2],
}

/// SpriteRenderer: Renderer's fields (version-dependent, so not walked), then the sprite and the fields after it, read
/// from the end: its colour, flips, draw mode and size, adaptive threshold, tile mode, was-assigned and mask
/// interaction (Unity 2019 to 2022 add the sprite sort point last). The sorting layer and order sit just before the
/// sprite, or 4 bytes before it (Unity 6). Each arrangement is checked: flags 0 or 1, a draw mode, colours in range,
/// a sorting layer the TagManager knows.
pub(super) fn sprite_renderer(b: &[u8], layers: &HashMap<i32, i64>) -> Option<SpriteRendererLayout> {
    let n = b.len();
    for tail in [0usize, 4] {
        let Some(at) = n.checked_sub(60 + tail) else {
            continue;
        };
        let mut c = Cur::new(b);
        c.at = at;
        let (Some(sprite), Some(color), Some(fx), Some(fy)) = (c.pptr(), c.floats::<4>(), c.u8(), c.u8()) else {
            continue;
        };
        c.align();
        let (Some(draw_mode), Some(size)) = (c.i32(), c.floats::<2>()) else {
            continue;
        };
        if !(fx <= 1
            && fy <= 1
            && (0..=2).contains(&draw_mode)
            && color.iter().all(|v| (-0.01..=4.0).contains(v))
            && sprite.file_id >= 0)
        {
            continue;
        }
        for gap in [4usize, 0] {
            let Some(s0) = at.checked_sub(8 + gap) else {
                continue;
            };
            let (Some(layer_id), Some(order)) = (crate::le::at::<i32>(b, s0), b.get(s0 + 6..s0 + 8)) else {
                continue;
            };
            if layer_id == 0 || layers.contains_key(&layer_id) {
                let order = i16::from_le_bytes([order[0], order[1]]);
                return Some(SpriteRendererLayout {
                    enabled: b.get(12).copied().unwrap_or(1) != 0,
                    layer_id,
                    order,
                    sprite,
                    color,
                    flip: [fx == 1, fy == 1],
                    draw_mode,
                    size,
                });
            }
        }
    }
    None
}

pub(super) struct ImageLayout {
    pub(super) enabled: bool,
    pub(super) color: [f32; 4],
    pub(super) sprite: ObjectReference,
    pub(super) kind: i32,
    pub(super) preserve_aspect: bool,
    pub(super) fill_center: bool,
    pub(super) fill_method: i32,
    pub(super) fill_amount: f32,
    pub(super) fill_origin: i32,
    pub(super) ppu_multiplier: f32,
}

/// uGUI's Image (and RawImage): MonoBehaviour's header, Graphic's and MaskableGraphic's fields (with their
/// persistent-call list), then the Image's own.
pub(super) fn ui_image(b: &[u8], raw: bool) -> Option<ImageLayout> {
    let mut c = Cur::new(b);
    c.pptr()?;
    let enabled = c.bool()?;
    c.pptr()?;
    c.string()?;
    c.pptr()?; // material
    let color = c.floats::<4>()?;
    c.bool()?; // raycast target
    c.floats::<4>()?; // raycast padding
    c.bool()?; // maskable
    let calls = usize::try_from(c.i32()?).ok()?;
    for _ in 0..calls {
        c.pptr()?;
        c.string()?;
        c.string()?;
        c.i32()?;
        c.pptr()?;
        c.string()?;
        c.i32()?;
        c.f32()?;
        c.string()?;
        c.bool()?;
        c.i32()?;
    }
    if raw {
        let sprite = c.pptr()?;
        c.floats::<4>()?;
        return c.done().then_some(ImageLayout {
            enabled,
            color,
            sprite,
            kind: 0,
            preserve_aspect: false,
            fill_center: true,
            fill_method: 0,
            fill_amount: 1.0,
            fill_origin: 0,
            ppu_multiplier: 1.0,
        });
    }
    let sprite = c.pptr()?;
    let kind = c.i32()?;
    let preserve_aspect = c.bool()?;
    let fill_center = c.bool()?;
    let fill_method = c.i32()?;
    let fill_amount = c.f32()?;
    c.bool()?;
    let fill_origin = c.i32()?;
    c.bool()?;
    let ppu_multiplier = c.f32()?;
    c.done().then_some(ImageLayout {
        enabled,
        color,
        sprite,
        kind,
        preserve_aspect,
        fill_center,
        fill_method,
        fill_amount,
        fill_origin,
        ppu_multiplier,
    })
}

pub(super) struct CameraLayout {
    pub(super) orthographic: bool,
    pub(super) size: f32,
    pub(super) fov: f32,
    pub(super) background: [f32; 4],
}

/// Camera: its background colour after the clear flags, and from the end its projection.
pub(super) fn camera_of(b: &[u8]) -> Option<CameraLayout> {
    let n = b.len();
    let background = {
        let mut c = Cur::new(b);
        c.at = 20;
        c.floats::<4>()?
    };
    let ortho = *b.get(n.checked_sub(56)?)?;
    let size = crate::le::at::<f32>(b, n - 52).filter(|v| v.is_finite())?;
    let fov = crate::le::at::<f32>(b, n - 60).filter(|v| v.is_finite())?;
    let (near, far) = (crate::le::at::<f32>(b, n - 68).filter(|v| v.is_finite())?, crate::le::at::<f32>(b, n - 64).filter(|v| v.is_finite())?);
    let ok = ortho <= 1 && size > 0.0 && size < 1e5 && fov > 0.0 && fov < 180.0 && near > 0.0 && far > near;
    ok.then_some(CameraLayout { orthographic: ortho == 1, size, fov, background })
}

/// GameObject: m_IsActive after its components, layer, name and tag.
pub(super) fn game_object_active(c: &AssetCollection, k: SceneObjectKey) -> Option<bool> {
    let file = &c.serialized_files()[k.file_index].file;
    let oi = file.objects.iter().position(|o| o.path_id == k.path_id && o.class_id == GAME_OBJECT)?;
    let b = file.read_object_bytes(oi, 1 << 20).ok()?;
    let mut cur = Cur::new(&b);
    let n = usize::try_from(cur.i32()?).ok()?;
    cur.take(n.checked_mul(12)?)?;
    cur.i32()?;
    cur.string()?;
    cur.take(2)?;
    let v = cur.u8()?;
    (v <= 1).then_some(v == 1)
}

/// Sorting layers' draw order by their unique id (TagManager).
pub(super) fn sorting_layers(studio: &Studio) -> HashMap<i32, i64> {
    let mut out = HashMap::new();
    for o in studio.objects().filter(|o| o.class_id() == 78) {
        let Ok(b) = o.read_raw(1 << 20) else { continue };
        let mut c = Cur::new(&b);
        let ok = (|| {
            for _ in 0..2 {
                let n = usize::try_from(c.i32()?).ok()?;
                for _ in 0..n {
                    c.string()?;
                }
            }
            let n = usize::try_from(c.i32()?).ok()?;
            let mut v = vec![];
            for i in 0..n {
                c.string()?;
                let id = c.i32()?;
                v.push((id, i as i64));
            }
            Some(v)
        })();
        if let Some(v) = ok {
            out.extend(v);
        }
    }
    out
}

/// Each scene file's name by its index (BuildSettings), as its path's stem: "Assets/Scenes/Game.unity" -> "Game".
pub(super) fn scene_names(studio: &Studio) -> Vec<String> {
    for o in studio.objects().filter(|o| o.class_id() == 141) {
        if let Ok(bs) = o.read_build_settings(ProjectSettingsReadLimits::default()) {
            if let Some(v) = bs.scenes.or(bs.levels) {
                return v
                    .iter()
                    .map(|p| p.rsplit('/').next().unwrap_or(p).trim_end_matches(".unity").to_string())
                    .collect();
            }
        }
    }
    vec![]
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn bytes(parts: &[&[u8]]) -> Vec<u8> {
        parts.concat()
    }
    pub(super) fn f(v: &[f32]) -> Vec<u8> {
        v.iter().flat_map(|x| x.to_le_bytes()).collect()
    }
    pub(super) fn pptr(path: i64) -> Vec<u8> {
        [0i32.to_le_bytes().to_vec(), path.to_le_bytes().to_vec()].concat()
    }

    #[test]
    pub(super) fn a_rect_transform_reads_as_unity_lays_it_out_and_nothing_else_does() {
        let b = bytes(&[
            &pptr(7),
            &f(&[0., 0., 0., 1., 0., 0., 0., 1., 1., 1.]),
            &1i32.to_le_bytes(),
            &pptr(9)[..12],
            &pptr(3),
            &f(&[0.5, 1.0, 0.5, 1.0, 10.0, -20.0, 100.0, 50.0, 0.5, 0.5]),
        ]);
        let r = rect_transform(&b).expect("reads");
        assert_eq!((r.anchor_min, r.anchored, r.size_delta), ([0.5, 1.0], [10.0, -20.0], [100.0, 50.0]));
        // a byte more or less is another layout, refused rather than misread
        assert!(rect_transform(&b[..b.len() - 4]).is_none());
        assert!(rect_transform(&[b.as_slice(), &[0u8; 4]].concat()).is_none());
    }

    #[test]
    pub(super) fn a_ui_part_stands_where_its_anchors_put_it() {
        // a 100 x 50 part anchored to the top centre of a 400 x 300 parent pivoted at its centre, nudged 10 right
        let r = RectLayout {
            anchored: [10.0, -25.0],
            anchor_min: [0.5, 1.0],
            anchor_max: [0.5, 1.0],
            size_delta: [100.0, 50.0],
            pivot: [0.5, 0.5],
        };
        let (size, at) = r.place(Some(Rect { size: [400.0, 300.0], pivot: [0.5, 0.5] }));
        assert_eq!(size, [100.0, 50.0]);
        assert_eq!(at, Some([10.0, 125.0]));
        // stretched across its parent: the parent's size plus its delta
        let s = RectLayout {
            anchored: [0.0, 0.0],
            anchor_min: [0.0, 0.0],
            anchor_max: [1.0, 1.0],
            size_delta: [-20.0, -20.0],
            pivot: [0.5, 0.5],
        };
        assert_eq!(
            s.place(Some(Rect { size: [400.0, 300.0], pivot: [0.0, 0.0] })),
            ([380.0, 280.0], Some([200.0, 150.0]))
        );
    }
}
