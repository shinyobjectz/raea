//! The body's own measures (integrations/character/specs/hands.feature): joint limits and the hand prior, on the stand-in body.

use glam::{Quat, Vec3};
use raea_character_body::prior::{coefficients, oddness, shape};
use raea_character_body::*;

#[test]
fn limits_read_and_hold_a_joint() {
    let s = mannequin();
    // the rest pose is inside every range
    assert!(violations(&s, &s.rest(), 0.01).is_empty(), "{:?}", violations(&s, &s.rest(), 0.01));
    for side in Side::BOTH {
        let [upper, elbow, hand] = s.arm(side).unwrap();
        // an elbow's fold reads as flex alone, the same on both sides; bent back it is past its range, and is brought to
        // it. (SOMA's rest elbow is nearly straight, so its fold is the captures': the hand goes in, up and ahead,
        // limits.rs's ForeArm row, about the forearm crossed with that way)
        let toward = Vec3::new(-0.316 * side.sign(), 0.287, 0.902);
        let hinge = s.offset(hand).normalize().cross(toward).normalize();
        let a = angles_of(&s, elbow, Quat::from_axis_angle(hinge, 1.0)).unwrap();
        assert!((a.flex - 57.3).abs() < 1.0 && a.side.abs() < 1.0 && a.twist.abs() < 1.0, "{a:?}");
        let back = Quat::from_axis_angle(hinge, -1.2);
        let mut p = s.rest();
        p.turns[elbow] = back;
        assert_eq!(violations(&s, &p, 0.5)[0].0, elbow);
        let (held, by) = clamp_turn(&s, elbow, back);
        assert!((angles_of(&s, elbow, held).unwrap().flex + 30.0).abs() < 0.5 && by > 15.0, "{:?} {by}", angles_of(&s, elbow, held));
        // a turn inside its range comes back as it is
        let fine = Quat::from_axis_angle(Vec3::Z, 0.3 * side.sign());
        assert_eq!(clamp_turn(&s, upper, fine), (fine, 0.0));
        // a turn reads the same whichever sign its numbers carry (it read the long way round, 329 degrees for 31, and
        // was then held to a limit it was nowhere near)
        let small = Quat::from_axis_angle(Vec3::new(0.3, 0.5, 0.8).normalize(), 0.5);
        assert!((clamp_turn(&s, hand, -small).1 - clamp_turn(&s, hand, small).1).abs() < 0.01 && clamp_turn(&s, hand, small).1 < 10.0);
        let (a, b) = (angles_of(&s, hand, small).unwrap(), angles_of(&s, hand, -small).unwrap());
        assert!((a.flex - b.flex).abs() < 0.01 && (a.side - b.side).abs() < 0.01 && (a.twist - b.twist).abs() < 0.01, "{a:?} {b:?}");
        // a wrist's twist past 25 degrees is held there
        let twisted = Quat::from_axis_angle((s.joints[hand].tail - s.joints[hand].head).normalize(), 0.9 * side.sign());
        let (held, _) = clamp_turn(&s, hand, twisted);
        assert!((angles_of(&s, hand, held).unwrap().twist - 25.0).abs() < 0.5);
    }
}

