// ue-export: a shipped Unreal game's paks -> plain files raea-io-unreal turns into a kit, with no Unreal editor.
// Reading is CUE4Parse (Apache-2.0; Oodle through the managed OodleSharp, MIT). This program only flattens what
// CUE4Parse decodes: skeletal and static meshes (first LOD) as JSON + little-endian streams, animations as dense
// per-bone keys, data and curve tables as JSON, and the textures their materials use as PNG. Coordinates stay Unreal's (left-handed, Z up,
// centimetres); the Rust side converts.
//
//   ue-export PAKS_DIR -o OUT [--game GAME_UE5_4] [--aes 0xKEY] [--only TEXT] [--limit N] [--usmap FILE] [--list | --json PACKAGE]

using System.Text.Json;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Assets.Exports.Animation;
using CUE4Parse.UE4.Assets.Exports.Material;
using CUE4Parse.UE4.Assets.Exports.SkeletalMesh;
using CUE4Parse.UE4.Assets.Exports.StaticMesh;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse.UE4.Objects.Core.Misc;
using CUE4Parse.UE4.Versions;
using CUE4Parse_Conversion.Animations;
using CUE4Parse_Conversion.Dto;
using CUE4Parse_Conversion.Options;
using CUE4Parse_Conversion.Textures;
using SkiaSharp;

static class UeExport
{
    static string Out = "";
    static readonly Dictionary<string, string> TextureIds = new();
    static readonly List<object> Assets = new();
    static readonly List<object> Errors = new();

    static int Main(string[] args)
    {
        string? dir = null, game = "GAME_UE5_LATEST", aes = null, only = null;
        bool list = false;
        string? usmap = null, json = null;
        int limit = int.MaxValue;
        for (int i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "-o": Out = args[++i]; break;
                case "--game": game = args[++i]; break;
                case "--aes": aes = args[++i]; break;
                case "--only": only = args[++i].ToLowerInvariant(); break;
                case "--limit": limit = int.Parse(args[++i]); break;
                case "--list": list = true; break;
                case "--usmap": usmap = args[++i]; break;
                case "--json": json = args[++i]; break;
                default: dir = args[i]; break;
            }
        }
        if (dir == null || Out == "")
        {
            Console.Error.WriteLine("usage: ue-export PAKS_DIR -o OUT [--game GAME_UE5_4] [--aes 0xKEY] [--only TEXT] [--limit N]");
            return 2;
        }
        foreach (var d in new[] { "meshes", "anims", "textures", "tables" }) Directory.CreateDirectory(Path.Combine(Out, d));

        var version = Enum.Parse<EGame>(game!);
        var provider = new DefaultFileProvider(dir, SearchOption.AllDirectories, true, new VersionContainer(version));
        // UE5 cooks properties unversioned: their schema comes from a mappings file. Meshes, animations, textures
        // and materials are engine classes, so a usmap from any game on the same engine version describes them.
        if (usmap != null) provider.MappingsContainer = new CUE4Parse.MappingsProvider.Usmap.FileUsmapTypeMappingsProvider(usmap, StringComparer.OrdinalIgnoreCase);
        provider.Initialize();
        provider.SubmitKey(new FGuid(), new FAesKey(aes ?? "0x0000000000000000000000000000000000000000000000000000000000000000"));
        provider.PostMount();
        // plugin mount points (/ACLPlugin/... -> Engine/Plugins/Animation/ACLPlugin/Content): the animation codecs live there
        provider.LoadVirtualPaths();
        Console.Error.WriteLine($"ue-export: {provider.Files.Count} files mounted ({provider.ProjectName}, {game})");

