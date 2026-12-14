//! One scene rebuilt: its nodes, their rects and pictures, draw order, camera and clips.

use super::*;

impl<'a> Reader<'a> {
    pub(super) fn build(
        &mut self,
        h: &SceneHierarchy,
        graph: Option<&AnimationGraph>,
        name: &str,
        roots: &[SceneObjectKey],
    ) -> Result<Built, String> {
        let mut s = Scene { name: name.to_string(), ..Default::default() };
        let mut problems = vec![];
        let mut index: HashMap<SceneObjectKey, usize> = HashMap::new();
        let mut irs: Vec<ModelIr> = vec![];
        for &root in roots {
            let ir =
                build_model_ir_for_game_object(self.c, h, root, ModelIrLimits::default()).map_err(|e| e.to_string())?;
            let base = s.nodes.len();
            // only the root's own subtree: the ancestors kept as context (export_content false) are left out
            let keep: Vec<usize> = (0..ir.nodes.len()).filter(|&i| ir.nodes[i].export_content).collect();
            for (j, &i) in keep.iter().enumerate() {
                index.insert(ir.nodes[i].object, base + j);
            }
            for &i in &keep {
                let n = &ir.nodes[i];
                let mut node = Node::named(&n.name);
                if let Some(t) = &n.transform {
                    node.translation = [t.local_position.x, t.local_position.y, -t.local_position.z];
                    node.rotation =
                        norm([-t.local_rotation.x, -t.local_rotation.y, t.local_rotation.z, t.local_rotation.w]);
                    node.scale = [t.local_scale.x, t.local_scale.y, t.local_scale.z];
                }
                s.nodes.push(node);
            }
            for &i in &keep {
                let n = &ir.nodes[i];
                let me = index[&n.object];
                s.nodes[me].children = n.children.iter().filter_map(|c| index.get(c).copied()).collect();
            }
            s.roots.push(index[&root]);
            irs.push(ir);
        }
        let parent: HashMap<usize, usize> =
            s.nodes.iter().enumerate().flat_map(|(p, n)| n.children.iter().map(move |&c| (c, p))).collect();

        // what each node holds, in the Transforms' own child order (a canvas draws its children in this order)
        let mut order: Vec<(SceneObjectKey, usize)> = vec![];
        for &root in roots {
            let mut stack = vec![root];
            while let Some(k) = stack.pop() {
                if let Some(&i) = index.get(&k) {
                    order.push((k, i));
                }
                let mut kids = self.ordered_children(h, k);
                kids.reverse();
                stack.extend(kids);
            }
        }
        for (k, i) in &order {
            let kids: Vec<usize> = self.ordered_children(h, *k).iter().filter_map(|c| index.get(c).copied()).collect();
            if kids.len() == s.nodes[*i].children.len() {
                s.nodes[*i].children = kids;
            }
        }
        let mut rects: HashMap<usize, Rect> = HashMap::new();
        let mut alpha: HashMap<usize, f32> = HashMap::new();
        let mut active: HashMap<usize, bool> = HashMap::new();
        let mut draws: Vec<Picture> = vec![];
        let (mut texts, mut effects, mut camera) = (vec![], vec![], None);
        let mut nodes_json = vec![];
        let mut screen: Option<[f32; 2]> = None;
        for (t, &(k, i)) in order.iter().enumerate() {
            let comps = self.comps(k);
            let up = parent.get(&i).copied();
            let parent_alpha = up.and_then(|p| alpha.get(&p).copied()).unwrap_or(1.0);
            let parent_active = up.and_then(|p| active.get(&p).copied()).unwrap_or(true);
            let me_active = parent_active && game_object_active(self.c, k).unwrap_or(true);
            active.insert(i, me_active);
            let mut a = parent_alpha;
            // the RectTransform: its rect from its parent's
            let tr = h.node(k).and_then(|n| n.transform.as_ref()).map(|t| t.component);
            if let Some(tk) = tr {
                let file = &self.c.serialized_files()[tk.file_index].file;
                if let Some(oi) =
                    file.objects.iter().position(|o| o.path_id == tk.path_id && o.class_id == RECT_TRANSFORM)
                {
                    if let Some(rt) = self.raw(tk.file_index, oi).and_then(|b| rect_transform(&b)) {
                        let parent_rect = up.and_then(|p| rects.get(&p)).copied();
                        let (size, at) = rt.place(parent_rect);
                        if let Some(at) = at {
                            s.nodes[i].translation[0] = at[0];
                            s.nodes[i].translation[1] = at[1];
                        }
                        rects.insert(i, Rect { size, pivot: rt.pivot });
                    } else {
                        problems.push(format!("{}: RectTransform layout not read", s.nodes[i].name));
                    }
                }
            }
            for c in &comps {
                match c.class {
                    CANVAS_GROUP => {
                        if let Some(v) =
                            self.raw(c.file, c.index).and_then(|b| crate::le::at::<f32>(&b, 16).filter(|v| v.is_finite())).filter(|v| (0.0..=1.0).contains(v))
                        {
                            a *= v;
                        }
                    }
                    CANVAS if screen.is_none() => {
                        let mode = self.raw(c.file, c.index).and_then(|b| crate::le::at::<i32>(&b, 16));
                        if let (Some(0 | 1), Some(r)) = (mode, rects.get(&i)) {
                            screen = Some(r.size);
                        }
                    }
                    CAMERA => {
                        if let Some(cam) = self.raw(c.file, c.index).and_then(|b| camera_of(&b)) {
                            camera.get_or_insert((i, cam));
                        }
                    }
                    PARTICLES => effects.push(i),
                    MONO_BEHAVIOUR
                        if c.script.ends_with("TextMeshProUGUI")
                            || c.script.ends_with("TextMeshPro")
                            || c.script == "UnityEngine.UI.Text" =>
                    {
                        texts.push(i)
                    }
                    _ => {}
                }
            }
            alpha.insert(i, a);
            if !me_active {
                continue;
            }
            for c in &comps {
                let Some(b) = self.raw(c.file, c.index) else {
                    continue;
                };
                if c.class == SPRITE_RENDERER {
                    let Some(sr) = sprite_renderer(&b, &self.layers) else {
                        problems.push(format!("{}: SpriteRenderer layout not read", s.nodes[i].name));
                        continue;
                    };
                    if !sr.enabled {
                        continue;
                    }
                    let Some(art) = self.target(c.file, sr.sprite) else {
                        continue;
                    };
                    let layer = *self.layers.get(&sr.layer_id).unwrap_or(&0);
                    // a material that draws its own texture over the quad: that texture, stretched over the same rect
                    let drawn =
                        self.drawn_with(c.file, c.index).and_then(|k| Some(art_image(self.arts[&k].as_ref()?, k)));
                    let Some(sa) = self.art(art) else {
                        problems.push(format!("{}: its sprite didn't decode", s.nodes[i].name));
                        continue;
                    };
                    let (w, hgt) = (sa.size[0] / sa.ppu, sa.size[1] / sa.ppu);
                    let (dw, dh) = if sr.draw_mode != 0 && sr.size[0] > 0.0 && sr.size[1] > 0.0 {
                        (sr.size[0], sr.size[1])
                    } else {
                        (w, hgt)
                    };
                    let x0 = -sa.pivot[0] * dw;
                    let y0 = -sa.pivot[1] * dh;
                    let slice = (sr.draw_mode == 1 && sa.border.iter().any(|b| *b > 0.0))
                        .then(|| (sa.border.map(|b| b / sa.ppu), sa.border));
                    draws.push(Picture {
                        node: i,
                        image: drawn.unwrap_or_else(|| art_image(sa, art)),
                        color: [sr.color[0], sr.color[1], sr.color[2], sr.color[3] * a],
                        rect: [x0, y0, x0 + dw, y0 + dh],
                        slice,
                        fill_center: true,
                        crop: [0.0, 0.0, 1.0, 1.0],
                        flip: sr.flip,
                        key: (layer, sr.order as i64, t as i64),
                    });
                } else if c.class == MONO_BEHAVIOUR
                    && (c.script == "UnityEngine.UI.Image" || c.script == "UnityEngine.UI.RawImage")
                {
                    let Some(rect) = rects.get(&i).copied() else {
                        continue;
                    };
                    let Some(img) = ui_image(&b, c.script.ends_with("RawImage")) else {
                        problems.push(format!("{}: {} layout not read", s.nodes[i].name, c.script));
                        continue;
                    };
                    if !img.enabled || img.color[3] * a <= 0.0 {
                        continue;
                    }
                    let Some(art) = self.target(c.file, img.sprite) else {
                        continue;
                    };
                    let Some(sa) = self.art(art) else {
                        problems.push(format!("{}: its picture didn't decode", s.nodes[i].name));
                        continue;
                    };
                    let [w, hh] = rect.size;
                    let (mut x0, mut y0) = (-rect.pivot[0] * w, -rect.pivot[1] * hh);
                    let (mut x1, mut y1) = (x0 + w, y0 + hh);
                    if img.preserve_aspect && img.kind == 0 && sa.size[1] > 0.0 && hh > 0.0 {
                        let (ra, rr) = (sa.size[0] / sa.size[1], w / hh);
                        if rr > ra {
                            let nw = hh * ra;
                            x0 += (w - nw) * rect.pivot[0];
                            x1 = x0 + nw;
                        } else {
                            let nh = w / ra;
                            y0 += (hh - nh) * rect.pivot[1];
                            y1 = y0 + nh;
                        }
                    }
                    let mut crop = [0.0, 0.0, 1.0, 1.0];
                    if img.kind == 3 && img.fill_amount < 1.0 {
                        let f = img.fill_amount.clamp(0.0, 1.0);
                        match (img.fill_method, img.fill_origin) {
                            (0, 0) => {
                                x1 = x0 + (x1 - x0) * f;
                                crop[2] = f;
                            }
                            (0, _) => {
                                x0 = x1 - (x1 - x0) * f;
                                crop[0] = 1.0 - f;
                            }
                            (1, 0) => {
                                y1 = y0 + (y1 - y0) * f;
                                crop[3] = f;
                            }
                            (1, _) => {
                                y0 = y1 - (y1 - y0) * f;
                                crop[1] = 1.0 - f;
                            }
                            _ => {}
                        }
                    }
                    let ppu = sa.ppu / 100.0 * img.ppu_multiplier.max(0.01);
                    let slice = (img.kind == 1 && sa.border.iter().any(|b| *b > 0.0))
                        .then(|| (sa.border.map(|b| b / ppu), sa.border));
                    draws.push(Picture {
                        node: i,
                        image: art_image(sa, art),
                        color: [img.color[0], img.color[1], img.color[2], img.color[3] * a],
                        rect: [x0, y0, x1, y1],
                        slice,
                        fill_center: img.fill_center,
                        crop,
                        flip: [false, false],
                        // a canvas draws over the sprites around it, in its children's order
                        key: (i64::from(i32::MAX), 0, t as i64),
                    });
                }
            }
        }

        if draws.is_empty() {
            return Err("nothing drawn (every picture inactive, hidden or unread)".into());
        }
        let drawn: HashSet<usize> = draws.iter().map(|d| d.node).collect();
        let n_draws = draws.len();
        // all UI drawn in a canvas: its units are the canvas's px, not world units
        let ui = draws.iter().all(|d| d.key.0 == i64::from(i32::MAX));
        let bounds = stage::place(&mut s, draws);
        let world = stage::world(&s);

        // the Animators' clips
        let mut tags = vec!["2d".to_string()];
        if let Some(g) = graph {
            for ir in &irs {
                match build_model_animations(self.c, ir, g, ModelAnimationLimits::default()) {
                    Ok(set) => {
                        for clip in set.clips {
                            let mut a = scene::Animation { name: clip.name.clone(), channels: vec![] };
                            for t in &clip.tracks {
                                let Some(&node) = index.get(&t.node) else {
                                    continue;
                                };
                                if !t.translations.is_empty() {
                                    // unity-rs mirrors X for glTF; this scene mirrors Z instead
                                    a.channels.push(Channel {
                                        node,
                                        path: Path::Translation,
                                        interpolation: Interpolation::Linear,
                                        times: t.translations.iter().map(|k| k.time).collect(),
                                        values: t
                                            .translations
                                            .iter()
                                            .flat_map(|k| [-k.value[0], k.value[1], -k.value[2]])
                                            .collect(),
                                    });
                                }
                                if !t.rotations.is_empty() {
                                    let mut prev = [0.0, 0.0, 0.0, 1.0];
                                    let mut values = vec![];
                                    for k in &t.rotations {
                                        let x = crate::unity::convert::euler_xyz_degrees(k.value);
                                        let mut q = [-x[0], x[1], -x[2], x[3]];
                                        if q.iter().zip(prev).map(|(a, b)| a * b).sum::<f32>() < 0.0 {
                                            q = q.map(|v| -v);
                                        }
                                        values.extend_from_slice(&q);
                                        prev = q;
                                    }
                                    a.channels.push(Channel {
                                        node,
                                        path: Path::Rotation,
                                        interpolation: Interpolation::Linear,
                                        times: t.rotations.iter().map(|k| k.time).collect(),
                                        values,
                                    });
                                }
                                if !t.scalings.is_empty() {
                                    a.channels.push(Channel {
                                        node,
                                        path: Path::Scale,
                                        interpolation: Interpolation::Linear,
                                        times: t.scalings.iter().map(|k| k.time).collect(),
                                        values: t.scalings.iter().flat_map(|k| k.value).collect(),
                                    });
                                }
                            }
                            if !a.channels.is_empty() && !s.animations.iter().any(|x| x.name == a.name) {
                                s.animations.push(a);
                            }
                        }
                    }
                    Err(e) => problems.push(format!("clips: {e}")),
                }
            }
        }
        if !s.animations.is_empty() {
            tags.push("animated".into());
        }
        if !effects.is_empty() {
            tags.push("particles".into());
        }
        if ui {
            tags.push("ui".into());
        }
        let pos = |i: usize| stage::at(&world[i]);
        let path_of = |i: usize| stage::path(&s, &parent, i);
        for &(_, i) in &order {
            nodes_json.push(serde_json::json!({
                "path": path_of(i),
                "position": pos(i),
                "active": active.get(&i).copied().unwrap_or(true),
                "drawn": drawn.contains(&i),
            }));
        }
        // empty, named places a level marks (spawns, slots, lanes): where to put characters
        let points: Vec<ScenePoint> = order
            .iter()
            .map(|&(_, i)| i)
            .filter(|i| !drawn.contains(i) && s.nodes[*i].mesh.is_none() && parent.contains_key(i))
            .filter(|&i| {
                let n = s.nodes[i].name.to_lowercase();
                ["spawn", "slot", "point", "lane", "path", "target", "start", "finish", "end", "base", "pos", "anchor"]
                    .iter()
                    .any(|w| n.contains(w))
            })
            .map(|i| ScenePoint { path: path_of(i), position: pos(i) })
            .collect();
        let camera = match camera {
            Some((i, cam)) => Some(serde_json::json!({
                "node": path_of(i), "position": pos(i), "orthographic": cam.orthographic,
                "height": if cam.orthographic { cam.size * 2.0 } else { 0.0 }, "fov": cam.fov, "background": cam.background,
            })),
            None => screen.map(|sz| serde_json::json!({ "screen": sz })),
        };
        Ok(Built {
            bounds,
            camera,
            texts: texts.iter().map(|&i| ScenePoint { path: path_of(i), position: pos(i) }).collect(),
            effects: effects.iter().map(|&i| ScenePoint { path: path_of(i), position: pos(i) }).collect(),
            points,
            nodes: nodes_json,
            draws: n_draws,
            tags,
            problems,
            scene: s,
        })
    }
}
