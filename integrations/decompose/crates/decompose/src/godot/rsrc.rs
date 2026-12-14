//! Godot's binary resources (.res, .scn, .mesh, imported .scn): RSRC, or RSCC when compressed. Read into a plain
//! tree of properties, the way core/io/resource_format_binary.cpp writes them; nothing is instantiated.

use crate::le::{self, Le};
use std::io::Read;

#[derive(Clone, Debug)]
pub enum Var {
    Nil,
    Bool(bool),
    Int(i64),
    Float(f64),
    Str(String),
    /// Fixed-size real structs (Vector2/3/4, Rect2, Plane, Quaternion, AABB, Basis, Transform2D/3D, Projection,
    /// Color) by their variant tag, components in file order (Basis rows, then origin for Transform3D).
    Reals(u32, Vec<f64>),
    /// Integer structs (Vector2i/3i/4i, Rect2i).
    Ints(u32, Vec<i64>),
    NodePath { names: Vec<String>, subnames: Vec<String>, absolute: bool },
    /// An internal resource, by its index in `Resource::resources`.
    Sub(usize),
    /// An external resource, by its index in `Resource::external`.
    Ext(usize),
    ExtPath { kind: String, path: String },
    Dict(Vec<(Var, Var)>),
    Array(Vec<Var>),
    Bytes(Vec<u8>),
    I32s(Vec<i32>),
    I64s(Vec<i64>),
    F32s(Vec<f32>),
    F64s(Vec<f64>),
    Strings(Vec<String>),
    /// Packed Vector2/3/4 and Color arrays: `comp` components per item.
    Vecs { comp: usize, data: Vec<f32> },
}

pub const VECTOR2: u32 = 10;
pub const VECTOR3: u32 = 12;
pub const QUATERNION: u32 = 14;
pub const AABB: u32 = 15;
pub const TRANSFORM3D: u32 = 17;
pub const COLOR: u32 = 20;

