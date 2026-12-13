//! Numbers that come out the same on every machine and in every build: FNV-1a (64 bits) over bytes, the lowbias32
//! integer hash, and a value rounded to a number of decimal places. std's hashers change between builds, so a cache
//! key, a seed or a name made from content goes through these; the rounding is how raea writes numbers out (JSON,
//! reports), so the same value reads the same everywhere.

/// FNV-1a's 64-bit offset basis, where a hash starts.
pub const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0100_0000_01b3;

/// FNV-1a, 64 bits, as a running hash: bytes in by `write`, the hash by `finish`. `Fnv::default()` starts at the
/// offset basis; `Fnv(state)` starts anywhere else (a seed mixed into the basis).
#[derive(Clone, Copy, Debug)]
pub struct Fnv(pub u64);

impl Default for Fnv {
    fn default() -> Fnv {
        Fnv(FNV_OFFSET)
    }
}

impl Fnv {
    pub fn write(&mut self, bytes: &[u8]) {
        for b in bytes {
            self.0 = (self.0 ^ u64::from(*b)).wrapping_mul(FNV_PRIME);
        }
    }

    pub fn finish(&self) -> u64 {
        self.0
    }
}

/// FNV-1a, 64 bits, of `bytes`.
pub fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h = Fnv::default();
    h.write(bytes);
    h.0
}

/// lowbias32 (Chris Wellons' hash prospector): a u32 mixed into one that looks random, for seeds and noise.
pub fn hash_u32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^ (x >> 16)
}

/// `x` rounded to `places` decimal places (0 to 9).
pub fn round_to(x: f64, places: usize) -> f64 {
    const TEN: [f64; 10] = [1.0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9];
    let p = TEN[places];
    (x * p).round() / p
}

#[cfg(test)]
mod tests {
    use super::*;

    // FNV-1a's published 64-bit vectors, and the keys raea's caches were named by before the copies became this one
    #[test]
    fn fnv1a_keeps_its_values() {
        assert_eq!(fnv1a(b""), 0xcbf2_9ce4_8422_2325);
        assert_eq!(fnv1a(b"a"), 0xaf63_dc4c_8601_ec8c);
        assert_eq!(fnv1a(b"foobar"), 0x8594_4171_f739_67e8);
        assert_eq!(fnv1a(b"raea"), 0x6dcb_221f_d1ff_cd8e);
        let mut h = Fnv::default();
        h.write(b"foo");
        h.write(b"bar");
        assert_eq!(h.finish(), fnv1a(b"foobar"));
        // the shapes the cache keys take: a build mixed into the basis (react bake), 0xff after each part (bundle
        // exports, calls' shots) and another basis (calls' second lane, layers' sequence id)
        let mut h = Fnv(FNV_OFFSET ^ 7);
        h.write(b"bundle");
        assert_eq!(h.finish(), 0xdac6_6d30_f280_11fa);
        let mut h = Fnv::default();
        for part in [&b"a"[..], b"b"] {
            h.write(part);
            h.write(&[0xff]);
        }
        assert_eq!(h.finish(), 0xd2b3_7181_9297_f98a);
        let mut h = Fnv(0x6c62_272e_07bb_0142);
        h.write(b"shot\xff");
        assert_eq!(h.finish(), 0x02f9_6e8e_b99d_a0af);
        let mut h = Fnv(0x8422_2325_cbf2_9ce4);
        h.write(b"seq");
        assert_eq!(h.finish(), 0x1a18_6cf7_9bb3_da93);
    }

    #[test]
    fn hash_u32_keeps_its_values() {
        assert_eq!(hash_u32(0), 0);
        assert_eq!(hash_u32(1), 0x6889_90c0);
        assert_eq!(hash_u32(2), 0xd113_2181);
        assert_eq!(hash_u32(12345), 0x912e_fcf7);
        assert_eq!(hash_u32(u32::MAX), 0x6768_824a);
    }

    // the same bits as the literal each copy wrote: (x * 1e4).round() / 1e4 and the rest
    #[test]
    fn round_to_is_the_literal_formula() {
        for x in [0.0, 1.0 / 3.0, -2.675, 12345.678_901_234, 1e-7, 0.125, 9.995] {
            assert_eq!(round_to(x, 1).to_bits(), ((x * 10.0).round() / 10.0).to_bits());
            assert_eq!(round_to(x, 2).to_bits(), ((x * 100.0).round() / 100.0).to_bits());
            assert_eq!(round_to(x, 3).to_bits(), ((x * 1000.0).round() / 1000.0).to_bits());
            assert_eq!(round_to(x, 4).to_bits(), ((x * 1e4).round() / 1e4).to_bits());
            assert_eq!(round_to(x, 5).to_bits(), ((x * 1e5).round() / 1e5).to_bits());
            assert_eq!(round_to(x, 6).to_bits(), ((x * 1e6).round() / 1e6).to_bits());
        }
    }
}
