// Bevy's own names for 3D (docs/sdk.feature S2a): Transform, Quat, Mesh3d, Camera3d with Projection, and
// StandardMaterial, and the lights (PointLight, SpotLight, DirectionalLight, AmbientLight, RectLight), each taking its Bevy fields as Bevy reflects them (snake_case, radians, quaternions, Bevy's
// defaults, Bevy's units) and drawn by the same components as 3d.tsx's three.js-shaped names, so the two vocabularies render alike.
//
//   <Camera3d transform={Transform.fromXyz(0, 2, 7).lookingAt([0, 0.5, 0])} />
//   <Mesh3d transform={Transform.fromXyz(0, 0.5, 0)}>
//     <Cuboid half_size={[0.5, 0.5, 0.5]} />
//     <StandardMaterial base_color="#c84" perceptual_roughness={0.4} />
//   </Mesh3d>
import { eulerOf } from "./3d";
export { Quat, Affine2, Transform, Mesh3d, Camera3d, Srgba, LinearRgba, StandardMaterial, GridExtension, PaintExtension, WearExtension, ProceduralExtension, ToonExtension, ShaderExtension, ExtendedMaterial, ToonMaterial, Mesh2d, Circle, Rectangle, Ellipse, RegularPolygon, CircularSector, CircularSegment, Annulus, Capsule2d, Rhombus, Triangle2d, Segment2d, Polyline2d, ConvexPolygon, ColorMaterial, PointLight, SpotLight, DirectionalLight, AmbientLight, GlobalAmbientLight, RectLight, light_consts } from "./bevy3d/all";
export type { EulerRot, TransformValue, TransformBuilt, Mesh3dProps, Projection, Camera3dProps, CameraViewport, ClearColorConfig, AlphaMode, StandardMaterialProps, StandardMaterialAnimate, ToonExtensionAnimate, SampledImage, MetallicRoughnessMaps, GridExtensionProps, PaintExtensionProps, WearExtensionProps, ProceduralExtensionProps, ToonExtensionProps, ShaderExtensionProps, ExtendedMaterialProps, ToonMaterialProps, Mesh2dProps, CircleProps, RectangleProps, EllipseProps, RegularPolygonProps, RingProps, ArcProps, AnnulusProps, Capsule2dProps, RhombusProps, VerticesProps, ColorMaterialProps, MeshAttributes, PointLightProps, SpotLightProps, DirectionalLightProps, AmbientLightProps, RectLightProps } from "./bevy3d/all";

export { eulerOf };
// ray-traced lighting: Bevy's Solari (docs/raytracing.feature RT3)
export { SolariLighting, Pathtracer, type SolariLightingProps, type PathtracerProps } from "./bevy3d/raytracing";
// constants in the engine's own shaders, set when the scene loads (docs/nobuild.feature NB1a)
export { ShaderConstants, type ShaderConstantsProps, type ShaderConstantValue } from "./bevy3d/shaders";
export { ConicalFrustum, type ConicalFrustumProps } from "./3d/shapes";
// a Bevy texture (a camera's target) drawn in an element (B3 H7)
export { TextureView } from "./layers";
// your own Material (docs/control.feature FC2a)
export { Material, type MaterialProps } from "./bevy3d/all";
// bevy_color's other spaces (docs/control.feature FC1f)
export { Hsla, Okhsla, Oklaba, Oklcha, Xyza } from "./bevy3d/all";
// FogFalloff, Bevy's constructors, for a <Fog> inside the <Camera3d> (docs/control.feature FC0a)
export { FogFalloff } from "./bevy3d/fog";
// Bevy's Hdr camera marker, inside the <Camera3d> (docs/control.feature FC0a)
export { Hdr } from "./bevy3d/core";
// Lightmap (bevy_pbr::lightmap): a bake on a <Model>'s glTF meshes by name (docs/control.feature FC0a)
export { Lightmap, type LightmapProps } from "./bevy3d/lightmap";
// bevy_sprite's Text2d and its TextSpan runs, a 2D part of a Canvas3D
export { Text2d, TextSpan, type Text2dProps, type Text2dShadow, type TextSpanProps, type TextStyleProps, type TextRunProps } from "./bevy3d/text2d";
