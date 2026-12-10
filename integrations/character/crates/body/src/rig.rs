//! The rig: SOMA's skeleton (NVlabs/SOMA-X, Apache-2.0; integrations/character/specs/character.feature CH1), poses and
//! forward kinematics. Joints go by SOMA's names (Hips, Spine1, Chest, LeftArm, LeftShin, LeftHandIndex2 ...), as
//! the TypeScript SDK's bones.ts `B` gives them. The body's frame: y up, facing +z, x its left. Every joint's rest
//! turn is none, so a joint's turn is read in the body's axes as they are at rest.

use std::collections::HashMap;

use glam::{Quat, Vec3};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Side {
    L,
    R,
}

impl Side {
    pub const BOTH: [Side; 2] = [Side::L, Side::R];
    /// the prefix SOMA gives the side's joints
    pub fn px(self) -> &'static str {
        if self == Side::L { "Left" } else { "Right" }
    }
    /// the side's joint for a role: `Side::L.named("Shin")` is "LeftShin"
    pub fn named(self, role: &str) -> String {
        format!("{}{role}", self.px())
    }
    /// the side a joint's name says, if any
    pub fn of(name: &str) -> Option<Side> {
        if name.starts_with("Left") { Some(Side::L) } else if name.starts_with("Right") { Some(Side::R) } else { None }
    }
    /// +1 on the body's left (+x), -1 on its right
    pub fn sign(self) -> f32 {
        if self == Side::L { 1.0 } else { -1.0 }
    }
}

/// an arm's roles (shoulder, elbow, wrist) and a leg's (hip, knee, ankle), for `limb`
pub const ARM: [&str; 3] = ["Arm", "ForeArm", "Hand"];
pub const LEG: [&str; 3] = ["Leg", "Shin", "Foot"];
pub const FINGERS: [&str; 5] = ["thumb", "index", "middle", "ring", "pinky"];

#[derive(Clone, Debug)]
pub struct Joint {
    pub name: String,
    /// the parent's index; None for the root (the pelvis). Parents come before their children
    pub parent: Option<usize>,
    /// where the joint and its bone's end are at rest, metres, the body's frame
    pub head: Vec3,
    pub tail: Vec3,
}

/// A point of the skin: the part of the body it is on ("palm", "index3", "thigh"...), the joints that carry it with
/// their weights, where it is at rest, and the way the skin faces there.
#[derive(Clone, Debug)]
pub struct Sample {
    pub part: String,
    pub joints: Vec<(usize, f32)>,
    pub at: Vec3,
    pub normal: Vec3,
}

#[derive(Clone, Debug)]
pub struct Skeleton {
    pub joints: Vec<Joint>,
    /// samples of the body's skin at rest (skeleton.json's `surface`; none on the stand-in body)
    pub surface: Vec<Sample>,
    index: HashMap<String, usize>,
}

/// A pose: the root's place, and each joint's turn from rest against its parent.
#[derive(Clone, Debug, PartialEq)]
pub struct Pose {
    pub root: Vec3,
    pub turns: Vec<Quat>,
}

/// A pose drawn: each joint's place and turn in the body's frame.
#[derive(Clone, Debug)]
pub struct Posed {
    pub pos: Vec<Vec3>,
    pub rot: Vec<Quat>,
}

impl Skeleton {
    pub fn new(joints: Vec<Joint>) -> Self {
        let index = joints.iter().enumerate().map(|(i, j)| (j.name.clone(), i)).collect();
        Skeleton { joints, surface: Vec::new(), index }
    }

    /// A body's skeleton.json (integrations/character/tools/clothes/body.py writes SOMA's): `joints` of name, parent (-1
    /// for the root), head, tail. A body made on MakeHuman's game_engine rig before SOMA is refused.
    pub fn from_json(text: &str) -> Result<Self, String> {
        Self::from_value(&serde_json::from_str(text).map_err(|e| format!("skeleton.json: {e}"))?)
    }

