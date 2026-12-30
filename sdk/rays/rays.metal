#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

uint3 asks_chip(raytracing::instance_acceleration_structure world, float3 o, float3 d, float far, bool any, uint which, thread float2* uv) {
  raytracing::intersector<raytracing::triangle_data, raytracing::instancing> i;
  i.assume_geometry_type(raytracing::geometry_type::triangle); i.force_opacity(raytracing::forced_opacity::opaque);
  i.accept_any_intersection(any);
  auto h = i.intersect(raytracing::ray(o, d, 0, far), world, which);
  if (h.type == raytracing::intersection_type::none) return uint3(0, 0xffffffffu, 0);
  *uv = h.triangle_barycentric_coord;
  return uint3(as_type<uint>(h.distance), h.instance_id, h.primitive_id);
}
uint2 f32tof16_0(float2 value_0)
{
    thread uint2 result_0;
    result_0.x = (uint(as_type<ushort>((half)((value_0[int(0)])))));
    result_0.y = (uint(as_type<ushort>((half)((value_0[int(1)])))));
    return result_0;
}

uint4 f32tof16_1(float4 value_1)
{
    thread uint4 result_1;
    result_1.x = (uint(as_type<ushort>((half)((value_1[int(0)])))));
    result_1.y = (uint(as_type<ushort>((half)((value_1[int(1)])))));
    result_1.z = (uint(as_type<ushort>((half)((value_1[int(2)])))));
    result_1.w = (uint(as_type<ushort>((half)((value_1[int(3)])))));
    return result_1;
}

uint pcg_0(uint v_0)
{
    uint s_0 = v_0 * 747796405U + 2891336453U;
    uint w_0 = ((s_0 >> ((s_0 >> 28U) + 4U)) ^ s_0) * 277803737U;
    return (w_0 >> 22U) ^ w_0;
}

struct Seen_0
{
    float3 light_0;
    float3 ink_0;
    float3 n_0;
    float far_0;
    uint thing_0;
    float2 moved_0;
    bool straight_0;
};

Seen_0 Seen_x24init_0(float3 light_1, float3 ink_1, float3 n_1, float far_1, uint thing_1, float2 moved_1, bool straight_1)
{
    thread Seen_0 _S1;
    (&_S1)->light_0 = light_1;
    (&_S1)->ink_0 = ink_1;
    (&_S1)->n_0 = n_1;
    (&_S1)->far_0 = far_1;
    (&_S1)->thing_0 = thing_1;
    (&_S1)->moved_0 = moved_1;
    (&_S1)->straight_0 = straight_1;
    return _S1;
}

struct Eye_0
{
    float4 x_0;
    float4 y_0;
    float4 z_0;
    float4 p_0;
};

struct Job_0
{
    Eye_0 now_0;
    Eye_0 was_0;
    float4 sky_0;
    float4 ground_0;
    float4 up_0;
    uint w_1;
    uint h_0;
    uint paths_0;
    uint seed_0;
    uint lamps_0;
    uint bounces_0;
    uint step_0;
    uint first_0;
};

struct _Array_natural_vectorx3Cfloatx2C4x3E3_0
{
    array<packed_float4, int(3)> data_0;
};

struct Thing_natural_0
{
    _Array_natural_vectorx3Cfloatx2C4x3E3_0 r_0;
    _Array_natural_vectorx3Cfloatx2C4x3E3_0 was_1;
    packed_uint4 of_0;
};

struct Lamp_natural_0
{
    packed_float4 at_0;
    packed_float4 x_1;
    packed_float4 y_1;
    packed_float4 to_0;
    packed_float4 gives_0;
};

struct Point_natural_0
{
    packed_float4 p_1;
    packed_float4 n_2;
};

struct Stuff_natural_0
{
    packed_float4 ink_2;
    packed_float4 kind_0;
    packed_float4 glow_0;
    packed_float4 takes_0;
    packed_float4 maps_0;
};

struct Dot_natural_0
{
    packed_uint2 light_2;
    uint facing_0;
    float far_2;
    uint moved_2;
    uint thing_2;
    uint ink_3;
    float luck_0;
};

struct KernelContext_0
{
    Job_0 constant* job_0;
    metal::raytracing::acceleration_structure<metal::raytracing::instancing> world_0;
    const Thing_natural_0 device* things_0;
    const Lamp_natural_0 device* lamps_1;
    const packed_uint4 device* triangles_0;
    const Point_natural_0 device* points_0;
    const Stuff_natural_0 device* stuffs_0;
    const uint device* pictures_0;
    Dot_natural_0 device* dots_0;
    uint dice_0;
    array<float4, int(64)> threadgroup* sums_0;
};

float chance_0(KernelContext_0 thread* kernelContext_0)
{
    uint _S2 = pcg_0(kernelContext_0->dice_0);
    kernelContext_0->dice_0 = _S2;
    return float(_S2 >> 8U) / 1.6777216e+07f;
}

struct From_0
{
    float3 p_2;
    float3 n_3;
    float whole_0;
    float was_2;
};

From_0 From_x24init_0(float3 p_3, float3 n_4, float whole_1, float was_3)
{
    thread From_0 _S3;
    (&_S3)->p_2 = p_3;
    (&_S3)->n_3 = n_4;
    (&_S3)->whole_0 = whole_1;
    (&_S3)->was_2 = was_3;
    return _S3;
}

struct Hit_0
{
    float t_0;
    uint thing_3;
    uint triangle_0;
    float2 uv_0;
};

Hit_0 Hit_x24init_0(float t_1, uint thing_4, uint triangle_1, float2 uv_1)
{
    thread Hit_0 _S4;
    (&_S4)->t_0 = t_1;
    (&_S4)->thing_3 = thing_4;
    (&_S4)->triangle_0 = triangle_1;
    (&_S4)->uv_0 = uv_1;
    return _S4;
}

bool meets_0(float3 o_0, float3 d_0, float far_3, bool any_0, uint which_0, Hit_0 thread* h_1, KernelContext_0 thread* kernelContext_1)
{
    *h_1 = Hit_x24init_0(0.0f, 0U, 0U, float2(0.0f) );
    uint3 k_0 = asks_chip(kernelContext_1->world_0, o_0, d_0, far_3, any_0, which_0, &h_1->uv_0);
    uint _S5 = k_0.y;
    if(_S5 == 4294967295U)
    {
        return false;
    }
    h_1->t_0 = (as_type<float>((k_0.x)));
    h_1->thing_3 = _S5;
    h_1->triangle_0 = k_0.z + (uint4((kernelContext_1->things_0+_S5)->of_0) ).x;
    return true;
}

float bright_0(float3 c_0)
{
    return dot(c_0, float3(0.30000001192092896f, 0.60000002384185791f, 0.10000000149011612f));
}

float reach_0(const Lamp_natural_0 thread* e_0, float far_4, float c_1)
{
    float4 _S6 = float4(e_0->x_1) ;
    float k_1 = pow(max(far_4, 0.0099999997764825821f), - _S6.x);
    float _S7 = _S6.y;
    float k_2;
    if(_S7 > 0.0f)
    {
        float z_1 = saturate(1.0f - pow(far_4 / _S7, 4.0f));
        k_2 = k_1 * (z_1 * z_1);
    }
    else
    {
        k_2 = k_1;
    }
    if(((float4(e_0->at_0) ).w) == 3.0f)
    {
        float4 _S8 = float4(e_0->y_1) ;
        k_2 = k_2 * smoothstep(_S8.x, _S8.y, c_1);
    }
    return k_2;
}