        if (json != null)
        {
            // one package's exports as CUE4Parse reads them (for seeing why an asset does not convert)
            Console.WriteLine(Newtonsoft.Json.JsonConvert.SerializeObject(provider.LoadPackage(json).GetExports(), Newtonsoft.Json.Formatting.Indented));
            return 0;
        }
        if (list)
        {
            foreach (var f in provider.Files.Values.OrderBy(f => f.Path)) Console.WriteLine(f.Path);
            return 0;
        }
        int written = 0;
        foreach (var file in provider.Files.Values.Where(f => f.Extension == "uasset").OrderBy(f => f.Path))
        {
            if (written >= limit) break;
            if (only != null && !file.Path.ToLowerInvariant().Contains(only)) continue;
            try
            {
                var pkg = provider.LoadPackage(file);
                foreach (var obj in pkg.GetExports())
                {
                    switch (obj)
                    {
                        case USkeletalMesh sk:
                            using (var dto = new SkeletalMeshDto(sk, EMeshQuality.Highest, ENaniteMeshFormat.NoNanite, false))
                                WriteMesh(sk, "skeletal", dto.Bones, dto.SkeletonPathName, dto.LODs.Count > 0 ? dto.LODs[0] : null, dto.Materials,
                                    v => v.Position, v => v.Normal, v => v.Uv, v => v.Influences);
                            written++;
                            break;
                        case UStaticMesh st:
                            using (var dto = new StaticMeshDto(st, EMeshQuality.Highest, ENaniteMeshFormat.NoNanite, null))
                                WriteMesh(st, "static", Array.Empty<MeshBoneDto>(), "", dto.LODs.Count > 0 ? dto.LODs[0] : null, dto.Materials,
                                    v => v.Position, v => v.Normal, v => v.Uv, null);
                            written++;
                            break;
                        case UAnimSequence seq:
                            WriteAnim(seq);
                            break;
                        case CUE4Parse.UE4.Assets.Exports.Engine.UDataTable or CUE4Parse.UE4.Assets.Exports.Engine.UCurveTable:
                            // game data (stats, prices, upgrade curves, loot): rows as CUE4Parse reads them
                            var tid = Id(obj.GetPathName());
                            File.WriteAllText(Path.Combine(Out, "tables", tid + ".json"),
                                Newtonsoft.Json.JsonConvert.SerializeObject(obj, Newtonsoft.Json.Formatting.Indented));
                            Assets.Add(new { kind = "table", id = tid, name = obj.Name, path = obj.GetPathName(), skeleton = "" });
                            break;
                    }
                }
            }
            catch (Exception e)
            {
                Errors.Add(new { path = file.Path, error = e.Message });
            }
        }
        File.WriteAllText(Path.Combine(Out, "index.json"), JsonSerializer.Serialize(new
        {
            project = provider.ProjectName,
            game,
            assets = Assets,
            errors = Errors,
        }, new JsonSerializerOptions { WriteIndented = true }));
        Console.Error.WriteLine($"ue-export: {Assets.Count} assets, {TextureIds.Count} textures, {Errors.Count} errors -> {Out}");
        return 0;
    }

    static string Id(string path) =>
        new string(path.Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_').ToArray()).Trim('_');

    static void WriteMesh<TV>(UObject owner, string kind, MeshBoneDto[] bones, string skeleton, MeshLodDto<TV>? lod,
        MeshMaterialDto[] materials, Func<TV, CUE4Parse.UE4.Objects.Core.Math.FVector> pos,
        Func<TV, CUE4Parse.UE4.Objects.Core.Math.FVector4> nrm, Func<TV, CUE4Parse.UE4.Objects.Meshes.FMeshUVFloat> uv,
        Func<TV, MeshBoneInfluenceDto[]>? infl) where TV : struct, IMeshVertex
    {
        if (lod == null || lod.Vertices.Length == 0) return;
        var id = Id(owner.GetPathName());
        var bin = Path.Combine(Out, "meshes", id + ".bin");
        using (var w = new BinaryWriter(File.Create(bin)))
        {
            foreach (var v in lod.Vertices) { var p = pos(v); w.Write(p.X); w.Write(p.Y); w.Write(p.Z); }
            foreach (var v in lod.Vertices) { var n = nrm(v); w.Write(n.X); w.Write(n.Y); w.Write(n.Z); }
            foreach (var v in lod.Vertices) { var t = uv(v); w.Write(t.U); w.Write(t.V); }
            if (infl != null)
            {
                foreach (var v in lod.Vertices)
                {
                    var inf = infl(v).OrderByDescending(x => x.Weight).Take(4).ToArray();
                    for (int k = 0; k < 4; k++) w.Write(k < inf.Length ? inf[k].Bone : (ushort)0);
                    for (int k = 0; k < 4; k++) w.Write(k < inf.Length ? inf[k].Weight : 0f);
                }
            }
            foreach (var i in lod.Indices) w.Write(i);
        }
        var mats = materials.Select(m => Material(m)).ToList();
        var json = new
        {
            kind,
            name = owner.Name,
            path = owner.GetPathName(),
            skeleton,
            vertices = lod.Vertices.Length,
            indices = lod.Indices.Length,
            skinned = infl != null,
            sections = lod.Sections.Select(s => new { material = s.MaterialIndex, first = s.FirstIndex, faces = s.NumFaces }),
            materials = mats,
            bones = bones.Select(b => new
            {
                name = b.Name,
                parent = b.ParentIndex,
                t = new[] { b.Transform.Translation.X, b.Transform.Translation.Y, b.Transform.Translation.Z },
                r = new[] { b.Transform.Rotation.X, b.Transform.Rotation.Y, b.Transform.Rotation.Z, b.Transform.Rotation.W },
                s = new[] { b.Transform.Scale3D.X, b.Transform.Scale3D.Y, b.Transform.Scale3D.Z },
            }),
        };
        File.WriteAllText(Path.Combine(Out, "meshes", id + ".json"), JsonSerializer.Serialize(json));
        Assets.Add(new { kind, id, name = owner.Name, path = owner.GetPathName(), skeleton });
    }

    static object Material(MeshMaterialDto m)
    {
        var slot = m.SlotName;
        if (!m.Material.TryLoad(out UMaterialInterface? mat) || mat == null) return new { slot };
        var p = new CMaterialParams2();
        mat.GetParams(p, EMaterialDepth.AllLayersNoRef);
        float[]? Col(string[][] names) =>
            names.Length > 0 && p.TryGetLinearColor(out var c, names[0]) ? new[] { c.R, c.G, c.B, c.A } : null;
        // Every texture the material can sample; layered materials (most characters') name their maps
        // T_<Asset>_<Part>_D/_N/_E, so the role comes from the suffix and the asset from words shared with the material.
        var refs = new List<CUE4Parse.UE4.Objects.UObject.FPackageIndex>();
        mat.AppendReferencedTextures(refs, false);
        var referenced = new List<UTexture>();
        foreach (var r in refs) if (r.TryLoad(out UTexture? t) && t != null && !referenced.Contains(t)) referenced.Add(t);
        foreach (var t in p.Textures.Values.OfType<UTexture>()) if (!referenced.Contains(t)) referenced.Add(t);
        var words = Words(mat.Name);
        UTexture? Pick(string role) => referenced.OfType<UTexture2D>()
            .Select(t => (t, score: Score(t.Name, role, words)))
            .Where(x => x.score > 0).OrderByDescending(x => x.score).Select(x => (UTexture?)x.t).FirstOrDefault();
        var diffuse = Pick("d");
        var normal = Pick("n");
        var emissive = Pick("e");
        return new
        {
            slot,
            name = mat.Name,
            path = mat.GetPathName(),
            blend = p.BlendMode.ToString(),
            shading = p.ShadingModel.ToString(),
            diffuse = diffuse == null ? null : Texture(diffuse),
            normal = normal == null ? null : Texture(normal),
            emissive = emissive == null ? null : Texture(emissive),
            color = Col(CMaterialParams2.DiffuseColors),
            emissive_color = Col(CMaterialParams2.EmissiveColors),
            referenced = referenced.Select(t => t.Name),
            parameters = Parameters(mat),
            layer_tint = diffuse == null ? LayerTint(referenced) : null,
        };
    }

    // A layered material (masks choosing tiled layers: leather, metal, wool) names no albedo, and a cooked build keeps
    // no graph saying how its layers mix. The mean colour of the layer albedos it samples is a tint that reads as
    // those materials instead of a neutral grey: masks, normals, noise and engine placeholders are left out.
    static float[]? LayerTint(List<UTexture> referenced)
    {
        string[] skip = { "_n", "_m", "_mask", "_e", "_emissive", "_orm", "_r", "_rough", "noise", "blank", "default", "white", "black", "grime", "cloud", "smoke", "spores", "test", "linear", "normal", "tiling", "wisp" };
        var (r, g, b, n) = (0.0, 0.0, 0.0, 0);
        foreach (var t in referenced.OfType<UTexture2D>())
        {
            var name = t.Name.ToLowerInvariant();
            if (skip.Any(k => k.StartsWith("_") ? name.EndsWith(k) || name.Contains(k + "_") : name.Contains(k))) continue;
            try
            {
                var decoded = TextureDecoder.Decode(t, ETexturePlatform.DesktopMobile);
                if (decoded == null) continue;
                using var bmp = decoded.ToSkBitmap();
                using var small = bmp.Resize(new SKImageInfo(8, 8), SKFilterQuality.Medium);
                if (small == null) continue;
                foreach (var c in small.Pixels)
                {
                    // sRGB bytes to linear, so the mean is a light mean
                    r += Math.Pow(c.Red / 255.0, 2.2); g += Math.Pow(c.Green / 255.0, 2.2); b += Math.Pow(c.Blue / 255.0, 2.2); n++;
                }
            }
            catch (Exception) { }
        }
        return n == 0 ? null : new[] { (float)(r / n), (float)(g / n), (float)(b / n), 1f };
    }

    // The instance chain's scalar and vector parameters, child first. A cooked build strips the material graph, so
    // these (tints for mask channels, roughness, dirt) are what is left of how a material mixes its textures.
    static object Parameters(UMaterialInterface mat)
    {
        var scalars = new Dictionary<string, float>();
        var vectors = new Dictionary<string, float[]>();
        for (var m = mat as CUE4Parse.UE4.Assets.Exports.Material.UMaterialInstanceConstant; m != null;
             m = m.Parent?.Load() as CUE4Parse.UE4.Assets.Exports.Material.UMaterialInstanceConstant)
        {
            foreach (var v in m.ScalarParameterValues) scalars.TryAdd(v.ParameterInfo.Name.Text, v.ParameterValue);
            foreach (var v in m.VectorParameterValues)
                if (v.ParameterValue is { } c) vectors.TryAdd(v.ParameterInfo.Name.Text, new[] { c.R, c.G, c.B, c.A });
        }
        return new { scalars, vectors };
    }

    static string[] Words(string name) =>
        name.Split('_', ' ', '-').Select(w => w.ToLowerInvariant()).Where(w => w.Length > 1 && w != "mi" && w != "m" && w != "t").ToArray();

    static readonly string[] Generic = { "default", "noise", "blank", "white", "black", "grime", "mask", "pore", "test", "scratch", "gradient", "tiling", "cloud", "detail", "ramp", "lut" };

    static int Score(string tex, string role, string[] words)
    {
        var n = tex.ToLowerInvariant();
        if (Generic.Any(g => n.Contains(g))) return 0;
        var last = n.Split('_').Last();
        bool hit = role switch
        {
            "d" => last is "d" or "bc" or "basecolor" or "albedo" or "diffuse" or "color" or "col" or "c" || n.EndsWith("_base_color") || last.EndsWith("diffuse"),
            "n" => last is "n" or "normal" or "normals" or "nrm" or "nm" || (last.Length <= 3 && last.EndsWith("n") && char.IsDigit(last[0])),
            "e" => last is "e" or "emissive" or "emission" or "glow",
            _ => false,
        };
        if (!hit) return 0;
        return 1 + Words(tex).Count(w => words.Contains(w)) * 10;
    }

    static string? Texture(UTexture tex)
    {
        var path = tex.GetPathName();
        if (TextureIds.TryGetValue(path, out var known)) return known;
        var id = Id(path);
        try
        {
            var decoded = TextureDecoder.Decode(tex, ETexturePlatform.DesktopMobile);
            if (decoded == null) return null;
            using var bmp = decoded.ToSkBitmap();
            using var png = bmp.Encode(SKEncodedImageFormat.Png, 100);
            using (var f = File.Create(Path.Combine(Out, "textures", id + ".png"))) png.SaveTo(f);
            TextureIds[path] = id;
            return id;
        }
        catch (Exception e)
        {
            Errors.Add(new { path, error = "texture: " + e.Message });
            TextureIds[path] = null!;
            return null;
        }
    }

    static void WriteAnim(UAnimSequence seq)
    {
        if (!seq.Skeleton.TryLoad(out USkeleton? skel) || skel == null) return;
        var set = AnimConverter.ConvertAnims(skel, seq);
        var s = set.Sequences.FirstOrDefault();
        if (s == null || s.NumFrames == 0) return;
        var names = skel.ReferenceSkeleton.FinalRefBoneInfo.Select(b => b.Name.Text).ToArray();
        var tracks = new List<object>();
        for (int b = 0; b < s.Tracks.Count && b < names.Length; b++)
        {
            var tr = s.Tracks[b];
            if (!tr.HasKeys()) continue;
            var (pos, rot, scl) = (new List<float>(), new List<float>(), new List<float>());
            for (int f = 0; f < s.NumFrames; f++)
            {
                var q = new CUE4Parse.UE4.Objects.Core.Math.FQuat();
                var p = new CUE4Parse.UE4.Objects.Core.Math.FVector();
                var sc = new CUE4Parse.UE4.Objects.Core.Math.FVector(1, 1, 1);
                tr.GetBoneTransform(f, s.NumFrames, ref q, ref p, ref sc);
                pos.AddRange(new[] { p.X, p.Y, p.Z });
                rot.AddRange(new[] { q.X, q.Y, q.Z, q.W });
                scl.AddRange(new[] { sc.X, sc.Y, sc.Z });
            }
            tracks.Add(new { bone = names[b], pos, rot, scale = scl });
        }
        var id = Id(seq.GetPathName());
        File.WriteAllText(Path.Combine(Out, "anims", id + ".json"), JsonSerializer.Serialize(new
        {
            name = seq.Name,
            path = seq.GetPathName(),
            skeleton = skel.GetPathName(),
            fps = s.FramesPerSecond,
            frames = s.NumFrames,
            additive = s.IsAdditive,
            tracks,
        }));
        Assets.Add(new { kind = "anim", id, name = seq.Name, path = seq.GetPathName(), skeleton = skel.GetPathName() });
    }
}