    pub fn from_value(v: &serde_json::Value) -> Result<Self, String> {
        let list = v["joints"].as_array().ok_or("skeleton.json: no joints")?;
        let named = |n: &str| list.iter().any(|j| j["name"] == n);
        if named("pelvis") && named("thigh_l") {
            return Err("skeleton.json: its joints are MakeHuman's game_engine rig's (pelvis, thigh_l), which raea no longer reads: people are on SOMA's skeleton (integrations/character/specs/character.feature CH1). Make the body again on SOMA (raea make clothes makes SOMA's body in raea's models folder, soma/body)".into());
        }
        let vec3 = |a: &serde_json::Value| -> Option<Vec3> {
            let a = a.as_array()?;
            Some(Vec3::new(a.first()?.as_f64()? as f32, a.get(1)?.as_f64()? as f32, a.get(2)?.as_f64()? as f32))
        };
        let mut joints = Vec::with_capacity(list.len());
        for (i, j) in list.iter().enumerate() {
            let name = j["name"].as_str().ok_or_else(|| format!("skeleton.json: joint {i} has no name"))?;
            let parent = j["parent"].as_i64().ok_or_else(|| format!("skeleton.json: {name} has no parent"))?;
            if parent >= i as i64 {
                return Err(format!("skeleton.json: {name}'s parent comes after it"));
            }
            let head = vec3(&j["head"]).ok_or_else(|| format!("skeleton.json: {name} has no head"))?;
            let tail = vec3(&j["tail"]).unwrap_or(head);
            joints.push(Joint { name: name.to_string(), parent: usize::try_from(parent).ok(), head, tail });
        }
        let mut skel = Skeleton::new(joints);
        // the skin's samples: each an offset from its first joint's head, carried by up to four joints
        for x in v["surface"].as_array().into_iter().flatten() {
            let js: Vec<usize> = x["j"].as_array().into_iter().flatten().filter_map(|j| j.as_u64().map(|j| j as usize)).collect();
            let ws = x["w"].as_array().into_iter().flatten().filter_map(|w| w.as_f64().map(|w| w as f32));
            let (Some(&first), Some(o)) = (js.first(), vec3(&x["o"])) else { continue };
            if js.iter().any(|&j| j >= skel.joints.len()) {
                continue;
            }
            skel.surface.push(Sample { part: x["part"].as_str().unwrap_or("").to_string(), joints: js.iter().copied().zip(ws).collect(), at: skel.joints[first].head + o, normal: vec3(&x["n"]).unwrap_or(Vec3::Y) });
        }
        Ok(skel)
    }

    /// A joint by its name.
    pub fn joint(&self, name: &str) -> Option<usize> {
        self.index.get(name).copied()
    }

    /// A side's joint for a role ("Shin", "Arm", "HandIndex2").
    pub fn sided(&self, s: Side, role: &str) -> Option<usize> {
        self.joint(&s.named(role))
    }

    fn three(&self, names: [String; 3]) -> Option<[usize; 3]> {
        Some([self.joint(&names[0])?, self.joint(&names[1])?, self.joint(&names[2])?])
    }

    /// a limb's three joints on a side, by role: ["Arm", "ForeArm", "Hand"] or ["Leg", "Shin", "Foot"]
    pub fn limb(&self, s: Side, roles: [&str; 3]) -> Option<[usize; 3]> {
        self.three(roles.map(|n| s.named(n)))
    }

    /// shoulder, elbow, wrist
    pub fn arm(&self, s: Side) -> Option<[usize; 3]> {
        self.limb(s, ARM)
    }

    /// a finger's three phalanges, knuckle first: SOMA's 2 to 4 for a finger (its 1 is the bone in the palm), 1 to 3
    /// for the thumb (whose 1 is its metacarpal). `f` is "thumb", "index", "middle", "ring" or "pinky".
    pub fn finger(&self, f: &str, s: Side) -> Option<[usize; 3]> {
        let cap = format!("{}{}", f.get(..1)?.to_uppercase(), f.get(1..)?);
        let first = if f == "thumb" { 1 } else { 2 };
        self.three([0, 1, 2].map(|k| s.named(&format!("Hand{cap}{}", first + k))))
    }

    pub fn rest(&self) -> Pose {
        Pose { root: self.joints.first().map_or(Vec3::ZERO, |j| j.head), turns: vec![Quat::IDENTITY; self.joints.len()] }
    }

    /// a joint's place at rest against its parent's
    pub fn offset(&self, i: usize) -> Vec3 {
        match self.joints[i].parent {
            Some(p) => self.joints[i].head - self.joints[p].head,
            None => Vec3::ZERO,
        }
    }

    /// Forward kinematics: each joint's place and turn.
    pub fn fk(&self, p: &Pose) -> Posed {
        let n = self.joints.len();
        let (mut pos, mut rot) = (Vec::with_capacity(n), Vec::with_capacity(n));
        for i in 0..n {
            let t = p.turns.get(i).copied().unwrap_or(Quat::IDENTITY);
            match self.joints[i].parent {
                None => {
                    rot.push(t);
                    pos.push(p.root);
                }
                Some(par) => {
                    let (pr, pp): (Quat, Vec3) = (rot[par], pos[par]);
                    rot.push((pr * t).normalize());
                    pos.push(pp + pr * self.offset(i));
                }
            }
        }
        Posed { pos, rot }
    }

