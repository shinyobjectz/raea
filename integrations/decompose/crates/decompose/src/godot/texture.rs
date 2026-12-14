//! Godot's imported textures (.ctex, "GST2") -> RGBA8, as scene/resources/compressed_texture.cpp stores them:
//! a header, then the top mip as PNG, WebP or raw Image data (RGBA8, S3TC/BPTC on desktop, ETC2/ASTC on mobile).

use crate::godot::pck::clean;
use crate::le;

pub struct Rgba {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

const DATA_IMAGE: u32 = 0;
const DATA_PNG: u32 = 1;
const DATA_WEBP: u32 = 2;

fn le32(b: &[u8], at: usize) -> Result<u32, String> {
    le::at(b, at).ok_or_else(|| "ctex: truncated".into())
}

/// Godot's plain 8-bit formats by Image::Format number (L8, LA8, R8, RG8, RGB8, RGBA8): bytes a pixel, and where R,
/// G, B and A come from: one of its bytes, or ZERO or FULL.
const ZERO: usize = 4;
const FULL: usize = 5;
const PLAIN: [(usize, [usize; 4]); 6] =
    [(1, [0, 0, 0, FULL]), (2, [0, 0, 0, 1]), (1, [0, ZERO, ZERO, FULL]), (2, [0, 1, ZERO, FULL]), (3, [0, 1, 2, FULL]), (4, [0, 1, 2, 3])];
const L8: u32 = 0;
const LA8: u32 = 1;
const RGB8: u32 = 4;
const RGBA8: u32 = 5;

/// `n` pixels of a plain format (or every whole pixel there, when `n` is None) as RGBA8.
fn plain(px: &[u8], format: u32, n: Option<usize>) -> Result<Vec<u8>, String> {
    let (size, from) = PLAIN[format as usize];
    let want = n.map_or(px.len() / size * size, |n| n * size);
    let px = px.get(..want).ok_or_else(|| format!("ctex: {want} bytes wanted, {} there", px.len()))?;
    Ok(px.chunks_exact(size).flat_map(|p| {
        let mut q = [0, 0, 0, 0, 0, 255];
        q[..size].copy_from_slice(p);
        from.map(|i| q[i])
    }).collect())
}

pub fn decode(data: &[u8]) -> Result<Rgba, String> {
    if !data.starts_with(b"GST2") {
        return Err("not a Godot compressed texture".into());
    }
    // GST2, version, width, height, flags, mipmap limit, 3 reserved; then the image header
    let at = 36;
    let kind = le32(data, at)?;
    let size = |o: usize| le::at::<u16>(data, at + o).map(u32::from).ok_or("ctex: truncated");
    let (w, h) = (size(4)?, size(6)?);
    let format = le32(data, at + 12)?;
    let body = &data[at + 16..];
    match kind {
        DATA_PNG | DATA_WEBP => {
            let size = le32(body, 0)? as usize;
            let bytes = body.get(4..4 + size).ok_or("ctex: truncated image")?;
            if kind == DATA_PNG { png(bytes) } else { webp(bytes) }
        }
        DATA_IMAGE => raw(body, w, h, format),
        3 => Err("Basis Universal textures are not decoded yet".into()),
        k => Err(format!("ctex data format {k}")),
    }
}

fn png(bytes: &[u8]) -> Result<Rgba, String> {
    let mut d = png::Decoder::new(std::io::Cursor::new(bytes));
    d.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut r = d.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0; r.output_buffer_size().ok_or("png: too big")?];
    let info = r.next_frame(&mut buf).map_err(|e| e.to_string())?;
    let px = &buf[..info.buffer_size()];
    let format = match info.color_type {
        png::ColorType::Rgba => RGBA8,
        png::ColorType::Rgb => RGB8,
        png::ColorType::GrayscaleAlpha => LA8,
        _ => L8,
    };
    let pixels = plain(px, format, None)?;
    Ok(Rgba { width: info.width, height: info.height, pixels })
}

