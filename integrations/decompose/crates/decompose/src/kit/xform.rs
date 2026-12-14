//! Transforms shared by the readers: TRS, 3x4 matrices (rows; column 3 is the translation), inverses, and the
//! column-major 4x4 glTF wants. All in glTF's frame; each reader converts its engine's axes first.

#[derive(Clone, Copy, Debug)]
pub struct Trs {
    pub t: [f32; 3],
    pub r: [f32; 4],
    pub s: [f32; 3],
}

pub const IDENTITY: Trs = Trs { t: [0.0; 3], r: [0.0, 0.0, 0.0, 1.0], s: [1.0; 3] };

/// 3x4 Transform3D as rows: m[row][col], col 3 = origin.
pub type M34 = [[f64; 4]; 3];

/// Row `r` of `a`'s 3x3 part times column `c` of `b`'s.
fn row_col(a: &M34, r: usize, b: &M34, c: usize) -> f64 {
    (0..3).map(|k| a[r][k] * b[k][c]).sum()
}

pub fn mul(a: &M34, b: &M34) -> M34 {
    let mut o = [[0.0; 4]; 3];
    for r in 0..3 {
        for c in 0..4 {
            o[r][c] = row_col(a, r, b, c) + if c == 3 { a[r][3] } else { 0.0 };
        }
    }
    o
}

pub fn inverse(m: &M34) -> M34 {
    let a = |r: usize, c: usize| m[r][c];
    let det = a(0, 0) * (a(1, 1) * a(2, 2) - a(1, 2) * a(2, 1)) - a(0, 1) * (a(1, 0) * a(2, 2) - a(1, 2) * a(2, 0))
        + a(0, 2) * (a(1, 0) * a(2, 1) - a(1, 1) * a(2, 0));
    let d = if det.abs() < 1e-20 { 1e-20 } else { det };
    let mut i = [[0.0; 4]; 3];
    i[0][0] = (a(1, 1) * a(2, 2) - a(1, 2) * a(2, 1)) / d;
    i[0][1] = (a(0, 2) * a(2, 1) - a(0, 1) * a(2, 2)) / d;
    i[0][2] = (a(0, 1) * a(1, 2) - a(0, 2) * a(1, 1)) / d;
    i[1][0] = (a(1, 2) * a(2, 0) - a(1, 0) * a(2, 2)) / d;
    i[1][1] = (a(0, 0) * a(2, 2) - a(0, 2) * a(2, 0)) / d;
    i[1][2] = (a(0, 2) * a(1, 0) - a(0, 0) * a(1, 2)) / d;
    i[2][0] = (a(1, 0) * a(2, 1) - a(1, 1) * a(2, 0)) / d;
    i[2][1] = (a(0, 1) * a(2, 0) - a(0, 0) * a(2, 1)) / d;
    i[2][2] = (a(0, 0) * a(1, 1) - a(0, 1) * a(1, 0)) / d;
    for r in 0..3 {
        i[r][3] = -row_col(&i, r, m, 3);
    }
    i
}

/// Column-major 4x4, glTF's layout.
pub fn column_major(m: &M34) -> [f32; 16] {
    let mut o = [0.0f32; 16];
    for c in 0..4 {
        for r in 0..3 {
            o[c * 4 + r] = m[r][c] as f32;
        }
    }
    o[15] = 1.0;
    o
}