float asked_0(const Lamp_natural_0 thread* e_1, float3 p_4, float3 n_5)
{
    float much_0 = bright_0((float4(e_1->gives_0) ).xyz);
    float4 _S9 = float4(e_1->at_0) ;
    float _S10 = _S9.w;
    if(_S10 == 2.0f)
    {
        return much_0 * saturate(0.019999999552965164f - dot(n_5, (float4(e_1->to_0) ).xyz));
    }
    float3 v_1 = _S9.xyz - p_4;
    float far_5 = length(v_1);
    bool _S11;
    if(_S10 == 1.0f)
    {
        _S11 = true;
    }
    else
    {
        _S11 = _S10 == 3.0f;
    }
    if(_S11)
    {
        float _S12 = reach_0(e_1, far_5, - dot(v_1, (float4(e_1->to_0) ).xyz) / far_5);
        return much_0 * _S12 * saturate(dot(v_1, n_5) / far_5);
    }
    float4 _S13 = float4(e_1->x_1) ;
    float3 _S14 = _S13.xyz;
    float xx_0 = dot(_S14, _S14);
    float3 _S15 = (float4(e_1->y_1) ).xyz;
    float yy_0 = dot(_S15, _S15);
    float wide_0 = sqrt(xx_0 + yy_0);
    float over_0 = - dot(v_1, (float4(e_1->to_0) ).xyz);
    if(over_0 <= 0.0f)
    {
        return 0.0f;
    }
    float near_0 = length(v_1 + (_S14 * float3(clamp(- dot(v_1, _S14) / xx_0, -1.0f, 1.0f))  + _S15 * float3(clamp(- dot(v_1, _S15) / yy_0, -1.0f, 1.0f)) ));
    float all_0 = _S13.w * over_0;
    return much_0 * all_0 / (near_0 * near_0 * near_0 + all_0) * saturate((dot(v_1, n_5) + wide_0) / (far_5 + wide_0));
}

float upon_0(const From_0 thread* b_0, const Lamp_natural_0 thread* l_0, float3 at_1)
{
    float _S16 = b_0->was_2;
    bool _S17;
    if((b_0->was_2) >= 1.0e+06f)
    {
        _S17 = true;
    }
    else
    {
        _S17 = (b_0->whole_0) <= 0.0f;
    }
    if(_S17)
    {
        return 1.0f;
    }
    float3 v_2 = at_1 - b_0->p_2;
    float far_6 = length(v_2);
    float _S18 = far_6 * far_6 / (max(abs(dot(v_2 / float3(far_6) , (float4(l_0->to_0) ).xyz)), 9.99999997475242708e-07f) * (float4(l_0->x_1) ).w);
    float _S19 = asked_0(l_0, b_0->p_2, b_0->n_3);
    float p_5 = _S18 * _S19 / b_0->whole_0;
    float _S20 = _S16 * _S16;
    return _S20 / (_S20 + p_5 * p_5);
}

float3 lamp_0(float3 o_1, float3 d_1, float far_7, const From_0 thread* b_1, KernelContext_0 thread* kernelContext_2)
{
    float3 _S21 = float3(int3(int(0)) );
    uint i_0 = 0U;
    float3 got_0 = _S21;
    for(;;)
    {
        if(i_0 < (kernelContext_2->job_0->lamps_0))
        {
        }
        else
        {
            break;
        }
        thread Lamp_natural_0 _S22 = kernelContext_2->lamps_1[i_0];
        float4 _S23 = float4((&_S22)->at_0) ;
        if((_S23.w) != 0.0f)
        {
            i_0 = i_0 + 1U;
            continue;
        }
        float3 _S24 = (float4((&_S22)->to_0) ).xyz;
        float c_2 = - dot(d_1, _S24);
        if(c_2 <= 0.0f)
        {
            i_0 = i_0 + 1U;
            continue;
        }
        float3 _S25 = _S23.xyz;
        float t_2 = dot(o_1 - _S25, _S24) / c_2;
        bool _S26;
        if(t_2 <= 0.0f)
        {
            _S26 = true;
        }
        else
        {
            _S26 = t_2 >= far_7;
        }
        if(_S26)
        {
            i_0 = i_0 + 1U;
            continue;
        }
        float3 _S27 = o_1 + d_1 * float3(t_2) ;
        float3 q_0 = _S27 - _S25;
        float3 _S28 = (float4((&_S22)->x_1) ).xyz;
        bool _S29;
        if((abs(dot(q_0, _S28))) > (dot(_S28, _S28)))
        {
            _S29 = true;
        }
        else
        {
            float3 _S30 = (float4((&_S22)->y_1) ).xyz;
            _S29 = (abs(dot(q_0, _S30))) > (dot(_S30, _S30));
        }
        if(_S29)
        {
            i_0 = i_0 + 1U;
            continue;
        }
        float3 _S31 = (float4((&_S22)->gives_0) ).xyz;
        float _S32 = upon_0(b_1, &_S22, _S27);
        got_0 = got_0 + _S31 * float3(_S32) ;
        i_0 = i_0 + 1U;
    }
    return got_0;
}

float3 sky_1(float3 d_2, KernelContext_0 thread* kernelContext_3)
{
    return mix(kernelContext_3->job_0->ground_0.xyz, kernelContext_3->job_0->sky_0.xyz, float3((dot(d_2, kernelContext_3->job_0->up_0.xyz) * 0.5f + 0.5f)) );
}

float4 picture_0(int which_1, float2 uv_2, KernelContext_0 thread* kernelContext_4)
{
    uint k_3 = uint(which_1) * 8U;
    uint _S33 = kernelContext_4->pictures_0[k_3];
    uint w_2 = kernelContext_4->pictures_0[k_3 + 1U];
    uint h_2 = kernelContext_4->pictures_0[k_3 + 2U];
    uint how_0 = kernelContext_4->pictures_0[k_3 + 3U];
    float2 _S34 = uv_2 * float2((as_type<float>((kernelContext_4->pictures_0[k_3 + 4U]))), (as_type<float>((kernelContext_4->pictures_0[k_3 + 5U])))) + float2((as_type<float>((kernelContext_4->pictures_0[k_3 + 6U]))), (as_type<float>((kernelContext_4->pictures_0[k_3 + 7U]))));
    bool _S35 = (how_0 & 2U) != 0U;
    float2 f_0;
    if(_S35)
    {
        f_0 = saturate(_S34);
    }
    else
    {
        f_0 = _S34 - floor(_S34);
    }
    float2 p_6 = f_0 * float2(float(w_2), float(h_2)) - float2(0.5f) ;
    float2 _S36 = floor(p_6);
    float2 f_1 = p_6 - _S36;
    int2 _S37 = int2(_S36);
    if((how_0 & 8U) != 0U)
    {
        f_0 = round(f_1);
    }
    else
    {
        f_0 = f_1;
    }
    float4 _S38 = float4(int4(int(0)) );
    int i_1 = int(0);
    float4 all_1 = _S38;
    for(;;)
    {
        if(i_1 < int(4))
        {
        }
        else
        {
            break;
        }
        int _S39 = i_1 & int(1);
        int _S40 = i_1 >> 1U;
        int2 r_1 = _S37 + int2(_S39, _S40);
        int2 size_0 = int2(int(w_2), int(h_2));
        int2 r_2;
        if(_S35)
        {
            r_2 = clamp(r_1, int2(int(0)) , size_0 - int2(int(1)) );
        }
        else
        {
            int2 _S41 = (r_1 + size_0) % size_0;
            r_2 = _S41;
        }
        uint c_3 = kernelContext_4->pictures_0[_S33 + uint(r_2.y) * w_2 + uint(r_2.x)];
        thread float4 one_0 = float4(float(c_3 & 255U), float((c_3 >> 8U) & 255U), float((c_3 >> 16U) & 255U), float(c_3 >> 24U)) / float4(255.0f) ;
        if((how_0 & 4U) != 0U)
        {
            one_0.w = 1.0f;
        }
        if((how_0 & 1U) != 0U)
        {
            one_0.xyz = select(pow((one_0.xyz + float3(0.054999999701976776f) ) / float3(1.0549999475479126f) , float3(2.4000000953674316f) ), one_0.xyz / float3(12.920000076293945f) , (one_0.xyz) <= (float3(0.040449999272823334f) ));
        }
        float4 _S42 = one_0;
        float _S43;
        if(_S39 != int(0))
        {
            _S43 = f_0.x;
        }
        else
        {
            _S43 = 1.0f - f_0.x;
        }
        float4 _S44 = _S42 * float4(_S43) ;
        float _S45;
        if(_S40 != int(0))
        {
            _S45 = f_0.y;
        }
        else
        {
            _S45 = 1.0f - f_0.y;
        }
        float4 all_2 = all_1 + _S44 * float4(_S45) ;
        i_1 = i_1 + int(1);
        all_1 = all_2;
    }
    return all_1;
}

