//! Godot's imported textures (.ctex, "GST2") -> RGBA8, as scene/resources/compressed_texture.cpp stores them:
//! a header, then the top mip as PNG, WebP or raw Image data (RGBA8, S3TC/BPTC on desktop, ETC2/ASTC on mobile).

pub struct Rgba {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

const DATA_IMAGE: u32 = 0;
const DATA_PNG: u32 = 1;
const DATA_WEBP: u32 = 2;

fn le32(b: &[u8], at: usize) -> Result<u32, String> {
    b.get(at..at + 4).map(|s| u32::from_le_bytes(s.try_into().unwrap())).ok_or_else(|| "ctex: truncated".into())
}

pub fn decode(data: &[u8]) -> Result<Rgba, String> {
    if !data.starts_with(b"GST2") {
        return Err("not a Godot compressed texture".into());
    }
    // GST2, version, width, height, flags, mipmap limit, 3 reserved; then the image header
    let at = 36;
    let kind = le32(data, at)?;
    let w = u16::from_le_bytes([data[at + 4], data[at + 5]]) as u32;
    let h = u16::from_le_bytes([data[at + 6], data[at + 7]]) as u32;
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
    let mut buf = vec![0; r.output_buffer_size()];
    let info = r.next_frame(&mut buf).map_err(|e| e.to_string())?;
    let px = &buf[..info.buffer_size()];
    let pixels = match info.color_type {
        png::ColorType::Rgba => px.to_vec(),
        png::ColorType::Rgb => px.chunks_exact(3).flat_map(|c| [c[0], c[1], c[2], 255]).collect(),
        png::ColorType::GrayscaleAlpha => px.chunks_exact(2).flat_map(|c| [c[0], c[0], c[0], c[1]]).collect(),
        _ => px.iter().flat_map(|&g| [g, g, g, 255]).collect(),
    };
    Ok(Rgba { width: info.width, height: info.height, pixels })
}

fn webp(bytes: &[u8]) -> Result<Rgba, String> {
    let mut d = image_webp::WebPDecoder::new(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let (w, h) = d.dimensions();
    let alpha = d.has_alpha();
    let mut buf = vec![0; d.output_buffer_size().ok_or("webp: too big")?];
    d.read_image(&mut buf).map_err(|e| e.to_string())?;
    let pixels = if alpha { buf } else { buf.chunks_exact(3).flat_map(|c| [c[0], c[1], c[2], 255]).collect() };
    Ok(Rgba { width: w, height: h, pixels })
}

/// Godot Image::Format numbering (core/io/image.h).
fn raw(body: &[u8], w: u32, h: u32, format: u32) -> Result<Rgba, String> {
    let n = (w * h) as usize;
    let take = |len: usize| body.get(..len).ok_or_else(|| format!("ctex: {len} bytes wanted, {} there", body.len()));
    let pixels: Vec<u8> = match format {
        0 => take(n)?.iter().flat_map(|&l| [l, l, l, 255]).collect(),
        1 => take(n * 2)?.chunks_exact(2).flat_map(|c| [c[0], c[0], c[0], c[1]]).collect(),
        2 => take(n)?.iter().flat_map(|&r| [r, 0, 0, 255]).collect(),
        3 => take(n * 2)?.chunks_exact(2).flat_map(|c| [c[0], c[1], 0, 255]).collect(),
        4 => take(n * 3)?.chunks_exact(3).flat_map(|c| [c[0], c[1], c[2], 255]).collect(),
        5 => take(n * 4)?.to_vec(),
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
        .find_map(|l| l.strip_prefix("path=").or_else(|| l.strip_prefix("path.s3tc=")).or_else(|| l.strip_prefix("path.etc2=")))
        .map(|p| rsrc_clean(p.trim().trim_matches('"')))
}

fn rsrc_clean(p: &str) -> String {
    p.strip_prefix("res://").unwrap_or(p).to_string()
}