#[test]
fn the_hand_prior_shapes_and_reads_hands() {
    let s = mannequin();
    for side in Side::BOTH {
        let rest = hand_rest(&s, side).unwrap();
        let hand = s.arm(side).unwrap()[2];
        // how far each fingertip is from its knuckle, on average: longest with the hand open, shortest in a fist
        let span = |pose: &Pose| {
            let w = s.fk(pose);
            ["index", "middle", "ring", "pinky"].iter().map(|f| {
                let [knuckle, _, tip] = s.finger(f, side).unwrap();
                (w.pos[tip] + w.rot[tip] * (s.joints[tip].tail - s.joints[tip].head) - w.pos[knuckle]).length()
            }).sum::<f32>() / 4.0
        };
        let shaped = |z: &[f32]| {
            let mut p = s.rest();
            shape(&s, &mut p.turns, side, z).unwrap();
            p
        };
        let (mean, open, shut) = (shaped(&[]), shaped(&[2.0]), shaped(&[-2.0]));
        // the first component opens and closes the hand, the average hand between: open at +2, a fist at -2
        assert!(span(&open) > span(&mean) && span(&mean) > span(&shut) + 0.004, "{} {} {}", span(&open), span(&mean), span(&shut));
        // and the fingers close toward the palm, not away from it
        let w = s.fk(&shut);
        let [knuckle, _, tip] = s.finger("middle", side).unwrap();
        assert!((w.pos[tip] - w.pos[knuckle]).dot(w.rot[hand] * rest.palm) > 0.01);
        // a shape reads back as the numbers that made it, with nothing left over
        let z = [0.8, -0.5, 0.3, 1.1, -0.7];
        let (back, left) = coefficients(&s, &shaped(&z), side).unwrap();
        for (a, b) in z.iter().zip(&back) {
            assert!((a - b).abs() < 0.05, "{z:?} read back as {:?}", &back[..5]);
        }
        assert!(left < 0.5, "{left} degrees left over");
        // the average hand is the least odd; the rig's rest hand reads about 2 (it isn't SOMA's hand); fingers bent
        // back read over twice that
        assert!(oddness(&s, &mean, side).unwrap() < 0.05);
        assert!(oddness(&s, &s.rest(), side).unwrap() < 3.0);
        let mut broken = s.rest();
        for f in ["index", "middle", "ring", "pinky"] {
            let j = s.finger(f, side).unwrap()[1];
            let axis = (s.joints[j].tail - s.joints[j].head).normalize().cross(rest.palm).normalize();
            broken.turns[j] = Quat::from_axis_angle(axis, -1.2);
        }
        let (odd, usual) = (oddness(&s, &broken, side).unwrap(), oddness(&s, &s.rest(), side).unwrap());
        assert!(odd > 2.0 * usual, "fingers bent back read {odd}, the rest hand {usual}");
    }
}

#[test]
fn the_stand_in_is_on_somas_joints_and_an_old_rig_is_refused() {
    let s = mannequin();
    for name in ["Hips", "Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head", "LeftShoulder", "RightForeArm", "LeftShin", "RightToeBase", "LeftHandThumb1", "RightHandIndex1", "LeftHandPinky4"] {
        assert!(s.joint(name).is_some(), "{name}");
    }
    // a finger's phalanges are SOMA's 2 to 4 (its 1 is the bone in the palm), the thumb's 1 to 3
    assert_eq!(s.finger("index", Side::L), Some(["LeftHandIndex2", "LeftHandIndex3", "LeftHandIndex4"].map(|n| s.joint(n).unwrap())));
    assert_eq!(s.finger("thumb", Side::R), Some(["RightHandThumb1", "RightHandThumb2", "RightHandThumb3"].map(|n| s.joint(n).unwrap())));
    assert_eq!(s.joint("thigh_l"), None);
    assert_eq!(role_of("LeftHandIndex3"), "HandIndex3");
    // a body made on MakeHuman's game_engine rig says why it won't load
    let old = serde_json::json!({ "joints": [
        { "name": "pelvis", "parent": -1, "head": [0.0, 1.0, 0.0], "tail": [0.0, 1.1, 0.0] },
        { "name": "thigh_l", "parent": 0, "head": [0.1, 1.0, 0.0], "tail": [0.1, 0.6, 0.0] },
    ] });
    let e = Skeleton::from_value(&old).unwrap_err();
    assert!(e.contains("game_engine") && e.contains("SOMA"), "{e}");
}