struct Place_0
{
    float3 p_7;
    float3 flat_0;
    float3 n_6;
    float3 ink_4;
    float3 glow_1;
    float3 takes_1;
    float rough_0;
    float metal_0;
    float through_0;
    float bends_0;
    float opacity_0;
    bool out_0;
    bool unlit_0;
};

float3 turned_0(uint _S46, float3 _S47, KernelContext_0 thread* kernelContext_5)
{
    float4 _S48 = float4((&(kernelContext_5->things_0+_S46)->r_0)->data_0[int(0)]) ;
    float4 _S49 = float4((&(kernelContext_5->things_0+_S46)->r_0)->data_0[int(1)]) ;
    float4 _S50 = float4((&(kernelContext_5->things_0+_S46)->r_0)->data_0[int(2)]) ;
    float3 a_0 = float3(_S48.x, _S49.x, _S50.x);
    float3 b_2 = float3(_S48.y, _S49.y, _S50.y);
    float3 c_4 = float3(_S48.z, _S49.z, _S50.z);
    float3 _S51 = cross(b_2, c_4);
    float3 m_0 = _S51 * float3(_S47.x)  + cross(c_4, a_0) * float3(_S47.y)  + cross(a_0, b_2) * float3(_S47.z) ;
    float3 _S52;
    if((dot(a_0, _S51)) < 0.0f)
    {
        _S52 = - m_0;
    }
    else
    {
        _S52 = m_0;
    }
    return _S52;
}

Place_0 place_0(const Hit_0 thread* h_3, float3 o_2, float3 d_3, KernelContext_0 thread* kernelContext_6)
{
    uint _S53 = h_3->thing_3;
    const Thing_natural_0 device* _S54 = kernelContext_6->things_0+h_3->thing_3;
    uint4 _S55 = uint4(*(kernelContext_6->triangles_0+h_3->triangle_0)) ;
    Point_natural_0 a_1 = kernelContext_6->points_0[_S55.x];
    Point_natural_0 b_3 = kernelContext_6->points_0[_S55.y];
    Point_natural_0 c_5 = kernelContext_6->points_0[_S55.z];
    float3 w_3 = float3(1.0f - h_3->uv_0.x - h_3->uv_0.y, h_3->uv_0);
    thread Place_0 x_2;
    (&x_2)->p_7 = o_2 + d_3 * float3(h_3->t_0) ;
    float4 _S56 = float4(b_3.p_1) ;
    float4 _S57 = float4(a_1.p_1) ;
    float3 _S58 = _S57.xyz;
    float3 _S59 = _S56.xyz - _S58;
    float4 _S60 = float4(c_5.p_1) ;
    float3 _S61 = _S60.xyz - _S58;
    float3 _S62 = turned_0(h_3->thing_3, cross(_S59, _S61), kernelContext_6);
    (&x_2)->flat_0 = normalize(_S62);
    float4 _S63 = float4(a_1.n_2) ;
    float _S64 = w_3.x;
    float4 _S65 = float4(b_3.n_2) ;
    float _S66 = w_3.y;
    float4 _S67 = float4(c_5.n_2) ;
    float _S68 = w_3.z;
    float3 _S69 = turned_0(_S53, _S63.xyz * float3(_S64)  + _S65.xyz * float3(_S66)  + _S67.xyz * float3(_S68) , kernelContext_6);
    (&x_2)->n_6 = normalize(_S69);
    float2 _S70 = float2(_S57.w, _S63.w);
    float2 _S71 = float2(_S56.w, _S65.w);
    float2 _S72 = float2(_S60.w, _S67.w);
    float2 uv_3 = _S70 * float2(_S64)  + _S71 * float2(_S66)  + _S72 * float2(_S68) ;
    Stuff_natural_0 m_1 = kernelContext_6->stuffs_0[(uint4(_S54->of_0) ).z + _S55.w];
    float4 _S73 = float4(m_1.ink_2) ;
    (&x_2)->ink_4 = _S73.xyz;
    (&x_2)->rough_0 = _S73.w;
    float4 _S74 = float4(m_1.kind_0) ;
    (&x_2)->metal_0 = _S74.x;
    (&x_2)->through_0 = _S74.y;
    (&x_2)->bends_0 = _S74.z;
    (&x_2)->opacity_0 = _S74.w;
    float4 _S75 = float4(m_1.glow_0) ;
    (&x_2)->glow_1 = _S75.xyz;
    (&x_2)->unlit_0 = (_S75.w) > 0.0f;
    float4 _S76 = float4(m_1.takes_0) ;
    (&x_2)->takes_1 = _S76.xyz;
    float4 _S77 = float4(m_1.maps_0) ;
    float _S78 = _S77.x;
    if(_S78 >= 0.0f)
    {
        float4 _S79 = picture_0(int(_S78), uv_3, kernelContext_6);
        (&x_2)->ink_4 = (&x_2)->ink_4 * _S79.xyz;
        (&x_2)->opacity_0 = (&x_2)->opacity_0 * _S79.w;
    }
    float _S80 = _S77.y;
    if(_S80 >= 0.0f)
    {
        float4 _S81 = picture_0(int(_S80), uv_3, kernelContext_6);
        (&x_2)->rough_0 = (&x_2)->rough_0 * _S81.y;
        (&x_2)->metal_0 = (&x_2)->metal_0 * _S81.z;
    }
    float _S82 = _S77.w;
    if(_S82 >= 0.0f)
    {
        float4 _S83 = picture_0(int(_S82), uv_3, kernelContext_6);
        (&x_2)->glow_1 = (&x_2)->glow_1 * _S83.xyz;
    }
    float _S84 = _S77.z;
    if(_S84 >= 0.0f)
    {
        float2 g_0 = _S71 - _S70;
        float2 k_4 = _S72 - _S70;
        float _S85 = k_4.y;
        float _S86 = g_0.y;
        float det_0 = g_0.x * _S85 - k_4.x * _S86;
        if((abs(det_0)) > 9.999999960041972e-13f)
        {
            float3 u_0 = (_S59 * float3(_S85)  - _S61 * float3(_S86) ) / float3(det_0) ;
            float3 u_1 = float3(dot((float4((&_S54->r_0)->data_0[int(0)]) ).xyz, u_0), dot((float4((&_S54->r_0)->data_0[int(1)]) ).xyz, u_0), dot((float4((&_S54->r_0)->data_0[int(2)]) ).xyz, u_0));
            float3 u_2 = normalize(u_1 - (&x_2)->n_6 * float3(dot(u_1, (&x_2)->n_6)) );
            float3 _S87 = cross((&x_2)->n_6, u_2);
            float _S88;
            if(det_0 < 0.0f)
            {
                _S88 = -1.0f;
            }
            else
            {
                _S88 = 1.0f;
            }
            float3 v_3 = _S87 * float3(_S88) ;
            float4 _S89 = picture_0(int(_S84), uv_3, kernelContext_6);
            float3 q_1 = _S89.xyz * float3(2.0f)  - float3(1.0f) ;
            (&x_2)->n_6 = normalize(u_2 * float3(q_1.x)  + v_3 * float3(q_1.y)  + (&x_2)->n_6 * float3(q_1.z) );
        }
    }
    bool _S90 = (dot((&x_2)->flat_0, d_3)) > 0.0f;
    (&x_2)->out_0 = _S90;
    if(_S90)
    {
        (&x_2)->flat_0 = - (&x_2)->flat_0;
        (&x_2)->n_6 = - (&x_2)->n_6;
        bool _S91;
        if((_S76.w) == 0.0f)
        {
            _S91 = ((&x_2)->through_0) == 0.0f;
        }
        else
        {
            _S91 = false;
        }
        if(_S91)
        {
            (&x_2)->opacity_0 = 0.0f;
        }
    }
    float k_5 = dot((&x_2)->n_6, - d_3);
    if(k_5 < 0.0010000000474974513f)
    {
        (&x_2)->n_6 = normalize((&x_2)->n_6 - d_3 * float3((0.0010000000474974513f - k_5)) );
    }
    (&x_2)->rough_0 = clamp((&x_2)->rough_0, 0.029999999329447746f, 1.0f);
    return x_2;
}

