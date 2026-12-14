// A Bevy-named entry point re-exporting the files named; the old subpaths and this one export the same values.
// raea/light (bevy_light): Bevy's lights in Bevy's units (lux, lumens, cd/m²; bevy3d.tsx), environments and
// daylight. 3d.tsx's lights, in raea's relative units, stay under /3d.
export { AmbientLight, GlobalAmbientLight, DirectionalLight, PointLight, SpotLight, RectLight, light_consts, type AmbientLightProps, type DirectionalLightProps, type PointLightProps, type SpotLightProps, type RectLightProps } from "@raea/render/bevy3d";
export { Atmosphere, Environment, EnvironmentMapLight, Skybox, Shadows, type AtmosphereProps, type EnvironmentProps, type EnvironmentMapLightProps, type SkyboxProps, type ShadowsProps } from "./3d";
export * from "@raea/render/daylight";
// ray-traced lighting (Bevy's Solari)
export { SolariLighting, Pathtracer, type SolariLightingProps, type PathtracerProps } from "@raea/render/bevy3d";