#[test]
fn a_soma_body_takes_a_motions_turns_and_spreads_twist_along_its_limbs() {
    use raea_character_body::rig::Joint;
    // one arm of a SOMA body: a chest, an upper arm and forearm along +x, each with four twist joints, and a hand
    let j = |name: &str, parent: Option<usize>, x: f32| Joint { name: name.into(), parent, head: Vec3::new(x, 1.4, 0.0), tail: Vec3::new(x + 0.05, 1.4, 0.0) };
    let mut joints = vec![j("Chest", None, 0.0), j("LeftArm", Some(0), 0.2), j("LeftForeArm", Some(1), 0.5), j("LeftHand", Some(2), 0.75)];
    for k in 0..4 {
        joints.push(j(&format!("LeftArmTwist{}", k + 1), Some(1), 0.2 + 0.06 * k as f32));
        joints.push(j(&format!("LeftForeArmTwist{}", k + 1), Some(2), 0.5 + 0.05 * k as f32));
    }
    let s = Skeleton::new(joints);
    let names: Vec<String> = ["Chest", "LeftArm", "LeftForeArm", "LeftHand"].map(String::from).to_vec();
    let about_x = |q: Quat| 2.0 * q.x.atan2(q.w);
    // the hand turned 1.2 about the forearm: the forearm's twist joints take 5 per cent to 95 per cent of it
    let turn = Quat::from_axis_angle(Vec3::X, 1.2);
    let p = from_turns(&s, &Default::default(), &names, &[Quat::IDENTITY, Quat::IDENTITY, Quat::IDENTITY, turn], Vec3::new(0.0, 1.4, 0.0));
    let w = s.fk(&p);
    for (k, share) in [0.05, 1.0 / 3.0, 2.0 / 3.0, 0.95].into_iter().enumerate() {
        let t = s.joint(&format!("LeftForeArmTwist{}", k + 1)).unwrap();
        assert!((about_x(w.rot[t]) - 1.2 * share).abs() < 1e-3, "forearm twist {k}: {}", about_x(w.rot[t]));
        assert!(about_x(w.rot[s.joint(&format!("LeftArmTwist{}", k + 1)).unwrap()]).abs() < 1e-3);
    }
    assert!((about_x(w.rot[3]) - 1.2).abs() < 1e-3 && w.pos[3].distance(Vec3::new(0.75, 1.4, 0.0)) < 1e-5);
    // the whole arm turned 0.8 about itself at the shoulder: the skin near the shoulder stays with the chest
    let p = from_turns(&s, &Default::default(), &names, &[Quat::IDENTITY, Quat::from_axis_angle(Vec3::X, 0.8), Quat::from_axis_angle(Vec3::X, 0.8), Quat::from_axis_angle(Vec3::X, 0.8)], Vec3::ZERO);
    let w = s.fk(&p);
    for (k, share) in [0.05, 1.0 / 3.0, 2.0 / 3.0, 0.95].into_iter().enumerate() {
        let t = s.joint(&format!("LeftArmTwist{}", k + 1)).unwrap();
        assert!((about_x(w.rot[t]) - 0.8 * share).abs() < 1e-3, "upper twist {k}: {}", about_x(w.rot[t]));
    }
    // a joint's turn to the T-pose comes before the motion's turn, and a joint the motion doesn't name rides its parent
    let tpose = std::collections::HashMap::from([("LeftArm".to_string(), Quat::from_axis_angle(Vec3::Z, 0.5))]);
    let p = from_turns(&s, &tpose, &names[..2].to_vec(), &[Quat::IDENTITY, Quat::from_axis_angle(Vec3::Y, 0.3)], Vec3::new(0.0, 0.1, 0.0));
    let w = s.fk(&p);
    let want = Quat::from_axis_angle(Vec3::Y, 0.3) * Quat::from_axis_angle(Vec3::Z, 0.5);
    assert!(w.rot[1].dot(want).abs() > 0.99999 && w.rot[2].dot(want).abs() > 0.99999 && p.root == Vec3::new(0.0, 0.1, 0.0));
}