float2 seen_0(const Eye_0 constant* c_6, float3 p_8)
{
    float3 v_4 = p_8 - c_6->p_0.xyz;
    float z_2 = - dot(v_4, c_6->z_0.xyz);
    return float2(dot(v_4, c_6->x_0.xyz) / (z_2 * c_6->x_0.w), - dot(v_4, c_6->y_0.xyz) / (z_2 * c_6->y_0.w));
}

void across_0(float3 n_7, float3 thread* a_2, float3 thread* b_4)
{
    float _S92 = n_7.z;
    float s_1;
    if(_S92 >= 0.0f)
    {
        s_1 = 1.0f;
    }
    else
    {
        s_1 = -1.0f;
    }
    float k_6 = -1.0f / (s_1 + _S92);
    float _S93 = n_7.x;
    float _S94 = n_7.y;
    float m_2 = _S93 * _S94 * k_6;
    *a_2 = float3(1.0f + s_1 * _S93 * _S93 * k_6, s_1 * m_2, - s_1 * _S93);
    *b_4 = float3(m_2, s_1 + _S94 * _S94 * k_6, - _S94);
    return;
}

float3 facet_0(float3 n_8, float a_3, float3 v_5, KernelContext_0 thread* kernelContext_7)
{
    thread float3 t_3;
    thread float3 b_5;
    across_0(n_8, &t_3, &b_5);
    float3 w_4 = normalize(float3(a_3 * dot(v_5, t_3), a_3 * dot(v_5, b_5), dot(v_5, n_8)));
    float _S95 = chance_0(kernelContext_7);
    float turn_0 = _S95 * 2.0f * 3.1415927410125732f;
    float _S96 = chance_0(kernelContext_7);
    float _S97 = w_4.z;
    float z_3 = (1.0f - _S96) * (1.0f + _S97) - _S97;
    float r_3 = sqrt(saturate(1.0f - z_3 * z_3));
    float3 c_7 = float3(r_3 * cos(turn_0), r_3 * sin(turn_0), z_3) + w_4;
    float3 h_4 = normalize(float3(a_3 * c_7.x, a_3 * c_7.y, max(9.99999997475242708e-07f, c_7.z)));
    return normalize(t_3 * float3(h_4.x)  + b_5 * float3(h_4.y)  + n_8 * float3(h_4.z) );
}

float spread_0(float nh_0, float a_4)
{
    float a2_0 = a_4 * a_4;
    float x_3 = nh_0 * nh_0 * (a2_0 - 1.0f) + 1.0f;
    return a2_0 / max(3.1415927410125732f * x_3 * x_3, 9.999999960041972e-13f);
}

float hidden_0(float nv_0, float a_5)
{
    float _S98 = a_5 * a_5;
    return 2.0f * nv_0 / max(nv_0 + sqrt(_S98 + (1.0f - _S98) * nv_0 * nv_0), 9.99999971718068537e-10f);
}

float3 shine_0(const Place_0 thread* x_4)
{
    return mix(float3(0.039999999105930328f) , x_4->ink_4, float3(x_4->metal_0) );
}

float3 edge_0(float3 f0_0, float c_8)
{
    return f0_0 + (float3(1.0f)  - f0_0) * float3(pow(saturate(1.0f - c_8), 5.0f)) ;
}

float shiny_0(const Place_0 thread* x_5, float3 v_6)
{
    float3 _S99 = shine_0(x_5);
    float3 _S100 = float3(0.33000001311302185f) ;
    float a_6 = dot(edge_0(_S99, dot(x_5->n_6, v_6)), _S100);
    return clamp(a_6 / max(a_6 + dot(x_5->ink_4 * float3((1.0f - x_5->metal_0)) , _S100), 9.9999997473787516e-05f), 0.15000000596046448f, 1.0f);
}

float4 sends_0(const Place_0 thread* x_6, float3 v_7, float3 l_1)
{
    float3 _S101 = x_6->n_6;
    float nl_0 = dot(x_6->n_6, l_1);
    float nv_1 = dot(x_6->n_6, v_7);
    bool _S102;
    if(nl_0 <= 0.0f)
    {
        _S102 = true;
    }
    else
    {
        _S102 = nv_1 <= 0.0f;
    }
    if(_S102)
    {
        _S102 = true;
    }
    else
    {
        _S102 = (dot(x_6->flat_0, l_1)) <= 0.0f;
    }
    if(_S102)
    {
        return float4(int4(int(0)) );
    }
    float a_7 = x_6->rough_0 * x_6->rough_0;
    float3 h_5 = normalize(v_7 + l_1);
    float d_4 = spread_0(saturate(dot(_S101, h_5)), a_7);
    float g_1 = hidden_0(nv_1, a_7);
    float _S103 = shiny_0(x_6, v_7);
    float3 _S104 = shine_0(x_6);
    float3 f_2 = edge_0(_S104, dot(v_7, h_5));
    float _S105 = 4.0f * nv_1;
    return float4(f_2 * float3((d_4 * g_1 * hidden_0(nl_0, a_7) / _S105))  + (float3(1.0f)  - f_2) * x_6->ink_4 * float3((1.0f - x_6->metal_0))  * float3(nl_0)  / float3(3.1415927410125732f) , _S103 * d_4 * g_1 / _S105 + (1.0f - _S103) * nl_0 / 3.1415927410125732f);
}