    /// the samples of the skin a joint carries first (a bone's own skin)
    pub fn skin_of(&self, joint: usize) -> impl Iterator<Item = &Sample> {
        self.surface.iter().filter(move |x| x.joints.first().is_some_and(|j| j.0 == joint))
    }

    /// Where every sample of the skin is in a pose drawn: each carried by its joints, by their weights.
    pub fn skin(&self, at: &Posed) -> Vec<Vec3> {
        self.surface.iter().map(|s| self.carried(s, |j| (at.pos[j], at.rot[j]))).collect()
    }

    /// Where one sample of the skin is, each of its joints at the place and turn `at` gives for it.
    pub fn carried(&self, s: &Sample, at: impl Fn(usize) -> (Vec3, Quat)) -> Vec3 {
        let sum: Vec3 = s.joints.iter().map(|&(j, w)| { let (p, q) = at(j); (p + q * (s.at - self.joints[j].head)) * w }).sum();
        sum / s.joints.iter().map(|j| j.1).sum::<f32>().max(1e-6)
    }

    /// the local turn that gives joint `i` the world turn `world`, against its drawn parent
    pub fn local_for(&self, w: &Posed, i: usize, world: Quat) -> Quat {
        let pr = self.joints[i].parent.map_or(Quat::IDENTITY, |p| w.rot[p]);
        (pr.inverse() * world).normalize()
    }
}

/// A hand's frame at rest, in the body's axes: along (wrist to the middle knuckle), the way the palm faces, and where
/// the palm's skin is from the wrist.
#[derive(Clone, Copy, Debug)]
pub struct HandRest {
    pub along: Vec3,
    pub palm: Vec3,
    pub mid: Vec3,
}

pub fn hand_rest(skel: &Skeleton, s: Side) -> Option<HandRest> {
    let hand = skel.arm(s)?[2];
    let knuckle = |f: &str| Some(skel.joints[skel.finger(f, s)?[0]].head);
    let h = skel.joints[hand].head;
    let reach = knuckle("middle")? - h;
    let along = reach.normalize();
    let line = knuckle("index")? - knuckle("pinky")?;
    let across = (line - along * line.dot(along)).normalize();
    let palm = if s == Side::L { along.cross(across) } else { across.cross(along) };
    // the palm's middle: a little over half way to the knuckles, out to the skin (the body's own, where it has
    // samples: the highest of the palm's skin within 2.5 cm of that middle; else 12 mm)
    let middle = reach * 0.55;
    // and the ball of the thumb, which is the palm's too though the thumb's first bone carries it: a face the palm
    // lies on meets it first (left out, it sat 6 to 9 mm inside a held box with the thumb as far open as it goes)
    let ball = skel.skin_of(skel.finger("thumb", s)?[0]).filter(|x| x.normal.dot(palm) > 0.5);
    let skin = skel
        .skin_of(hand)
        // (skin the hand mostly carries itself: the web to the thumb stands 13 mm proud of the palm and goes with the thumb)
        .filter(|x| x.part == "palm" && x.normal.dot(palm) > 0.5 && x.joints.first().is_some_and(|j| j.1 >= 0.8))
        .filter(|x| (x.at - h - middle).reject_from_normalized(palm).length() < 0.025)
        .chain(ball)
        .map(|x| x.at - h)
        .map(|o| o.dot(palm))
        .fold(f32::MIN, f32::max);
    Some(HandRest { along, palm, mid: middle + palm * if skin > 0.0 { skin } else { 0.012 } })
}

/// a joint's role: its name without the side ("Shin", "HandIndex3", "Spine1")
pub fn role_of(name: &str) -> &str {
    name.strip_prefix("Left").or_else(|| name.strip_prefix("Right")).unwrap_or(name)
}

