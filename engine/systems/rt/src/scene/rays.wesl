// The scene's rays: the nearest hit a ray meets in this frame's scene or the last's. Through the hardware's ray queries
// over the binder's TLASes, or (SCENE_SOFT, renderer PT2) through raea's own scene in trace.wesl, which runs the
// any-hit alpha test in its own traversal; it has no last frame's scene, so the last frame's rays see this frame's.
import raea_sys_rt::scene::bindings::{alpha_accepts, environment_map_light, RAY_MASK_OPAQUE, RAY_MASK_ALPHA};
@if(!SCENE_SOFT) import raea_sys_rt::scene::bindings::{tlas, previous_frame_tlas};
// (with ray queries these are the language's own)
@if(SCENE_SOFT) import raea_sys_rt::scene::bindings::{RayIntersection, RAY_QUERY_INTERSECTION_NONE, RAY_QUERY_INTERSECTION_TRIANGLE, RAY_FLAG_TERMINATE_ON_FIRST_HIT};
@if(SCENE_SOFT) import raea_sys_rt::trace::soft_trace;

@if(!SCENE_SOFT) enable wgpu_ray_query;

@if(!SCENE_SOFT) fn trace_ray(ray_origin: vec3<f32>, ray_direction: vec3<f32>, ray_t_min: f32, ray_t_max: f32, ray_flag: u32) -> RayIntersection {
    return query(tlas, ray_origin, ray_direction, ray_t_min, ray_t_max, ray_flag);
}

// (the previous frame's instances keep their slots, so this frame's materials stand in for theirs)
@if(!SCENE_SOFT) fn trace_ray_previous_frame(ray_origin: vec3<f32>, ray_direction: vec3<f32>, ray_t_min: f32, ray_t_max: f32, ray_flag: u32) -> RayIntersection {
    return query(previous_frame_tlas, ray_origin, ray_direction, ray_t_min, ray_t_max, ray_flag);
}

// raea: the nearest opaque instance as Solari always found it, then the instances whose material a ray may pass
// through, up to that hit, keeping the first one alpha_accepts
@if(!SCENE_SOFT) fn query(scene: acceleration_structure, ray_origin: vec3<f32>, ray_direction: vec3<f32>, ray_t_min: f32, ray_t_max: f32, ray_flag: u32) -> RayIntersection {
    var rq: ray_query;
    rayQueryInitialize(&rq, scene, RayDesc(ray_flag, RAY_MASK_OPAQUE, ray_t_min, ray_t_max, ray_origin, ray_direction));
    rayQueryProceed(&rq);
    let opaque = rayQueryGetCommittedIntersection(&rq);
    if environment_map_light.any_alpha == 0u { return opaque; }
    var t_max = ray_t_max;
    if opaque.kind != RAY_QUERY_INTERSECTION_NONE { t_max = opaque.t; }

    var aq: ray_query;
    rayQueryInitialize(&aq, scene, RayDesc(ray_flag | RAY_FLAG_FORCE_NO_OPAQUE, RAY_MASK_ALPHA, ray_t_min, t_max, ray_origin, ray_direction));
    while rayQueryProceed(&aq) {
        let c = rayQueryGetCandidateIntersection(&aq);
        if alpha_accepts(c.instance_custom_data, c.primitive_index, c.barycentrics, c.t, ray_origin, ray_direction) {
            rayQueryConfirmIntersection(&aq);
        }
    }
    let through = rayQueryGetCommittedIntersection(&aq);
    if through.kind != RAY_QUERY_INTERSECTION_NONE { return through; }
    return opaque;
}

@if(SCENE_SOFT) fn trace_ray(ray_origin: vec3<f32>, ray_direction: vec3<f32>, ray_t_min: f32, ray_t_max: f32, ray_flag: u32) -> RayIntersection {
    let h = soft_trace(ray_origin, ray_direction, ray_t_min, ray_t_max, RAY_MASK_OPAQUE | RAY_MASK_ALPHA, (ray_flag & RAY_FLAG_TERMINATE_ON_FIRST_HIT) != 0u);
    if h.t < 0.0 {
        return RayIntersection(RAY_QUERY_INTERSECTION_NONE, 0.0, 0u, 0u, vec2(0.0));
    }
    return RayIntersection(RAY_QUERY_INTERSECTION_TRIANGLE, h.t, h.rec, h.prim, h.uv);
}

@if(SCENE_SOFT) fn trace_ray_previous_frame(ray_origin: vec3<f32>, ray_direction: vec3<f32>, ray_t_min: f32, ray_t_max: f32, ray_flag: u32) -> RayIntersection {
    return trace_ray(ray_origin, ray_direction, ray_t_min, ray_t_max, ray_flag);
}