float3 passes_0(float3 o_3, float3 d_5, float far_8, KernelContext_0 thread* kernelContext_8)
{
    thread Hit_0 h_6;
    bool _S106 = meets_0(o_3, d_5, far_8, true, 1U, &h_6, kernelContext_8);
    if(_S106)
    {
        return float3(int3(int(0)) );
    }
    if((kernelContext_8->job_0->ground_0.w) == 0.0f)
    {
        return float3(int3(int(1)) );
    }
    float3 _S107 = float3(int3(int(1)) );
    float3 _S108 = o_3;
    int i_2 = int(0);
    float _S109 = far_8;
    float3 left_0 = _S107;
    for(;;)
    {
        if(i_2 < int(12))
        {
        }
        else
        {
            break;
        }
        bool _S110 = meets_0(_S108, d_5, _S109, false, 2U, &h_6, kernelContext_8);
        if(!_S110)
        {
            return left_0;
        }
        thread Hit_0 _S111 = h_6;
        Place_0 _S112 = place_0(&_S111, _S108, d_5, kernelContext_8);
        float3 _S113 = float3(1.0f) ;
        float3 _S114;
        if(_S112.out_0)
        {
            _S114 = exp(- _S112.takes_1 * float3((&h_6)->t_0) );
        }
        else
        {
            _S114 = _S112.ink_4;
        }
        float3 left_1 = left_0 * mix(_S113, float3(_S112.through_0)  * _S114, float3(_S112.opacity_0) );
        if((max(left_1.x, max(left_1.y, left_1.z))) < 0.0010000000474974513f)
        {
            return float3(int3(int(0)) );
        }
        float _S115 = max(9.9999997473787516e-05f, (&h_6)->t_0 * 9.9999997473787516e-06f);
        float3 _S116 = _S112.p_7 + d_5 * float3(_S115) ;
        float _S117 = _S109 - ((&h_6)->t_0 + _S115);
        int _S118 = i_2 + int(1);
        _S108 = _S116;
        i_2 = _S118;
        _S109 = _S117;
        left_0 = left_1;
    }
    return float3(int3(int(0)) );
}

float3 lit_0(const Place_0 thread* x_7, float3 v_8, float3 from_0, float thread* whole_2, KernelContext_0 thread* kernelContext_9)
{
    bool _S119;
    *whole_2 = 0.0f;
    uint k_7 = 0U;
    float mine_0 = 0.0f;
    uint i_3 = 0U;
    for(;;)
    {
        if(i_3 < (kernelContext_9->job_0->lamps_0))
        {
        }
        else
        {
            break;
        }
        thread Lamp_natural_0 _S120 = kernelContext_9->lamps_1[i_3];
        float _S121 = asked_0(&_S120, from_0, x_7->n_6);
        *whole_2 = *whole_2 + _S121;
        if(_S121 > 0.0f)
        {
            float _S122 = chance_0(kernelContext_9);
            _S119 = (_S122 * *whole_2) < _S121;
        }
        else
        {
            _S119 = false;
        }
        if(_S119)
        {
            k_7 = i_3;
            mine_0 = _S121;
        }
        i_3 = i_3 + 1U;
    }
    if((*whole_2) <= 0.0f)
    {
        return float3(int3(int(0)) );
    }
    thread Lamp_natural_0 _S123 = kernelContext_9->lamps_1[k_7];
    float p_9 = mine_0 / *whole_2;
    float3 gives_1 = (float4((&_S123)->gives_0) ).xyz;
    float4 _S124 = float4((&_S123)->at_0) ;
    float _S125 = _S124.w;
    bool flat_1 = _S125 == 0.0f;
    float _S126 = chance_0(kernelContext_9);
    float r_4 = sqrt(_S126);
    float _S127 = chance_0(kernelContext_9);
    float turn_1 = _S127 * 2.0f * 3.1415927410125732f;
    float far_9;
    float p_10;
    float3 l_2;
    float3 gives_2;
    if(_S125 == 2.0f)
    {
        float3 _S128 = (float4((&_S123)->to_0) ).xyz;
        thread float3 a_8;
        thread float3 b_6;
        across_0(_S128, &a_8, &b_6);
        float3 _S129 = normalize(- _S128 + (a_8 * float3(cos(turn_1))  + b_6 * float3(sin(turn_1)) ) * float3(r_4)  * float3((float4((&_S123)->x_1) ).w) );
        far_9 = 1.0e+09f;
        l_2 = _S129;
        gives_2 = gives_1;
        p_10 = p_9;
    }
    else
    {
        float3 at_2 = _S124.xyz;
        if(flat_1)
        {
            float3 _S130 = (float4((&_S123)->x_1) ).xyz;
            float _S131 = chance_0(kernelContext_9);
            float3 _S132 = _S130 * float3((2.0f * _S131 - 1.0f)) ;
            float3 _S133 = (float4((&_S123)->y_1) ).xyz;
            float _S134 = chance_0(kernelContext_9);
            l_2 = at_2 + (_S132 + _S133 * float3((2.0f * _S134 - 1.0f)) );
        }
        else
        {
            l_2 = at_2;
        }
        float3 l_3 = l_2 - from_0;
        float far_10 = length(l_3);
        float3 l_4 = l_3 / float3(far_10) ;
        float c_9 = - dot(l_4, (float4((&_S123)->to_0) ).xyz);
        if(flat_1)
        {
            if(c_9 <= 0.0f)
            {
                return float3(int3(int(0)) );
            }
            float p_11 = p_9 * (far_10 * far_10 / (c_9 * (float4((&_S123)->x_1) ).w));
            gives_2 = gives_1;
            far_9 = p_11;
        }
        else
        {
            float _S135 = reach_0(&_S123, far_10, c_9);
            gives_2 = gives_1 * float3(_S135) ;
            far_9 = p_9;
        }
        float _S136 = far_9;
        far_9 = far_10;
        l_2 = l_4;
        p_10 = _S136;
    }
    float4 _S137 = sends_0(x_7, v_8, l_2);
    float3 _S138 = _S137.xyz;
    if(all(_S138 <= (float3(9.99999993922529029e-09f) )))
    {
        _S119 = true;
    }
    else
    {
        _S119 = all(gives_2 <= (float3(0.0f) ));
    }
    if(_S119)
    {
        return float3(int3(int(0)) );
    }
    float part_0;
    if(flat_1)
    {
        float _S139 = _S137.w;
        part_0 = p_10 / (p_10 * p_10 + _S139 * _S139);
    }
    else
    {
        part_0 = 1.0f / p_10;
    }
    float3 _S140 = _S138 * gives_2 * float3(part_0) ;
    float3 _S141 = passes_0(from_0, l_2, far_9 * 0.99989998340606689f, kernelContext_9);
    return _S140 * _S141;
}

float3 bounce_0(const Place_0 thread* x_8, float3 v_9, KernelContext_0 thread* kernelContext_10)
{
    float _S142 = chance_0(kernelContext_10);
    float _S143 = shiny_0(x_8, v_9);
    if(_S142 < _S143)
    {
        float3 _S144 = - v_9;
        float3 _S145 = facet_0(x_8->n_6, x_8->rough_0 * x_8->rough_0, v_9, kernelContext_10);
        return reflect(_S144, _S145);
    }
    float3 _S146 = x_8->n_6;
    thread float3 t_4;
    thread float3 b_7;
    across_0(x_8->n_6, &t_4, &b_7);
    float _S147 = chance_0(kernelContext_10);
    float _S148 = chance_0(kernelContext_10);
    float turn_2 = _S148 * 2.0f * 3.1415927410125732f;
    float r_5 = sqrt(_S147);
    return normalize(t_4 * float3((r_5 * cos(turn_2)))  + b_7 * float3((r_5 * sin(turn_2)))  + _S146 * float3(sqrt(1.0f - _S147)) );
}