/// A stand-in body on SOMA's joints at an adult's proportions (1.81 m), so the solvers run with no character on disk:
/// tests, examples, and a scene that hasn't loaded its body yet. A real character brings its own skeleton.json. It
/// has SOMA's 23 body joints and its fingers (a bone in the palm and three phalanges each, the thumb three), standing
/// arms down and a little forward; not SOMA's eyes, jaw, ends or twist joints, which no solver here turns.
pub fn mannequin() -> Skeleton {
    // name, parent, head, tail; the left side only (x > 0), the right is its mirror
    const MID: [(&str, &str, [f32; 3], [f32; 3]); 7] = [
        ("Hips", "", [0.0, 1.00, 0.01], [0.0, 1.09, -0.03]),
        ("Spine1", "Hips", [0.0, 1.09, -0.03], [0.0, 1.16, -0.02]),
        ("Spine2", "Spine1", [0.0, 1.16, -0.02], [0.0, 1.22, -0.04]),
        ("Chest", "Spine2", [0.0, 1.22, -0.04], [0.0, 1.36, -0.06]),
        ("Neck1", "Chest", [0.0, 1.57, 0.01], [0.0, 1.615, 0.025]),
        ("Neck2", "Neck1", [0.0, 1.615, 0.025], [0.0, 1.66, 0.04]),
        ("Head", "Neck2", [0.0, 1.66, 0.04], [0.0, 1.82, 0.04]),
    ];
    const LIMB: [(&str, &str, [f32; 3], [f32; 3]); 8] = [
        ("Shoulder", "Chest", [0.024, 1.490, 0.030], [0.190, 1.463, 0.013]),
        ("Arm", "Shoulder", [0.190, 1.463, 0.013], [0.401, 1.235, 0.022]),
        ("ForeArm", "Arm", [0.401, 1.235, 0.022], [0.534, 1.109, 0.213]),
        ("Hand", "ForeArm", [0.534, 1.109, 0.213], [0.545, 1.093, 0.241]),
        ("Leg", "Hips", [0.120, 0.975, -0.004], [0.160, 0.579, 0.030]),
        ("Shin", "Leg", [0.160, 0.579, 0.030], [0.192, 0.093, 0.004]),
        ("Foot", "Shin", [0.192, 0.093, 0.004], [0.196, 0.029, 0.138]),
        ("ToeBase", "Foot", [0.196, 0.029, 0.138], [0.192, 0.034, 0.211]),
    ];
    // each finger's knuckle, middle joint, end joint and tip (a thumb's first is its metacarpal's base)
    const HAND: [(&str, [[f32; 3]; 4]); 5] = [
        ("Thumb", [[0.535, 1.102, 0.259], [0.513, 1.094, 0.281], [0.501, 1.081, 0.314], [0.495, 1.064, 0.336]]),
        ("Index", [[0.563, 1.070, 0.313], [0.566, 1.055, 0.335], [0.566, 1.039, 0.352], [0.562, 1.019, 0.371]]),
        ("Middle", [[0.580, 1.058, 0.295], [0.587, 1.032, 0.317], [0.590, 1.010, 0.335], [0.590, 0.988, 0.352]]),
        ("Ring", [[0.588, 1.049, 0.277], [0.598, 1.025, 0.293], [0.602, 1.004, 0.307], [0.604, 0.979, 0.319]]),
        ("Pinky", [[0.589, 1.040, 0.257], [0.596, 1.020, 0.266], [0.597, 1.006, 0.272], [0.600, 0.987, 0.280]]),
    ];
    let mut out: Vec<(String, String, Vec3, Vec3)> = Vec::new();
    for (n, p, h, t) in MID {
        out.push((n.into(), p.into(), h.into(), t.into()));
    }
    let on = |v: [f32; 3], s: Side| Vec3::new(v[0] * s.sign(), v[1], v[2]);
    let sided = |n: &str, s: Side| if MID.iter().any(|m| m.0 == n) { n.to_string() } else { s.named(n) };
    for group in [&LIMB[..4], &LIMB[4..]] {
        for s in Side::BOTH {
            for (n, p, h, t) in group {
                out.push((sided(n, s), sided(p, s), on(*h, s), on(*t, s)));
            }
        }
    }
    for s in Side::BOTH {
        let wrist = Vec3::from(LIMB[3].2);
        for (f, pts) in HAND {
            // a finger's 1 is the bone in the palm, from a quarter of the way out from the wrist to its knuckle
            let mut parent = s.named("Hand");
            if f != "Thumb" {
                let base = wrist + (Vec3::from(pts[0]) - wrist) * 0.25;
                out.push((s.named(&format!("Hand{f}1")), parent, on(base.to_array(), s), on(pts[0], s)));
                parent = s.named(&format!("Hand{f}1"));
            }
            let first = if f == "Thumb" { 1 } else { 2 };
            for k in 0..3 {
                let name = s.named(&format!("Hand{f}{}", first + k));
                out.push((name.clone(), parent, on(pts[k], s), on(pts[k + 1], s)));
                parent = name;
            }
        }
    }
    let names: Vec<String> = out.iter().map(|j| j.0.clone()).collect();
    Skeleton::new(
        out.into_iter()
            .map(|(name, parent, head, tail)| Joint { parent: names.iter().position(|n| *n == parent), name, head, tail })
            .collect(),
    )
}