pub fn trs_of(m: &M34) -> Trs {
    let col = |c: usize| m.map(|row| row[c]);
    let len = |v: [f64; 3]| (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    let mut s = [len(col(0)), len(col(1)), len(col(2))];
    if det < 0.0 {
        s[0] = -s[0];
    }
    let mut r = [[0.0; 3]; 3];
    for c in 0..3 {
        let k = if s[c].abs() < 1e-12 { 1.0 } else { s[c] };
        for row in 0..3 {
            r[row][c] = m[row][c] / k;
        }
    }
    Trs {
        t: [m[0][3] as f32, m[1][3] as f32, m[2][3] as f32],
        r: quat_of(&r),
        s: [s[0] as f32, s[1] as f32, s[2] as f32],
    }
}

fn quat_of(m: &[[f64; 3]; 3]) -> [f32; 4] {
    let tr = m[0][0] + m[1][1] + m[2][2];
    let (x, y, z, w) = if tr > 0.0 {
        let s = (tr + 1.0).sqrt() * 2.0;
        ((m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, 0.25 * s)
    } else if m[0][0] > m[1][1] && m[0][0] > m[2][2] {
        let s = (1.0 + m[0][0] - m[1][1] - m[2][2]).sqrt() * 2.0;
        (0.25 * s, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s, (m[2][1] - m[1][2]) / s)
    } else if m[1][1] > m[2][2] {
        let s = (1.0 + m[1][1] - m[0][0] - m[2][2]).sqrt() * 2.0;
        ((m[0][1] + m[1][0]) / s, 0.25 * s, (m[1][2] + m[2][1]) / s, (m[0][2] - m[2][0]) / s)
    } else {
        let s = (1.0 + m[2][2] - m[0][0] - m[1][1]).sqrt() * 2.0;
        ((m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, 0.25 * s, (m[1][0] - m[0][1]) / s)
    };
    let n = (x * x + y * y + z * z + w * w).sqrt().max(1e-12);
    [(x / n) as f32, (y / n) as f32, (z / n) as f32, (w / n) as f32]
}

fn qmul(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

/// Euler radians in Godot's order (`rotation_order`, default YXZ = 2): the rotation is applied Z, then X, then Y.
pub fn euler(e: [f64; 3], order: i64) -> [f32; 4] {
    let ax = |i: usize| {
        let h = e[i] * 0.5;
        let mut q = [0.0, 0.0, 0.0, h.cos()];
        q[i] = h.sin();
        q
    };
    let (x, y, z) = (ax(0), ax(1), ax(2));
    // EulerOrder: XYZ 0, XZY 1, YXZ 2, YZX 3, ZXY 4, ZYX 5; the matrix is the product in that order
    let q = match order {
        0 => qmul(qmul(x, y), z),
        1 => qmul(qmul(x, z), y),
        3 => qmul(qmul(y, z), x),
        4 => qmul(qmul(z, x), y),
        5 => qmul(qmul(z, y), x),
        _ => qmul(qmul(y, x), z),
    };
    [q[0] as f32, q[1] as f32, q[2] as f32, q[3] as f32]
}

pub fn matrix_of(t: &Trs) -> M34 {
    let [x, y, z, w] = t.r.map(|v| v as f64);
    let r = [
        [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w)],
        [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w)],
        [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y)],
    ];
    let mut m = [[0.0; 4]; 3];
    for row in 0..3 {
        for c in 0..3 {
            m[row][c] = r[row][c] * t.s[c] as f64;
        }
        m[row][3] = t.t[row] as f64;
    }
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inverse_undoes() {
        let m = matrix_of(&Trs { t: [1.0, -2.0, 3.0], r: euler([0.4, 0.2, -0.9], 2), s: [2.0, 0.5, 1.5] });
        let id = mul(&m, &inverse(&m));
        for r in 0..3 {
            for c in 0..4 {
                let want = if r == c { 1.0 } else { 0.0 };
                assert!((id[r][c] - want).abs() < 1e-9, "[{r}][{c}] = {}", id[r][c]);
            }
        }
    }

    #[test]
    fn trs_round_trip() {
        let t = Trs { t: [1.0, 2.0, 3.0], r: euler([0.3, -0.7, 1.1], 2), s: [2.0, 0.5, 1.5] };
        let back = trs_of(&matrix_of(&t));
        for i in 0..3 {
            assert!((back.t[i] - t.t[i]).abs() < 1e-5 && (back.s[i] - t.s[i]).abs() < 1e-5);
        }
        let dot: f32 = (0..4).map(|i| back.r[i] * t.r[i]).sum();
        assert!(dot.abs() > 0.99999);
        let m = matrix_of(&t);
        let id = mul(&m, &inverse(&m));
        assert!((id[0][0] - 1.0).abs() < 1e-9 && id[1][3].abs() < 1e-9);
    }
}