Seen_0 path_0(float3 o_4, float3 d_6, float2 turn_3, KernelContext_0 thread* kernelContext_11)
{
    float3 _S149 = float3(0.0f) ;
    thread Seen_0 s_2 = Seen_x24init_0(_S149, _S149, _S149, 0.0f, 0U, float2(0.0f) , false);
    float3 _S150 = float3(int3(int(1)) );
    (&s_2)->ink_0 = _S150;
    (&s_2)->thing_0 = 4294967295U;
    (&s_2)->n_0 = - d_6;
    float3 _S151 = float3(int3(int(0)) );
    thread From_0 b_8 = From_x24init_0(_S149, _S149, 0.0f, 0.0f);
    (&b_8)->was_2 = -1.0f;
    bool _S152 = (kernelContext_11->job_0->paths_0) > 1U;
    float3 _S153 = o_4;
    float3 _S154 = d_6;
    bool sent_0 = false;
    bool looked_0 = false;
    bool clear_0 = _S152;
    uint i_4 = 0U;
    uint turns_0 = 0U;
    float3 left_2 = _S150;
    float3 light_3 = _S151;
    for(;;)
    {
        bool _S155;
        if(i_4 < (kernelContext_11->job_0->bounces_0 + 24U))
        {
            _S155 = turns_0 < (kernelContext_11->job_0->bounces_0);
        }
        else
        {
            _S155 = false;
        }
        if(_S155)
        {
        }
        else
        {
            break;
        }
        thread Hit_0 h_7;
        bool _S156 = meets_0(_S153, _S154, 1.0e+09f, false, 3U, &h_7, kernelContext_11);
        float3 light_4;
        float k_8;
        if(((&b_8)->was_2) > 0.0f)
        {
            if(_S156)
            {
                k_8 = (&h_7)->t_0;
            }
            else
            {
                k_8 = 1.0e+09f;
            }
            thread From_0 _S157 = b_8;
            float3 _S158 = lamp_0(_S153, _S154, k_8, &_S157, kernelContext_11);
            light_4 = light_3 + left_2 * _S158;
        }
        else
        {
            light_4 = light_3;
        }
        if(!_S156)
        {
            if((&s_2)->straight_0)
            {
                sent_0 = true;
            }
            else
            {
                sent_0 = !sent_0;
            }
            (&s_2)->straight_0 = sent_0;
            if(looked_0)
            {
                float3 _S159 = sky_1(_S154, kernelContext_11);
                light_3 = light_4 + left_2 * _S159;
            }
            else
            {
                light_3 = light_4;
            }
            break;
        }
        thread Hit_0 _S160 = h_7;
        Place_0 _S161 = place_0(&_S160, _S153, _S154, kernelContext_11);
        float on_0 = max(9.9999997473787516e-05f, (&h_7)->t_0 * 9.9999997473787516e-06f) + 9.99999997475242708e-07f * length(_S161.p_7);
        bool _S162;
        if(((&s_2)->thing_0) == 4294967295U)
        {
            _S162 = (_S161.opacity_0) > 0.10000000149011612f;
        }
        else
        {
            _S162 = false;
        }
        if(_S162)
        {
            (&s_2)->far_0 = distance(_S161.p_7, (&kernelContext_11->job_0->now_0)->p_0.xyz);
            (&s_2)->n_0 = _S161.n_6;
            (&s_2)->thing_0 = (&h_7)->thing_3;
            uint4 _S163 = uint4(*(kernelContext_11->triangles_0+(&h_7)->triangle_0)) ;
            float3 w_5 = float3(1.0f - (&h_7)->uv_0.x - (&h_7)->uv_0.y, (&h_7)->uv_0);
            float4 p_12 = float4((float4(kernelContext_11->points_0[_S163.x].p_1) ).xyz * float3(w_5.x)  + (float4(kernelContext_11->points_0[_S163.y].p_1) ).xyz * float3(w_5.y)  + (float4(kernelContext_11->points_0[_S163.z].p_1) ).xyz * float3(w_5.z) , 1.0f);
            float2 _S164 = seen_0(&kernelContext_11->job_0->was_0, float3(dot(float4((&(kernelContext_11->things_0+(&h_7)->thing_3)->was_1)->data_0[int(0)]) , p_12), dot(float4((&(kernelContext_11->things_0+(&h_7)->thing_3)->was_1)->data_0[int(1)]) , p_12), dot(float4((&(kernelContext_11->things_0+(&h_7)->thing_3)->was_1)->data_0[int(2)]) , p_12)));
            float2 _S165 = seen_0(&kernelContext_11->job_0->now_0, _S161.p_7);
            (&s_2)->moved_0 = (_S164 - _S165) * float2(0.5f) ;
        }
        float _S166 = chance_0(kernelContext_11);
        float3 left_3;
        bool sent_1;
        if(_S166 >= (_S161.opacity_0))
        {
            _S153 = _S161.p_7 + _S154 * float3(on_0) ;
            sent_1 = sent_0;
            left_3 = left_2;
            light_3 = light_4;
            uint _S167 = i_4 + 1U;
            sent_0 = sent_1;
            i_4 = _S167;
            left_2 = left_3;
            continue;
        }
        bool _S168;
        if(looked_0)
        {
            _S168 = clear_0;
        }
        else
        {
            _S168 = false;
        }
        bool _S169;
        if(_S168)
        {
            _S169 = ((&s_2)->thing_0) != 4294967295U;
        }
        else
        {
            _S169 = false;
        }
        if(_S169)
        {
            (&s_2)->thing_0 = (&s_2)->thing_0 * 4099U + (&h_7)->thing_3 + 1U;
            (&s_2)->n_0 = _S161.n_6;
        }
        bool _S170;
        if(clear_0)
        {
            _S170 = (_S161.rough_0) < 0.10000000149011612f;
        }
        else
        {
            _S170 = false;
        }
        bool _S171;
        if(_S170)
        {
            if((_S161.through_0) > 0.5f)
            {
                _S171 = true;
            }
            else
            {
                _S171 = (_S161.metal_0) > 0.5f;
            }
        }
        else
        {
            _S171 = false;
        }
        bool clear_1;
        if(_S171)
        {
            clear_1 = !_S161.unlit_0;
        }
        else
        {
            clear_1 = false;
        }
        bool _S172;
        if((&s_2)->straight_0)
        {
            _S172 = true;
        }
        else
        {
            if(!clear_1)
            {
                _S172 = !sent_0;
            }
            else
            {
                _S172 = false;
            }
        }
        (&s_2)->straight_0 = _S172;
        float3 left_4;
        bool looked_1;
        if(!looked_0)
        {
            if(_S161.unlit_0)
            {
                looked_1 = true;
            }
            else
            {
                looked_1 = (_S161.through_0) > 0.0f;
            }
            if(looked_1)
            {
                left_4 = _S150;
            }
            else
            {
                left_4 = max(mix(_S161.ink_4, _S150, float3(0.039999999105930328f) ), float3(0.019999999552965164f) );
            }
            (&s_2)->ink_0 = left_4;
            looked_1 = true;
        }
        else
        {
            looked_1 = looked_0;
        }
        float3 light_5 = light_4 + left_2 * _S161.glow_1;
        if(_S161.unlit_0)
        {
            float3 light_6 = light_5 + left_2 * _S161.ink_4;
            looked_0 = looked_1;
            light_3 = light_6;
            break;
        }
        float3 v_10 = - _S154;
        bool _S173;
        if((_S161.through_0) > 0.0f)
        {
            float _S174 = chance_0(kernelContext_11);
            _S173 = _S174 < (_S161.through_0);
        }
        else
        {
            _S173 = false;
        }
        float3 n_9;
        float3 light_7;
        float3 left_5;
        uint turns_1;
        if(_S173)
        {
            if(_S161.out_0)
            {
                left_4 = left_2 * exp(- _S161.takes_1 * float3((&h_7)->t_0) );
            }
            else
            {
                left_4 = left_2;
            }
            if((_S161.rough_0) > 0.039999999105930328f)
            {
                float3 _S175 = facet_0(_S161.n_6, _S161.rough_0 * _S161.rough_0, v_10, kernelContext_11);
                n_9 = _S175;
            }
            else
            {
                n_9 = _S161.n_6;
            }
            if(_S161.out_0)
            {
                k_8 = _S161.bends_0;
            }
            else
            {
                k_8 = 1.0f / _S161.bends_0;
            }
            float _S176 = max(dot(n_9, v_10), 9.9999997473787516e-05f);
            float in2_0 = 1.0f - k_8 * k_8 * (1.0f - _S176 * _S176);
            float f_3;
            if(in2_0 > 0.0f)
            {
                float z_4 = sqrt(in2_0);
                float _S177 = k_8 * _S176;
                float a_9 = (_S177 - z_4) / (_S177 + z_4);
                float _S178 = k_8 * z_4;
                float b_9 = (_S176 - _S178) / (_S176 + _S178);
                f_3 = 0.5f * (a_9 * a_9 + b_9 * b_9);
            }
            else
            {
                f_3 = 1.0f;
            }
            bool _S179 = i_4 < 2U;
            float often_0;
            if(_S179)
            {
                often_0 = clamp(f_3, 0.25f, max(f_3, 0.75f));
            }
            else
            {
                often_0 = f_3;
            }
            float _S180;
            if(_S179)
            {
                _S180 = turn_3[i_4];
            }
            else
            {
                float _S181 = chance_0(kernelContext_11);
                _S180 = _S181;
            }
            if(_S180 < often_0)
            {
                float3 left_6 = left_4 * float3((f_3 / often_0)) ;
                if(sent_0)
                {
                    sent_1 = true;
                }
                else
                {
                    sent_1 = clear_1;
                }
                float3 _S182 = reflect(_S154, n_9);
                left_3 = _S161.p_7 + _S161.flat_0 * float3(on_0) ;
                light_7 = _S182;
                left_5 = left_6;
            }
            else
            {
                float3 left_7 = left_4 * float3(((1.0f - f_3) / (1.0f - often_0))) ;
                float3 _S183 = normalize(_S154 * float3(k_8)  + n_9 * float3((k_8 * _S176 - sqrt(in2_0))) );
                float3 _S184 = _S161.p_7 - _S161.flat_0 * float3(on_0) ;
                if(!_S161.out_0)
                {
                    left_3 = left_7 * _S161.ink_4;
                }
                else
                {
                    left_3 = left_7;
                }
                float3 _S185 = left_3;
                left_3 = _S184;
                light_7 = _S183;
                sent_1 = sent_0;
                left_5 = _S185;
            }
            (&b_8)->was_2 = 1.0e+06f;
            left_4 = left_3;
            n_9 = light_7;
            left_3 = left_5;
            turns_1 = turns_0;
            light_7 = light_5;
        }
        else
        {
            float3 _S186 = _S161.p_7 + _S161.flat_0 * float3(on_0) ;
            thread Place_0 _S187 = _S161;
            float3 _S188 = lit_0(&_S187, v_10, _S186, &(&b_8)->whole_0, kernelContext_11);
            float3 light_8 = light_5 + left_2 * _S188;
            thread Place_0 _S189 = _S161;
            float3 _S190 = bounce_0(&_S189, v_10, kernelContext_11);
            thread Place_0 _S191 = _S161;
            float4 _S192 = sends_0(&_S191, v_10, _S190);
            float _S193 = _S192.w;
            if(_S193 <= 0.0f)
            {
                looked_0 = looked_1;
                light_3 = light_8;
                break;
            }
            float3 left_8 = left_2 * (_S192.xyz / float3(_S193) );
            (&b_8)->was_2 = _S193;
            (&b_8)->p_2 = _S186;
            (&b_8)->n_3 = _S161.n_6;
            uint _S194 = turns_0 + 1U;
            left_4 = _S186;
            n_9 = _S190;
            sent_1 = sent_0;
            left_3 = left_8;
            turns_1 = _S194;
            light_7 = light_8;
        }
        if(i_4 > 2U)
        {
            float _S195 = min(max(left_3.x, max(left_3.y, left_3.z)), 0.94999998807907104f);
            float _S196 = chance_0(kernelContext_11);
            if(_S196 >= _S195)
            {
                looked_0 = looked_1;
                light_3 = light_7;
                break;
            }
            left_5 = left_3 / float3(_S195) ;
        }
        else
        {
            left_5 = left_3;
        }
        _S153 = left_4;
        _S154 = n_9;
        looked_0 = looked_1;
        clear_0 = clear_1;
        turns_0 = turns_1;
        left_3 = left_5;
        light_3 = light_7;
        uint _S167 = i_4 + 1U;
        sent_0 = sent_1;
        i_4 = _S167;
        left_2 = left_3;
    }
    (&s_2)->light_0 = light_3;
    if(!looked_0)
    {
        (&s_2)->thing_0 = 4294967295U;
    }
    return s_2;
}