fn webp(bytes: &[u8]) -> Result<Rgba, String> {
    let mut d = image_webp::WebPDecoder::new(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let (w, h) = d.dimensions();
    let alpha = d.has_alpha();
    let mut buf = vec![0; d.output_buffer_size().ok_or("webp: too big")?];
    d.read_image(&mut buf).map_err(|e| e.to_string())?;
    let pixels = plain(&buf, if alpha { RGBA8 } else { RGB8 }, None)?;
    Ok(Rgba { width: w, height: h, pixels })
}

/// Godot Image::Format numbering (core/io/image.h).
fn raw(body: &[u8], w: u32, h: u32, format: u32) -> Result<Rgba, String> {
    let n = (w * h) as usize;
    let take = |len: usize| body.get(..len).ok_or_else(|| format!("ctex: {len} bytes wanted, {} there", body.len()));
    let pixels: Vec<u8> = match format {
        L8..=RGBA8 => plain(body, format, Some(n))?,
        _ => {
            let mut out = vec![0u32; n];
            let (w_, h_) = (w as usize, h as usize);
            let blocks = |bw: usize, bh: usize, bytes: usize| w_.div_ceil(bw) * h_.div_ceil(bh) * bytes;
            use texture2ddecoder as t;
            let r = match format {
                17 => t::decode_bc1(take(blocks(4, 4, 8))?, w_, h_, &mut out),
                18 => t::decode_bc2(take(blocks(4, 4, 16))?, w_, h_, &mut out),
                19 | 34 => t::decode_bc3(take(blocks(4, 4, 16))?, w_, h_, &mut out),
                20 => t::decode_bc4(take(blocks(4, 4, 8))?, w_, h_, &mut out),
                21 => t::decode_bc5(take(blocks(4, 4, 16))?, w_, h_, &mut out),
                22 => t::decode_bc7(take(blocks(4, 4, 16))?, w_, h_, &mut out),
                25 => t::decode_etc1(take(blocks(4, 4, 8))?, w_, h_, &mut out),
                26 => t::decode_eacr(take(blocks(4, 4, 8))?, w_, h_, &mut out),
                28 => t::decode_eacrg(take(blocks(4, 4, 16))?, w_, h_, &mut out),
                30 => t::decode_etc2_rgb(take(blocks(4, 4, 8))?, w_, h_, &mut out),
                31 | 33 => t::decode_etc2_rgba8(take(blocks(4, 4, 16))?, w_, h_, &mut out),
                32 => t::decode_etc2_rgba1(take(blocks(4, 4, 8))?, w_, h_, &mut out),
                35 => t::decode_astc_4_4(take(blocks(4, 4, 16))?, w_, h_, &mut out),
                37 => t::decode_astc_8_8(take(blocks(8, 8, 16))?, w_, h_, &mut out),
                f => return Err(format!("image format {f} is not decoded yet")),
            };
            r.map_err(|e| format!("image format {format}: {e}"))?;
            // the decoder writes 0xAARRGGBB
            let mut px: Vec<u8> = out.iter().flat_map(|&p| [(p >> 16) as u8, (p >> 8) as u8, p as u8, (p >> 24) as u8]).collect();
            if format == 33 || format == 34 {
                // normal maps stored RA-as-RG: x in alpha, y in green
                for c in px.chunks_exact_mut(4) {
                    let (x, y) = (c[3], c[1]);
                    c.copy_from_slice(&[x, y, 255, 255]);
                }
            }
            px
        }
    };
    Ok(Rgba { width: w, height: h, pixels })
}

/// A .ctex as PNG bytes for the kit.
pub fn png_from_ctex(data: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let im = decode(data)?;
    Ok((crate::kit::scene::png_rgba(im.width, im.height, &im.pixels)?, im.width, im.height))
}

/// The .ctex a texture resource (an imported CompressedTexture2D) points at, from the source's .import file.
pub fn imported_path(import_text: &str) -> Option<String> {
    import_text
        .lines()
        .find_map(|l| ["path=", "path.s3tc=", "path.etc2="].into_iter().find_map(|k| l.strip_prefix(k)))
        .map(|p| clean(p.trim().trim_matches('"')).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A .ctex around one image's bytes, laid out as compressed_texture.cpp writes it.
    fn ctex(kind: u32, w: u16, h: u16, format: u32, body: &[u8]) -> Vec<u8> {
        let mut b = b"GST2".to_vec();
        b.resize(36, 0);
        b.extend(kind.to_le_bytes());
        b.extend(w.to_le_bytes());
        b.extend(h.to_le_bytes());
        b.extend(0u32.to_le_bytes()); // mipmaps
        b.extend(format.to_le_bytes());
        b.extend(body);
        b
    }

    #[test]
    fn plain_formats() {
        let cases: [(u32, &[u8], [u8; 8]); 6] = [
            (0, &[10, 20], [10, 10, 10, 255, 20, 20, 20, 255]),
            (1, &[10, 1, 20, 2], [10, 10, 10, 1, 20, 20, 20, 2]),
            (2, &[10, 20], [10, 0, 0, 255, 20, 0, 0, 255]),
            (3, &[10, 1, 20, 2], [10, 1, 0, 255, 20, 2, 0, 255]),
            (4, &[1, 2, 3, 4, 5, 6], [1, 2, 3, 255, 4, 5, 6, 255]),
            (5, &[1, 2, 3, 4, 5, 6, 7, 8], [1, 2, 3, 4, 5, 6, 7, 8]),
        ];
        for (format, px, want) in cases {
            let im = decode(&ctex(DATA_IMAGE, 2, 1, format, px)).unwrap();
            assert_eq!((im.width, im.height, &im.pixels[..]), (2, 1, &want[..]), "format {format}");
        }
        assert!(decode(&ctex(DATA_IMAGE, 2, 1, 4, &[1, 2, 3])).is_err(), "a short image is refused");
    }

    #[test]
    fn png_inside() {
        let rgba = [1, 2, 3, 4, 5, 6, 7, 8];
        let png = crate::kit::scene::png_rgba(2, 1, &rgba).unwrap();
        let mut body = (png.len() as u32).to_le_bytes().to_vec();
        body.extend(&png);
        let im = decode(&ctex(DATA_PNG, 2, 1, 5, &body)).unwrap();
        assert_eq!((im.width, im.height, im.pixels), (2, 1, rgba.to_vec()));
    }

    #[test]
    fn import_path() {
        assert_eq!(imported_path("[remap]\npath.s3tc=\"res://.godot/imported/a.ctex\"\n").as_deref(), Some(".godot/imported/a.ctex"));
        assert_eq!(imported_path("importer=\"texture\"\n"), None);
    }
}