impl Var {
    pub fn str(&self) -> Option<&str> {
        match self {
            Var::Str(s) => Some(s),
            _ => None,
        }
    }
    pub fn int(&self) -> Option<i64> {
        match self {
            Var::Int(i) => Some(*i),
            Var::Float(f) => Some(*f as i64),
            Var::Bool(b) => Some(*b as i64),
            _ => None,
        }
    }
    pub fn float(&self) -> Option<f64> {
        match self {
            Var::Float(f) => Some(*f),
            Var::Int(i) => Some(*i as f64),
            _ => None,
        }
    }
    pub fn reals(&self) -> Option<&[f64]> {
        match self {
            Var::Reals(_, v) => Some(v),
            _ => None,
        }
    }
    pub fn array(&self) -> &[Var] {
        match self {
            Var::Array(a) => a,
            _ => &[],
        }
    }
    /// A dictionary's value by string key.
    pub fn get(&self, key: &str) -> Option<&Var> {
        match self {
            Var::Dict(d) => d.iter().find(|(k, _)| k.str() == Some(key)).map(|(_, v)| v),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Res {
    pub class: String,
    pub id: String,
    pub props: Vec<(String, Var)>,
}

impl Res {
    pub fn get(&self, name: &str) -> Option<&Var> {
        self.props.iter().find(|(k, _)| k == name).map(|(_, v)| v)
    }
}

#[derive(Clone, Debug, Default)]
pub struct Ext {
    pub class: String,
    pub path: String,
}

#[derive(Clone, Debug, Default)]
pub struct Resource {
    pub class: String,
    pub external: Vec<Ext>,
    /// Internal resources in file order; the last one is the file's main resource.
    pub resources: Vec<Res>,
}

impl Resource {
    pub fn main(&self) -> Option<&Res> {
        self.resources.last()
    }
    /// The path an external reference points at (by its index in `external`, or inline).
    pub fn ext_path<'a>(&'a self, v: &'a Var) -> Option<&'a str> {
        match v {
            Var::Ext(i) => Some(&self.external.get(*i)?.path),
            Var::ExtPath { path, .. } => Some(path),
            _ => None,
        }
    }
}

/// The bytes of an RSCC file (Godot's FileAccessCompressed), or the input when it is not compressed.
pub fn decompress(data: &[u8]) -> Result<Vec<u8>, String> {
    if !data.starts_with(b"RSCC") && !data.starts_with(b"GCPF") {
        return Ok(data.to_vec());
    }
    let mut c = Cursor::new(&data[4..]);
    let mode = c.num::<u32>()?;
    let block = c.num::<u32>()? as usize;
    let total = c.num::<u32>()? as usize;
    if block == 0 {
        return Err("compressed block size 0".into());
    }
    let count = total / block + 1;
    let sizes: Vec<u32> = le::all(c.take(count * 4)?).collect();
    let mut out = Vec::with_capacity(total);
    for (i, &s) in sizes.iter().enumerate() {
        let src = c.take(s as usize)?;
        let want = if i + 1 == count { total - block * i } else { block };
        let mut dst = Vec::with_capacity(want);
        match mode {
            1 => {
                flate2::read::ZlibDecoder::new(src).read_to_end(&mut dst).map_err(|e| e.to_string())?;
            }
            2 => {
                ruzstd::decoding::StreamingDecoder::new(src)
                    .map_err(|e| e.to_string())?
                    .read_to_end(&mut dst)
                    .map_err(|e| e.to_string())?;
            }
            3 => {
                flate2::read::GzDecoder::new(src).read_to_end(&mut dst).map_err(|e| e.to_string())?;
            }
            0 => dst = fastlz_decompress(src, want)?,
            m => return Err(format!("compression mode {m} not supported")),
        }
        dst.truncate(want);
        out.extend_from_slice(&dst);
    }
    Ok(out)
}

/// FastLZ level 1 and 2 (Godot's mode 0, rare in 4.x exports).
fn fastlz_decompress(src: &[u8], want: usize) -> Result<Vec<u8>, String> {
    if src.is_empty() {
        return Ok(vec![]);
    }
    let level2 = src[0] >> 5 == 1;
    let mut out: Vec<u8> = Vec::with_capacity(want);
    let mut ip = 0;
    let mut ctrl = (src[0] & 31) as usize;
    ip += 1;
    loop {
        if ctrl >= 32 {
            let mut len = (ctrl >> 5) - 1;
            let mut ofs = (ctrl & 31) << 8;
            if len == 6 {
                if level2 {
                    loop {
                        let c = *src.get(ip).ok_or("fastlz: truncated")? as usize;
                        ip += 1;
                        len += c;
                        if c != 255 {
                            break;
                        }
                    }
                } else {
                    len += *src.get(ip).ok_or("fastlz: truncated")? as usize;
                    ip += 1;
                }
            }
            let b = *src.get(ip).ok_or("fastlz: truncated")? as usize;
            ip += 1;
            ofs += b;
            if level2 && b == 255 && ofs >> 8 == 31 {
                let hi = *src.get(ip).ok_or("fastlz: truncated")? as usize;
                let lo = *src.get(ip + 1).ok_or("fastlz: truncated")? as usize;
                ip += 2;
                ofs = (hi << 8) + lo + 8191;
            }
            let from = out.len().checked_sub(ofs + 1).ok_or("fastlz: bad offset")?;
            for k in 0..len + 3 {
                out.push(out[from + k]);
            }
        } else {
            let n = ctrl + 1;
            out.extend_from_slice(src.get(ip..ip + n).ok_or("fastlz: truncated")?);
            ip += n;
        }
        if ip >= src.len() {
            break;
        }
        ctrl = src[ip] as usize;
        ip += 1;
    }
    Ok(out)
}

struct Cursor<'a> {
    b: &'a [u8],
    p: usize,
    double: bool,
    strings: Vec<String>,
    format: u32,
}

impl<'a> Cursor<'a> {
    fn new(b: &'a [u8]) -> Cursor<'a> {
        Cursor { b, p: 0, double: false, strings: vec![], format: 6 }
    }
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let s = self.b.get(self.p..self.p + n).ok_or_else(|| format!("truncated at {} (+{n})", self.p))?;
        self.p += n;
        Ok(s)
    }
    fn num<T: Le>(&mut self) -> Result<T, String> {
        Ok(T::le(self.take(T::SIZE)?))
    }
    fn real(&mut self) -> Result<f64, String> {
        if self.double { self.num::<f64>() } else { self.num::<f32>().map(f64::from) }
    }
    fn reals(&mut self, n: usize) -> Result<Vec<f64>, String> {
        (0..n).map(|_| self.real()).collect()
    }
    fn text(&mut self) -> Result<String, String> {
        let n = self.num::<u32>()? as usize;
        let s = self.take(n)?;
        Ok(String::from_utf8_lossy(s).trim_end_matches('\0').to_string())
    }
    fn name(&mut self) -> Result<String, String> {
        let id = self.num::<u32>()?;
        if id & 0x8000_0000 != 0 {
            let s = self.take((id & 0x7fff_ffff) as usize)?;
            return Ok(String::from_utf8_lossy(s).trim_end_matches('\0').to_string());
        }
        self.strings.get(id as usize).cloned().ok_or_else(|| format!("string {id} past the table"))
    }
    fn arr<T: Le>(&mut self) -> Result<Vec<T>, String> {
        let n = self.num::<u32>()? as usize;
        Ok(le::all(self.take(n * T::SIZE)?).collect())
    }
    fn ints(&mut self, n: usize) -> Result<Vec<i64>, String> {
        (0..n).map(|_| self.num::<i32>().map(i64::from)).collect()
    }
    fn vecs(&mut self, comp: usize, real: bool) -> Result<Var, String> {
        let n = self.num::<u32>()? as usize * comp;
        let data = if real && self.double {
            le::all::<f64>(self.take(n * 8)?).map(|f| f as f32).collect()
        } else {
            le::all::<f32>(self.take(n * 4)?).collect()
        };
        Ok(Var::Vecs { comp, data })
    }

    fn var(&mut self, ids: &[usize]) -> Result<Var, String> {
        let t = self.num::<u32>()?;
        Ok(match t {
            1 => Var::Nil,
            2 => Var::Bool(self.num::<u32>()? != 0),
            3 => Var::Int(self.num::<i32>()?.into()),
            40 => Var::Int(self.num::<u64>()? as i64),
            4 => Var::Float(self.real()?),
            41 => Var::Float(self.num::<f64>()?),
            5 | 44 => Var::Str(self.text()?),
            10 => Var::Reals(t, self.reals(2)?),
            11 | 13 | 14 | 50 => Var::Reals(t, self.reals(4)?),
            12 => Var::Reals(t, self.reals(3)?),
            15 | 18 => Var::Reals(t, self.reals(6)?),
            16 => Var::Reals(t, self.reals(9)?),
            17 => Var::Reals(t, self.reals(12)?),
            52 => Var::Reals(t, self.reals(16)?),
            20 => Var::Reals(t, (0..4).map(|_| self.num::<f32>().map(f64::from)).collect::<Result<_, _>>()?),
            45 => Var::Ints(t, self.ints(2)?),
            47 => Var::Ints(t, self.ints(3)?),
            46 | 51 => Var::Ints(t, self.ints(4)?),
            22 => {
                let names = self.num::<u16>()? as usize;
                let sub = self.num::<u16>()?;
                let absolute = sub & 0x8000 != 0;
                let mut subs = (sub & 0x7fff) as usize;
                if self.format < 3 {
                    subs += 1;
                }
                let names = (0..names).map(|_| self.name()).collect::<Result<_, _>>()?;
                let subnames = (0..subs).map(|_| self.name()).collect::<Result<_, _>>()?;
                Var::NodePath { names, subnames, absolute }
            }
            23 => Var::Int(self.num::<u32>()? as i64),
            24 => match self.num::<u32>()? {
                0 => Var::Nil,
                1 => Var::ExtPath { kind: self.text()?, path: self.text()? },
                2 => {
                    let i = self.num::<u32>()? as usize;
                    Var::Sub(*ids.get(i).unwrap_or(&i))
                }
                3 => Var::Ext(self.num::<u32>()? as usize),
                o => return Err(format!("object kind {o}")),
            },
            42 | 43 => Var::Nil,
            26 => {
                let n = (self.num::<u32>()? & 0x7fff_ffff) as usize;
                let mut d = Vec::with_capacity(n);
                for _ in 0..n {
                    d.push((self.var(ids)?, self.var(ids)?));
                }
                Var::Dict(d)
            }
            30 => {
                let n = (self.num::<u32>()? & 0x7fff_ffff) as usize;
                Var::Array((0..n).map(|_| self.var(ids)).collect::<Result<_, _>>()?)
            }
            31 => {
                let n = self.num::<u32>()? as usize;
                let b = self.take(n)?.to_vec();
                self.take((4 - n % 4) % 4)?;
                Var::Bytes(b)
            }
            32 => Var::I32s(self.arr()?),
            48 => Var::I64s(self.arr()?),
            33 => Var::F32s(self.arr()?),
            49 => Var::F64s(self.arr()?),
            34 => {
                let n = self.num::<u32>()? as usize;
                Var::Strings((0..n).map(|_| self.text()).collect::<Result<_, _>>()?)
            }
            37 => self.vecs(2, true)?,
            35 => self.vecs(3, true)?,
            53 => self.vecs(4, true)?,
            36 => self.vecs(4, false)?,
            other => return Err(format!("variant type {other} at {}", self.p - 4)),
        })
    }
}

/// Parse a binary resource (RSRC or RSCC).
pub fn parse(data: &[u8]) -> Result<Resource, String> {
    // An RSCC file's stream has no magic of its own, so its offsets count from 0; an RSRC file's include the magic.
    let base = if data.starts_with(b"RSRC") {
        4
    } else if data.starts_with(b"RSCC") {
        0
    } else {
        return Err("not a binary resource".into());
    };
    let data = if base == 0 { decompress(data)? } else { data.to_vec() };
    let mut c = Cursor::new(&data[base..]);
    if c.num::<u32>()? != 0 {
        return Err("big-endian resources are not supported".into());
    }
    let _real64 = c.num::<u32>()?;
    let (_major, _minor) = (c.num::<u32>()?, c.num::<u32>()?);
    c.format = c.num::<u32>()?;
    let class = c.text()?;
    let _import_md = c.num::<u64>()?;
    let flags = c.num::<u32>()?;
    c.double = flags & 4 != 0;
    let _uid = c.num::<u64>()?;
    if flags & 8 != 0 {
        c.text()?;
    }
    c.take(11 * 4)?;
    let n = c.num::<u32>()?;
    c.strings = (0..n).map(|_| c.text()).collect::<Result<_, _>>()?;
    let n = c.num::<u32>()?;
    let mut external = Vec::new();
    for _ in 0..n {
        let (class, path) = (c.text()?, c.text()?);
        if flags & 2 != 0 {
            c.num::<u64>()?;
        }
        external.push(Ext { class, path });
    }
    let n = c.num::<u32>()? as usize;
    let mut table = Vec::with_capacity(n);
    for _ in 0..n {
        table.push((c.text()?, c.num::<u64>()? as usize));
    }
    // Named scene ids: an internal reference is an index into this table; old files used "::N" (1-based ids).
    let named = flags & 1 != 0;
    let ids: Vec<usize> = if named {
        (0..n).collect()
    } else {
        let mut v = vec![0; n + 1];
        for (i, (path, _)) in table.iter().enumerate() {
            if let Some(k) = path.rsplit("::").next().and_then(|s| s.parse::<usize>().ok()) {
                if k < v.len() {
                    v[k] = i;
                }
            }
        }
        v
    };
    let mut resources = Vec::with_capacity(n);
    for (path, ofs) in &table {
        c.p = ofs.checked_sub(base).ok_or("bad resource offset")?;
        let class = c.text()?;
        let count = c.num::<u32>()?;
        let mut props = Vec::with_capacity(count as usize);
        for _ in 0..count {
            let name = c.name()?;
            let v = c.var(&ids).map_err(|e| format!("{class}.{name}: {e}"))?;
            props.push((name, v));
        }
        let id = path.rsplit("::").next().unwrap_or(path).to_string();
        resources.push(Res { class, id, props });
    }
    Ok(Resource { class, external, resources })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(b: &mut Vec<u8>, s: &str) {
        b.extend((s.len() as u32).to_le_bytes());
        b.extend(s.as_bytes());
    }

    #[test]
    fn decompresses_blocks() {
        use std::io::Write;
        let data = b"godot resource bytes";
        let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        z.write_all(data).unwrap();
        let z = z.finish().unwrap();
        let mut f = b"RSCC".to_vec();
        for v in [1, 4096, data.len() as u32, z.len() as u32] {
            f.extend(v.to_le_bytes());
        }
        f.extend(&z);
        assert_eq!(decompress(&f).unwrap(), data);
    }

    /// One resource with a property of each kind of number the reader takes.
    #[test]
    fn parses_a_resource() {
        let mut b = b"RSRC".to_vec();
        for v in [0u32, 0, 4, 3, 5] {
            b.extend(v.to_le_bytes()); // little-endian, 32-bit reals, engine 4.3, format 5
        }
        text(&mut b, "Resource");
        b.extend([0; 8 + 4 + 8 + 11 * 4 + 4 + 4]); // import metadata, flags, uid, reserved, no strings, no external
        b.extend(1u32.to_le_bytes()); // one internal
        text(&mut b, "local://1");
        let at = b.len() + 8;
        b.extend((at as u64).to_le_bytes());
        text(&mut b, "Resource");
        b.extend(4u32.to_le_bytes());
        let prop = |b: &mut Vec<u8>, name: &str, kind: u32| {
            b.extend((0x8000_0000 | name.len() as u32).to_le_bytes());
            b.extend(name.as_bytes());
            b.extend(kind.to_le_bytes());
        };
        prop(&mut b, "hp", 3);
        b.extend((-7i32).to_le_bytes());
        prop(&mut b, "big", 40);
        b.extend((1i64 << 40).to_le_bytes());
        prop(&mut b, "cell", 45);
        b.extend([(-2i32).to_le_bytes(), 3i32.to_le_bytes()].concat());
        prop(&mut b, "curve", 33);
        b.extend([2u32.to_le_bytes(), 0.5f32.to_le_bytes(), (-1.0f32).to_le_bytes()].concat());

        let r = parse(&b).unwrap();
        let main = r.main().unwrap();
        assert_eq!((r.class.as_str(), main.id.as_str()), ("Resource", "local://1"));
        assert_eq!(main.get("hp").and_then(Var::int), Some(-7));
        assert_eq!(main.get("big").and_then(Var::int), Some(1 << 40));
        assert!(matches!(main.get("cell"), Some(Var::Ints(45, v)) if v == &[-2, 3]));
        assert!(matches!(main.get("curve"), Some(Var::F32s(v)) if v == &[0.5, -1.0]));
    }
}