struct Dot_0
{
    uint2 light_2;
    uint facing_0;
    float far_2;
    uint moved_2;
    uint thing_2;
    uint ink_3;
    float luck_0;
};

Dot_0 Dot_x24init_0(uint2 light_9, uint facing_1, float far_11, uint moved_3, uint thing_5, uint ink_5, float luck_1)
{
    thread Dot_0 _S197;
    (&_S197)->light_2 = light_9;
    (&_S197)->facing_0 = facing_1;
    (&_S197)->far_2 = far_11;
    (&_S197)->moved_2 = moved_3;
    (&_S197)->thing_2 = thing_5;
    (&_S197)->ink_3 = ink_5;
    (&_S197)->luck_0 = luck_1;
    return _S197;
}

uint2 packed_0(float4 c_10)
{
    uint4 h_8 = f32tof16_1(c_10);
    return uint2((h_8.x) | ((h_8.y) << 16U), (h_8.z) | ((h_8.w) << 16U));
}

uint facing_2(float3 n_10)
{
    float3 _S198 = n_10 / float3((abs(n_10.x) + abs(n_10.y) + abs(n_10.z))) ;
    float _S199;
    if((_S198.x) >= 0.0f)
    {
        _S199 = 1.0f;
    }
    else
    {
        _S199 = -1.0f;
    }
    float _S200;
    if((_S198.y) >= 0.0f)
    {
        _S200 = 1.0f;
    }
    else
    {
        _S200 = -1.0f;
    }
    float2 s_3 = float2(_S199, _S200);
    float2 p_13;
    if((_S198.z) >= 0.0f)
    {
        p_13 = _S198.xy;
    }
    else
    {
        p_13 = (float2(1.0f)  - abs(_S198.yx)) * s_3;
    }
    float2 _S201 = float2(0.5f) ;
    uint2 _S202 = uint2(round((p_13 * _S201 + _S201) * float2(65535.0f) ));
    return (_S202.x) | ((_S202.y) << 16U);
}

uint coloured_0(float4 c_11)
{
    uint4 _S203 = uint4(round(sqrt(saturate(c_11)) * float4(255.0f) ));
    return (((_S203.x) | ((_S203.y) << 8U)) | ((_S203.z) << 16U)) | ((_S203.w) << 24U);
}

