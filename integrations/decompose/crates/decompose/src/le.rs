//! Little-endian numbers read from bytes: the one reader behind Godot's packs, resources, meshes and textures and the
//! Unreal reader's mesh buffers.

use std::io::Read;

/// A number stored little-endian in `SIZE` bytes.
pub trait Le: Sized + 'static {
    const SIZE: usize;
    /// From exactly `SIZE` bytes.
    fn le(b: &[u8]) -> Self;
}

macro_rules! le {
    ($($t:ty),*) => {$(
        impl Le for $t {
            const SIZE: usize = size_of::<$t>();
            fn le(b: &[u8]) -> Self {
                <$t>::from_le_bytes(b.try_into().expect("Le::le takes exactly SIZE bytes"))
            }
        }
    )*};
}
le!(u16, u32, u64, i32, i64, f32, f64);

/// The number at byte `at`, or None past the end.
pub fn at<T: Le>(b: &[u8], at: usize) -> Option<T> {
    b.get(at..at + T::SIZE).map(T::le)
}

/// Every whole number in `b`, in order.
pub fn all<T: Le>(b: &[u8]) -> impl Iterator<Item = T> + '_ {
    b.chunks_exact(T::SIZE).map(T::le)
}

/// The next number from a stream.
pub fn read<T: Le>(r: &mut impl Read) -> std::io::Result<T> {
    let mut b = [0; 8];
    r.read_exact(&mut b[..T::SIZE])?;
    Ok(T::le(&b[..T::SIZE]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_each_width() {
        let b = [1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0x80, 0x3f];
        assert_eq!(at::<u32>(&b, 4), Some(2));
        assert_eq!(at::<u16>(&b, 0), Some(1));
        assert_eq!(at::<f32>(&b, 8), Some(1.0));
        assert_eq!(at::<u64>(&b, 8), None);
        assert_eq!(all::<u32>(&b[..10]).collect::<Vec<_>>(), [1, 2]);
        let mut r = &b[..];
        assert_eq!(read::<u64>(&mut r).unwrap(), 2 << 32 | 1);
        assert_eq!(read::<u32>(&mut r).unwrap(), 0x3f80_0000);
        assert!(read::<u16>(&mut r).is_err());
    }
}