[[kernel]] void trace(uint3 sv_groupthreadid_0 [[thread_position_in_threadgroup]], uint3 part_1 [[thread_position_in_grid]], Job_0 constant* job_1 [[buffer(0)]], metal::raytracing::acceleration_structure<metal::raytracing::instancing> world_1 [[buffer(1)]], const Thing_natural_0 device* things_1 [[buffer(4)]], const Lamp_natural_0 device* lamps_2 [[buffer(6)]], const packed_uint4 device* triangles_1 [[buffer(3)]], const Point_natural_0 device* points_1 [[buffer(2)]], const Stuff_natural_0 device* stuffs_1 [[buffer(5)]], const uint device* pictures_1 [[buffer(7)]], Dot_natural_0 device* dots_1 [[buffer(8)]])
{
    thread KernelContext_0 kernelContext_12;
    (&kernelContext_12)->job_0 = job_1;
    (&kernelContext_12)->world_0 = world_1;
    (&kernelContext_12)->things_0 = things_1;
    (&kernelContext_12)->lamps_1 = lamps_2;
    (&kernelContext_12)->triangles_0 = triangles_1;
    (&kernelContext_12)->points_0 = points_1;
    (&kernelContext_12)->stuffs_0 = stuffs_1;
    (&kernelContext_12)->pictures_0 = pictures_1;
    (&kernelContext_12)->dots_0 = dots_1;
    threadgroup array<float4, int(64)> sums_1;
    (&kernelContext_12)->sums_0 = &sums_1;
    uint sv_groupindex_0 = (sv_groupthreadid_0[int(2)] * 8U + sv_groupthreadid_0[int(1)]) * 8U + sv_groupthreadid_0[int(0)];
    uint3 id_0 = part_1 + uint3(0U, job_1->step_0, 0U);
    uint _S204 = id_0.x;
    bool _S205;
    if(_S204 >= (job_1->w_1))
    {
        _S205 = true;
    }
    else
    {
        _S205 = (id_0.y) >= ((&kernelContext_12)->job_0->h_0);
    }
    if(_S205)
    {
        return;
    }
    uint _S206 = id_0.y;
    (&kernelContext_12)->dice_0 = pcg_0(_S206 * job_1->w_1 + _S204 + pcg_0((&kernelContext_12)->job_0->seed_0 * 9781U + 1U));
    float3 _S207 = float3(int3(int(0)) );
    float3 _S208 = float3(0.0f) ;
    thread Seen_0 first_1 = Seen_x24init_0(_S208, _S208, _S208, 0.0f, 0U, float2(0.0f) , false);
    (&first_1)->thing_0 = 4294967295U;
    (&first_1)->n_0 = (&(&kernelContext_12)->job_0->now_0)->z_0.xyz;
    float _S209 = chance_0(&kernelContext_12);
    float _S210 = chance_0(&kernelContext_12);
    float2 _S211 = float2(_S209, _S210);
    (*(&kernelContext_12)->sums_0)[sv_groupindex_0] = float4(int4(int(0)) );
    uint i_5 = 0U;
    float there_0 = 0.0f;
    float3 ink_6 = _S207;
    for(;;)
    {
        if(i_5 < ((&kernelContext_12)->job_0->paths_0))
        {
        }
        else
        {
            break;
        }
        float2 within_0;
        if(((&kernelContext_12)->job_0->paths_0) == 1U)
        {
            float _S212 = chance_0(&kernelContext_12);
            float _S213 = chance_0(&kernelContext_12);
            within_0 = float2(_S212, _S213);
        }
        else
        {
            within_0 = fract(float2(0.5f)  + float2(float(i_5))  * float2(0.75487768650054932f, 0.56984031200408936f));
        }
        float2 q_2 = (float2(id_0.xy) + within_0) / float2(float(job_1->w_1), float((&kernelContext_12)->job_0->h_0)) * float2(2.0f)  - float2(1.0f) ;
        Seen_0 _S214 = path_0((&kernelContext_12)->job_0->now_0.p_0.xyz, normalize((&kernelContext_12)->job_0->now_0.x_0.xyz * float3((q_2.x * (&kernelContext_12)->job_0->now_0.x_0.w))  - (&kernelContext_12)->job_0->now_0.y_0.xyz * float3((q_2.y * (&kernelContext_12)->job_0->now_0.y_0.w))  - (&kernelContext_12)->job_0->now_0.z_0.xyz), fract(_S211 + float2(float(i_5))  * float2(0.81917250156402588f, 0.67104363441467285f)), &kernelContext_12);
        if((_S214.thing_0) == 4294967295U)
        {
            i_5 = i_5 + 1U;
            continue;
        }
        if(there_0 == 0.0f)
        {
            _S205 = true;
        }
        else
        {
            if(_S214.straight_0)
            {
                _S205 = !(&first_1)->straight_0;
            }
            else
            {
                _S205 = false;
            }
        }
        if(_S205)
        {
            first_1 = _S214;
        }
        float _S215 = there_0 + 1.0f;
        float3 ink_7 = ink_6 + _S214.ink_0;
        if(all(isfinite(_S214.light_0)))
        {
            float3 _S216 = min(_S214.light_0, float3(24.0f)  * _S214.ink_0);
            float _S217 = bright_0(_S216);
            (*(&kernelContext_12)->sums_0)[sv_groupindex_0] = (*(&kernelContext_12)->sums_0)[sv_groupindex_0] + float4(_S216, _S217 * _S217);
        }
        there_0 = _S215;
        ink_6 = ink_7;
        i_5 = i_5 + 1U;
    }
    float3 light_10 = (*(&kernelContext_12)->sums_0)[sv_groupindex_0].xyz;
    float square_0 = (*(&kernelContext_12)->sums_0)[sv_groupindex_0].w;
    float k_9 = 1.0f / max(there_0, 1.0f);
    thread Dot_0 x_9 = Dot_x24init_0(uint2(0U) , 0U, 0.0f, 0U, 0U, 0U, 0.0f);
    float3 _S218 = float3(k_9) ;
    float3 _S219 = max(ink_6 * _S218, float3(0.019999999552965164f) );
    (&x_9)->light_2 = packed_0(float4(light_10 * _S218 / _S219, 1.0f));
    (&x_9)->facing_0 = facing_2((&first_1)->n_0);
    float _S220;
    if(there_0 > 0.0f)
    {
        _S220 = (&first_1)->far_0;
    }
    else
    {
        _S220 = 1.0e+09f;
    }
    (&x_9)->far_2 = _S220;
    uint2 m_3 = f32tof16_0((&first_1)->moved_0);
    (&x_9)->moved_2 = (m_3.x) | ((m_3.y) << 16U);
    (&x_9)->thing_2 = (&first_1)->thing_0;
    (&x_9)->ink_3 = coloured_0(float4(_S219, there_0 / float((&kernelContext_12)->job_0->paths_0)));
    float mean_0 = bright_0(light_10) * k_9;
    float _S221 = bright_0(_S219);
    (&x_9)->luck_0 = max(square_0 * k_9 - mean_0 * mean_0, 0.0f) * k_9 / max(_S221 * _S221, 9.9999997473787516e-05f);
    Dot_natural_0 device* _S222 = (&kernelContext_12)->dots_0+(_S206 * job_1->w_1 + _S204);
    _S222->light_2 = packed_uint2(x_9.light_2) ;
    _S222->facing_0 = x_9.facing_0;
    _S222->far_2 = x_9.far_2;
    _S222->moved_2 = x_9.moved_2;
    _S222->thing_2 = x_9.thing_2;
    _S222->ink_3 = x_9.ink_3;
    _S222->luck_0 = x_9.luck_0;
    return;
}

