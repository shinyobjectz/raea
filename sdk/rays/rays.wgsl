//// trace
struct Eye_std140_0
{
    @align(16) x_0 : vec4<f32>,
    @align(16) y_0 : vec4<f32>,
    @align(16) z_0 : vec4<f32>,
    @align(16) p_0 : vec4<f32>,
};

struct Job_std140_0
{
    @align(16) now_0 : Eye_std140_0,
    @align(16) was_0 : Eye_std140_0,
    @align(16) sky_0 : vec4<f32>,
    @align(16) ground_0 : vec4<f32>,
    @align(16) up_0 : vec4<f32>,
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) paths_0 : u32,
    @align(4) seed_0 : u32,
    @align(16) lamps_0 : u32,
    @align(4) bounces_0 : u32,
    @align(8) step_0 : u32,
    @align(4) first_0 : u32,
    @align(16) moments_0 : u32,
    @align(4) things_0 : u32,
    @align(8) open_0 : f32,
};

@binding(0) @group(0) var<uniform> job_0 : Job_std140_0;
@binding(1) @group(0) var<storage, read> boxes_0 : array<vec4<f32>>;

struct Thing_std430_0
{
    @align(16) r_0 : array<vec4<f32>, i32(3)>,
    @align(16) was_1 : array<vec4<f32>, i32(3)>,
    @align(16) of_0 : vec4<u32>,
};

@binding(4) @group(0) var<storage, read> things_1 : array<Thing_std430_0>;

@binding(3) @group(0) var<storage, read> triangles_0 : array<vec4<u32>>;

struct Point_std430_0
{
    @align(16) p_1 : vec4<f32>,
    @align(16) n_0 : vec4<f32>,
};

@binding(2) @group(0) var<storage, read> points_0 : array<Point_std430_0>;

struct Lamp_std430_0
{
    @align(16) at_0 : vec4<f32>,
    @align(16) x_1 : vec4<f32>,
    @align(16) y_1 : vec4<f32>,
    @align(16) to_0 : vec4<f32>,
    @align(16) gives_0 : vec4<f32>,
};

@binding(6) @group(0) var<storage, read> lamps_1 : array<Lamp_std430_0>;

struct Stuff_std430_0
{
    @align(16) ink_0 : vec4<f32>,
    @align(16) kind_0 : vec4<f32>,
    @align(16) glow_0 : vec4<f32>,
    @align(16) takes_0 : vec4<f32>,
    @align(16) maps_0 : vec4<f32>,
};

@binding(5) @group(0) var<storage, read> stuffs_0 : array<Stuff_std430_0>;

@binding(7) @group(0) var<storage, read> pictures_0 : array<u32>;

struct Dot_std430_0
{
    @align(8) light_0 : vec2<u32>,
    @align(8) facing_0 : u32,
    @align(4) far_0 : f32,
    @align(8) moved_0 : u32,
    @align(4) thing_0 : u32,
    @align(8) ink_1 : u32,
    @align(4) luck_0 : f32,
};

@binding(8) @group(0) var<storage, read_write> dots_0 : array<Dot_std430_0>;

fn isnan_0( x_2 : vec3<f32>) -> vec3<bool>
{
    return ((((bitcast<vec3<u32>>((x_2))) & (vec3<u32>(u32(2147483647))))) > vec3<u32>(u32(2139095040)));
}

fn isinf_0( x_3 : vec3<f32>) -> vec3<bool>
{
    return (((bitcast<vec3<u32>>((x_3))) & (vec3<u32>(u32(2147483647))))) == vec3<u32>(u32(2139095040));
}

fn f32tof16_0( value_0 : vec2<f32>) -> vec2<u32>
{
    var result_0 : vec2<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    return result_0;
}

fn f32tof16_1( value_1 : vec4<f32>) -> vec4<u32>
{
    var result_1 : vec4<u32>;
    result_1[i32(0)] = (pack2x16float(vec2f((value_1[i32(0)]),0.0)));
    result_1[i32(1)] = (pack2x16float(vec2f((value_1[i32(1)]),0.0)));
    result_1[i32(2)] = (pack2x16float(vec2f((value_1[i32(2)]),0.0)));
    result_1[i32(3)] = (pack2x16float(vec2f((value_1[i32(3)]),0.0)));
    return result_1;
}

fn isfinite_0( x_4 : vec3<f32>) -> vec3<bool>
{
    return !select(isnan_0(x_4), vec3<bool>(true), isinf_0(x_4));
}

fn winds_0( x_5 : u32) -> u32
{
    var _S1 : u32 = (((x_5 | (((x_5 << (u32(8))))))) & (u32(16711935)));
    var _S2 : u32 = (((_S1 | (((_S1 << (u32(4))))))) & (u32(252645135)));
    var _S3 : u32 = (((_S2 | (((_S2 << (u32(2))))))) & (u32(858993459)));
    return (((_S3 | (((_S3 << (u32(1))))))) & (u32(1431655765)));
}

fn pcg_0( v_0 : u32) -> u32
{
    var s_0 : u32 = v_0 * u32(747796405) + u32(2891336453);
    var w_1 : u32 = ((((s_0 >> ((((s_0 >> (u32(28)))) + u32(4))))) ^ (s_0))) * u32(277803737);
    return (((w_1 >> (u32(22)))) ^ (w_1));
}

var<private> dice_0 : u32;

var<private> way_0 : u32;

var<private> throws_0 : u32;

struct Seen_0
{
     light_1 : vec3<f32>,
     ink_2 : vec3<f32>,
     n_1 : vec3<f32>,
     far_1 : f32,
     thing_1 : u32,
     moved_1 : vec2<f32>,
     straight_0 : bool,
};

fn Seen_x24init_0( light_2 : vec3<f32>,  ink_3 : vec3<f32>,  n_2 : vec3<f32>,  far_2 : f32,  thing_2 : u32,  moved_2 : vec2<f32>,  straight_1 : bool) -> Seen_0
{
    var _S4 : Seen_0;
    _S4.light_1 = light_2;
    _S4.ink_2 = ink_3;
    _S4.n_1 = n_2;
    _S4.far_1 = far_2;
    _S4.thing_1 = thing_2;
    _S4.moved_1 = moved_2;
    _S4.straight_0 = straight_1;
    return _S4;
}

fn owen_0( x_6 : u32,  by_0 : u32) -> u32
{
    var _S5 : u32 = reverseBits(x_6) + by_0;
    var _S6 : u32 = (_S5 ^ ((_S5 * u32(1817228412))));
    var _S7 : u32 = (_S6 ^ ((_S6 * u32(3090095698))));
    var _S8 : u32 = (_S7 ^ ((_S7 * u32(3350193720))));
    return reverseBits((_S8 ^ ((_S8 * u32(2367878886)))));
}

fn chances_0() -> vec2<f32>
{
    var _S9 : u32 = throws_0;
    throws_0 = throws_0 + u32(1);
    var h_1 : u32 = pcg_0(dice_0 + _S9);
    var i_0 : u32 = owen_0(way_0, h_1);
    var n_3 : u32 = i_0;
    var v_1 : u32 = u32(2147483648);
    var y_2 : u32 = u32(0);
    loop
    {
        if(n_3 != u32(0))
        {
        }
        else
        {
            break;
        }
        if(((n_3 & (u32(1)))) != u32(0))
        {
            y_2 = (y_2 ^ (v_1));
        }
        var v_2 : u32 = (v_1 ^ (((v_1 >> (u32(1))))));
        n_3 = (n_3 >> (u32(1)));
        v_1 = v_2;
    }
    return vec2<f32>(f32(((owen_0(reverseBits(i_0), h_1 * u32(2654435761))) >> (u32(8)))), f32(((owen_0(y_2, h_1 * u32(2246822507))) >> (u32(8))))) / vec2<f32>(1.6777216e+07f);
}

var<workgroup> sums_0 : array<vec4<f32>, i32(64)>;

fn chance_0() -> f32
{
    var _S10 : u32 = throws_0;
    throws_0 = throws_0 + u32(1);
    var h_2 : u32 = pcg_0(dice_0 + _S10);
    return f32(((owen_0(reverseBits(owen_0(way_0, h_2)), h_2 * u32(2654435761))) >> (u32(8)))) / 1.6777216e+07f;
}

var<private> moment_0 : u32;

struct From_0
{
     p_2 : vec3<f32>,
     n_4 : vec3<f32>,
     whole_0 : f32,
     was_2 : f32,
};

fn From_x24init_0( p_3 : vec3<f32>,  n_5 : vec3<f32>,  whole_1 : f32,  was_3 : f32) -> From_0
{
    var _S11 : From_0;
    _S11.p_2 = p_3;
    _S11.n_4 = n_5;
    _S11.whole_0 = whole_1;
    _S11.was_2 = was_3;
    return _S11;
}

struct Hit_0
{
     t_0 : f32,
     thing_3 : u32,
     triangle_0 : u32,
     uv_0 : vec2<f32>,
};

fn Hit_x24init_0( t_1 : f32,  thing_4 : u32,  triangle_1 : u32,  uv_1 : vec2<f32>) -> Hit_0
{
    var _S12 : Hit_0;
    _S12.t_0 = t_1;
    _S12.thing_3 = thing_4;
    _S12.triangle_0 = triangle_1;
    _S12.uv_0 = uv_1;
    return _S12;
}

fn enters_0( k_0 : u32,  o_0 : vec3<f32>,  i_1 : vec3<f32>,  far_3 : f32) -> f32
{
    var _S13 : u32 = k_0 * u32(2);
    var p_4 : vec3<f32> = (boxes_0[_S13].xyz - o_0) * i_1;
    var q_0 : vec3<f32> = (boxes_0[_S13 + u32(1)].xyz - o_0) * i_1;
    var _S14 : vec3<f32> = min(p_4, q_0);
    var _S15 : vec3<f32> = max(p_4, q_0);
    var _S16 : f32 = max(max(_S14.x, _S14.y), max(_S14.z, 0.0f));
    var _S17 : f32;
    if((_S16 <= (min(min(_S15.x, _S15.y), min(_S15.z, far_3)) * 1.0000003576278687f)))
    {
        _S17 = _S16;
    }
    else
    {
        _S17 = 1.00000001504746622e+30f;
    }
    return _S17;
}

struct Thing_0
{
     r_0 : array<vec4<f32>, i32(3)>,
     was_1 : array<vec4<f32>, i32(3)>,
     of_0 : vec4<u32>,
};

fn thing_5( i_2 : u32) -> Thing_0
{
    var _S18 : Thing_std430_0 = things_1[moment_0 * job_0.things_0 + i_2];
    var _S19 : Thing_0 = Thing_0( _S18.r_0, _S18.was_1, _S18.of_0 );
    return _S19;
}

fn meets_0( o_1 : vec3<f32>,  d_0 : vec3<f32>,  far_4 : f32,  any_0 : bool,  which_0 : u32,  h_3 : ptr<function, Hit_0>) -> bool
{
    (*h_3) = Hit_x24init_0(0.0f, u32(0), u32(0), vec2<f32>(0.0f));
    (*h_3).t_0 = far_4;
    var stack_0 : array<u32, i32(48)>;
    stack_0[i32(0)] = u32(0);
    var _S20 : vec3<f32> = vec3<f32>(1.0f);
    var _S21 : vec3<f32> = _S20 / d_0;
    var inner_0 : i32 = i32(-1);
    var O_0 : vec3<f32> = o_1;
    var I_0 : vec3<f32> = _S21;
    var D_0 : vec3<f32> = d_0;
    var now_1 : u32 = u32(0);
    var got_0 : bool = false;
    var n_6 : i32 = i32(1);
    loop
    {
        if((n_6 > i32(0)))
        {
        }
        else
        {
            break;
        }
        var _S22 : bool;
        if((inner_0 >= i32(0)))
        {
            _S22 = (n_6 <= inner_0);
        }
        else
        {
            _S22 = false;
        }
        var inner_1 : i32;
        var O_1 : vec3<f32>;
        var I_1 : vec3<f32>;
        var D_1 : vec3<f32>;
        if(_S22)
        {
            var _S23 : vec3<f32> = _S20 / d_0;
            O_1 = o_1;
            I_1 = _S23;
            inner_1 = i32(-1);
            D_1 = d_0;
        }
        else
        {
            O_1 = O_0;
            I_1 = I_0;
            inner_1 = inner_0;
            D_1 = D_0;
        }
        var n_7 : i32 = n_6 - i32(1);
        var _S24 : u32 = stack_0[n_7] * u32(2);
        var first_1 : u32 = (bitcast<u32>((boxes_0[_S24].w)));
        var many_0 : u32 = (bitcast<u32>((boxes_0[_S24 + u32(1)].w)));
        var n_8 : i32;
        var n_9 : i32;
        var now_2 : u32;
        var got_1 : bool;
        if(many_0 == u32(0))
        {
            var a_0 : f32 = enters_0(first_1, O_1, I_1, (*h_3).t_0);
            var _S25 : u32 = first_1 + u32(1);
            var b_0 : f32 = enters_0(_S25, O_1, I_1, (*h_3).t_0);
            var near_0 : bool = (a_0 <= b_0);
            if(((max(a_0, b_0)) < 1.00000001504746622e+30f))
            {
                var _S26 : i32 = n_7 + i32(1);
                if(near_0)
                {
                    now_2 = _S25;
                }
                else
                {
                    now_2 = first_1;
                }
                stack_0[n_7] = now_2;
                n_9 = _S26;
            }
            else
            {
                n_9 = n_7;
            }
            if(((min(a_0, b_0)) < 1.00000001504746622e+30f))
            {
                var _S27 : i32 = n_9 + i32(1);
                var _S28 : i32 = n_9;
                if(near_0)
                {
                    now_2 = first_1;
                }
                else
                {
                    now_2 = _S25;
                }
                stack_0[_S28] = now_2;
                n_8 = _S27;
            }
            else
            {
                n_8 = n_9;
            }
            inner_0 = inner_1;
            O_0 = O_1;
            I_0 = I_1;
            D_0 = D_1;
            got_1 = got_0;
            n_9 = n_8;
        }
        else
        {
            var O_2 : vec3<f32>;
            var I_2 : vec3<f32>;
            var D_2 : vec3<f32>;
            if((inner_1 < i32(0)))
            {
                var s_1 : Thing_0 = thing_5(first_1);
                if(((which_0 & ((u32(1) + (((s_1.of_0.w) >> (u32(31)))))))) == u32(0))
                {
                    inner_0 = inner_1;
                    O_0 = O_1;
                    I_0 = I_1;
                    D_0 = D_1;
                    now_1 = first_1;
                    n_6 = n_7;
                    continue;
                }
                var m_0 : mat3x3<f32> = mat3x3<f32>(s_1.r_0[i32(0)].xyz, s_1.r_0[i32(1)].xyz, s_1.r_0[i32(2)].xyz);
                var a_1 : vec3<f32> = vec3<f32>(m_0[i32(0)].x, m_0[i32(1)].x, m_0[i32(2)].x);
                var b_1 : vec3<f32> = vec3<f32>(m_0[i32(0)].y, m_0[i32(1)].y, m_0[i32(2)].y);
                var c_0 : vec3<f32> = vec3<f32>(m_0[i32(0)].z, m_0[i32(1)].z, m_0[i32(2)].z);
                var bc_0 : vec3<f32> = cross(b_1, c_0);
                var ca_0 : vec3<f32> = cross(c_0, a_1);
                var ab_0 : vec3<f32> = cross(a_1, b_1);
                var from_0 : vec3<f32> = o_1 - vec3<f32>(s_1.r_0[i32(0)].w, s_1.r_0[i32(1)].w, s_1.r_0[i32(2)].w);
                var det_0 : f32 = dot(a_1, bc_0);
                if(((abs(det_0)) < 1.00000000317107685e-30f))
                {
                    inner_0 = inner_1;
                    O_0 = O_1;
                    I_0 = I_1;
                    D_0 = D_1;
                    now_1 = first_1;
                    n_6 = n_7;
                    continue;
                }
                var _S29 : vec3<f32> = vec3<f32>(det_0);
                var _S30 : vec3<f32> = vec3<f32>(dot(from_0, bc_0), dot(from_0, ca_0), dot(from_0, ab_0)) / _S29;
                var D_3 : vec3<f32> = vec3<f32>(dot(d_0, bc_0), dot(d_0, ca_0), dot(d_0, ab_0)) / _S29;
                var _S31 : vec3<f32> = _S20 / D_3;
                var _S32 : i32 = n_7 + i32(1);
                stack_0[n_7] = s_1.of_0.y;
                n_8 = n_7;
                O_2 = _S30;
                I_2 = _S31;
                D_2 = D_3;
                now_2 = first_1;
                got_1 = got_0;
                n_9 = _S32;
            }
            else
            {
                got_1 = got_0;
                now_2 = first_1;
                loop
                {
                    if((now_2 < (first_1 + many_0)))
                    {
                    }
                    else
                    {
                        break;
                    }
                    var t_2 : vec4<u32> = triangles_0[now_2];
                    var p_5 : vec3<f32> = points_0[t_2.x].p_1.xyz;
                    var e_0 : vec3<f32> = points_0[t_2.y].p_1.xyz - p_5;
                    var f_0 : vec3<f32> = points_0[t_2.z].p_1.xyz - p_5;
                    var P_0 : vec3<f32> = cross(D_1, f_0);
                    var det_1 : f32 = dot(e_0, P_0);
                    if(det_1 == 0.0f)
                    {
                        now_2 = now_2 + u32(1);
                        continue;
                    }
                    var T_0 : vec3<f32> = O_1 - p_5;
                    var Q_0 : vec3<f32> = cross(T_0, e_0);
                    var u_0 : f32 = dot(T_0, P_0) / det_1;
                    var v_3 : f32 = dot(D_1, Q_0) / det_1;
                    var z_1 : f32 = dot(f_0, Q_0) / det_1;
                    var _S33 : bool;
                    if((u_0 < 0.0f))
                    {
                        _S33 = true;
                    }
                    else
                    {
                        _S33 = (v_3 < 0.0f);
                    }
                    var _S34 : bool;
                    if(_S33)
                    {
                        _S34 = true;
                    }
                    else
                    {
                        _S34 = ((u_0 + v_3) > 1.0f);
                    }
                    var _S35 : bool;
                    if(_S34)
                    {
                        _S35 = true;
                    }
                    else
                    {
                        _S35 = (z_1 <= 0.0f);
                    }
                    var _S36 : bool;
                    if(_S35)
                    {
                        _S36 = true;
                    }
                    else
                    {
                        _S36 = (z_1 >= ((*h_3).t_0));
                    }
                    if(_S36)
                    {
                        now_2 = now_2 + u32(1);
                        continue;
                    }
                    (*h_3).t_0 = z_1;
                    (*h_3).uv_0 = vec2<f32>(u_0, v_3);
                    (*h_3).triangle_0 = now_2;
                    (*h_3).thing_3 = now_1;
                    if(any_0)
                    {
                        return true;
                    }
                    got_1 = true;
                    now_2 = now_2 + u32(1);
                }
                n_8 = inner_1;
                O_2 = O_1;
                I_2 = I_1;
                D_2 = D_1;
                now_2 = now_1;
                n_9 = n_7;
            }
            inner_0 = n_8;
            O_0 = O_2;
            I_0 = I_2;
            D_0 = D_2;
            now_1 = now_2;
        }
        got_0 = got_1;
        n_6 = n_9;
    }
    return got_0;
}

fn bright_0( c_1 : vec3<f32>) -> f32
{
    return dot(c_1, vec3<f32>(0.30000001192092896f, 0.60000002384185791f, 0.10000000149011612f));
}

fn reach_0( e_1 : ptr<function, Lamp_std430_0>,  far_5 : f32,  c_2 : f32) -> f32
{
    var k_1 : f32 = pow(max(far_5, 0.0099999997764825821f), - (*e_1).x_1.x);
    var _S37 : f32 = (*e_1).x_1.y;
    var k_2 : f32;
    if((_S37 > 0.0f))
    {
        var z_2 : f32 = saturate(1.0f - pow(far_5 / _S37, 4.0f));
        k_2 = k_1 * (z_2 * z_2);
    }
    else
    {
        k_2 = k_1;
    }
    if(((*e_1).at_0.w) == 3.0f)
    {
        k_2 = k_2 * smoothstep((*e_1).y_1.x, (*e_1).y_1.y, c_2);
    }
    return k_2;
}

fn asked_0( e_2 : ptr<function, Lamp_std430_0>,  p_6 : vec3<f32>,  n_10 : vec3<f32>) -> f32
{
    var much_0 : f32 = bright_0((*e_2).gives_0.xyz);
    var _S38 : vec4<f32> = (*e_2).at_0;
    var _S39 : f32 = (*e_2).at_0.w;
    if(_S39 == 2.0f)
    {
        return much_0 * saturate(0.019999999552965164f - dot(n_10, (*e_2).to_0.xyz));
    }
    var v_4 : vec3<f32> = _S38.xyz - p_6;
    var far_6 : f32 = length(v_4);
    var _S40 : bool;
    if(_S39 == 1.0f)
    {
        _S40 = true;
    }
    else
    {
        _S40 = _S39 == 3.0f;
    }
    if(_S40)
    {
        var _S41 : f32 = reach_0(&((*e_2)), far_6, - dot(v_4, (*e_2).to_0.xyz) / far_6);
        return much_0 * _S41 * saturate(dot(v_4, n_10) / far_6);
    }
    var _S42 : vec4<f32> = (*e_2).x_1;
    var _S43 : vec3<f32> = (*e_2).x_1.xyz;
    var xx_0 : f32 = dot(_S43, _S43);
    var _S44 : vec3<f32> = (*e_2).y_1.xyz;
    var yy_0 : f32 = dot(_S44, _S44);
    var wide_0 : f32 = sqrt(xx_0 + yy_0);
    var over_0 : f32 = - dot(v_4, (*e_2).to_0.xyz);
    if((over_0 <= 0.0f))
    {
        return 0.0f;
    }
    var near_1 : f32 = length(v_4 + (_S43 * vec3<f32>(clamp(- dot(v_4, _S43) / xx_0, -1.0f, 1.0f)) + _S44 * vec3<f32>(clamp(- dot(v_4, _S44) / yy_0, -1.0f, 1.0f))));
    var all_0 : f32 = _S42.w * over_0;
    return much_0 * all_0 / (near_1 * near_1 * near_1 + all_0) * saturate((dot(v_4, n_10) + wide_0) / (far_6 + wide_0));
}

fn upon_0( b_2 : From_0,  l_0 : ptr<function, Lamp_std430_0>,  at_1 : vec3<f32>) -> f32
{
    var _S45 : bool;
    if(((b_2.was_2) >= 1.0e+06f))
    {
        _S45 = true;
    }
    else
    {
        _S45 = ((b_2.whole_0) <= 0.0f);
    }
    if(_S45)
    {
        return 1.0f;
    }
    var v_5 : vec3<f32> = at_1 - b_2.p_2;
    var far_7 : f32 = length(v_5);
    var _S46 : f32 = far_7 * far_7 / (max(abs(dot(v_5 / vec3<f32>(far_7), (*l_0).to_0.xyz)), 9.99999997475242708e-07f) * (*l_0).x_1.w);
    var _S47 : f32 = asked_0(&((*l_0)), b_2.p_2, b_2.n_4);
    var p_7 : f32 = _S46 * _S47 / b_2.whole_0;
    var _S48 : f32 = b_2.was_2 * b_2.was_2;
    return _S48 / (_S48 + p_7 * p_7);
}

fn lamp_0( o_2 : vec3<f32>,  d_1 : vec3<f32>,  far_8 : f32,  b_3 : From_0) -> vec3<f32>
{
    var _S49 : vec3<f32> = vec3<f32>(vec3<i32>(i32(0)));
    var i_3 : u32 = u32(0);
    var got_2 : vec3<f32> = _S49;
    loop
    {
        if((i_3 < (job_0.lamps_0)))
        {
        }
        else
        {
            break;
        }
        var _S50 : Lamp_std430_0 = lamps_1[i_3];
        var _S51 : vec4<f32> = _S50.at_0;
        if((_S50.at_0.w) != 0.0f)
        {
            i_3 = i_3 + u32(1);
            continue;
        }
        var _S52 : vec3<f32> = _S50.to_0.xyz;
        var c_3 : f32 = - dot(d_1, _S52);
        if((c_3 <= 0.0f))
        {
            i_3 = i_3 + u32(1);
            continue;
        }
        var _S53 : vec3<f32> = _S51.xyz;
        var t_3 : f32 = dot(o_2 - _S53, _S52) / c_3;
        var _S54 : bool;
        if((t_3 <= 0.0f))
        {
            _S54 = true;
        }
        else
        {
            _S54 = (t_3 >= far_8);
        }
        if(_S54)
        {
            i_3 = i_3 + u32(1);
            continue;
        }
        var _S55 : vec3<f32> = o_2 + d_1 * vec3<f32>(t_3);
        var q_1 : vec3<f32> = _S55 - _S53;
        var _S56 : vec3<f32> = _S50.x_1.xyz;
        var _S57 : bool;
        if(((abs(dot(q_1, _S56))) > (dot(_S56, _S56))))
        {
            _S57 = true;
        }
        else
        {
            var _S58 : vec3<f32> = _S50.y_1.xyz;
            _S57 = ((abs(dot(q_1, _S58))) > (dot(_S58, _S58)));
        }
        if(_S57)
        {
            i_3 = i_3 + u32(1);
            continue;
        }
        var _S59 : vec3<f32> = _S50.gives_0.xyz;
        var _S60 : f32 = upon_0(b_3, &(_S50), _S55);
        got_2 = got_2 + _S59 * vec3<f32>(_S60);
        i_3 = i_3 + u32(1);
    }
    return got_2;
}

fn sky_1( d_2 : vec3<f32>) -> vec3<f32>
{
    return mix(job_0.ground_0.xyz, job_0.sky_0.xyz, vec3<f32>((dot(d_2, job_0.up_0.xyz) * 0.5f + 0.5f)));
}

fn turned_0( s_2 : Thing_0,  n_11 : vec3<f32>) -> vec3<f32>
{
    var a_2 : vec3<f32> = vec3<f32>(s_2.r_0[i32(0)].x, s_2.r_0[i32(1)].x, s_2.r_0[i32(2)].x);
    var b_4 : vec3<f32> = vec3<f32>(s_2.r_0[i32(0)].y, s_2.r_0[i32(1)].y, s_2.r_0[i32(2)].y);
    var c_4 : vec3<f32> = vec3<f32>(s_2.r_0[i32(0)].z, s_2.r_0[i32(1)].z, s_2.r_0[i32(2)].z);
    var _S61 : vec3<f32> = cross(b_4, c_4);
    var m_1 : vec3<f32> = _S61 * vec3<f32>(n_11.x) + cross(c_4, a_2) * vec3<f32>(n_11.y) + cross(a_2, b_4) * vec3<f32>(n_11.z);
    var _S62 : vec3<f32>;
    if(((dot(a_2, _S61)) < 0.0f))
    {
        _S62 = - m_1;
    }
    else
    {
        _S62 = m_1;
    }
    return _S62;
}

fn picture_0( which_1 : i32,  uv_2 : vec2<f32>) -> vec4<f32>
{
    var k_3 : u32 = u32(which_1) * u32(8);
    var _S63 : u32 = pictures_0[k_3];
    var w_2 : u32 = pictures_0[k_3 + u32(1)];
    var h_4 : u32 = pictures_0[k_3 + u32(2)];
    var how_0 : u32 = pictures_0[k_3 + u32(3)];
    var _S64 : vec2<f32> = uv_2 * vec2<f32>((bitcast<f32>((pictures_0[k_3 + u32(4)]))), (bitcast<f32>((pictures_0[k_3 + u32(5)])))) + vec2<f32>((bitcast<f32>((pictures_0[k_3 + u32(6)]))), (bitcast<f32>((pictures_0[k_3 + u32(7)]))));
    var _S65 : bool = ((how_0 & (u32(2)))) != u32(0);
    var f_1 : vec2<f32>;
    if(_S65)
    {
        f_1 = saturate(_S64);
    }
    else
    {
        f_1 = _S64 - floor(_S64);
    }
    var p_8 : vec2<f32> = f_1 * vec2<f32>(f32(w_2), f32(h_4)) - vec2<f32>(0.5f);
    var _S66 : vec2<f32> = floor(p_8);
    var f_2 : vec2<f32> = p_8 - _S66;
    var _S67 : vec2<i32> = vec2<i32>(_S66);
    if(((how_0 & (u32(8)))) != u32(0))
    {
        f_1 = round(f_2);
    }
    else
    {
        f_1 = f_2;
    }
    var _S68 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
    var i_4 : i32 = i32(0);
    var all_1 : vec4<f32> = _S68;
    loop
    {
        if((i_4 < i32(4)))
        {
        }
        else
        {
            break;
        }
        var _S69 : i32 = (i_4 & (i32(1)));
        var _S70 : i32 = (i_4 >> (u32(1)));
        var r_1 : vec2<i32> = _S67 + vec2<i32>(_S69, _S70);
        var size_0 : vec2<i32> = vec2<i32>(i32(w_2), i32(h_4));
        var r_2 : vec2<i32>;
        if(_S65)
        {
            r_2 = clamp(r_1, vec2<i32>(i32(0)), size_0 - vec2<i32>(i32(1)));
        }
        else
        {
            var _S71 : vec2<i32> = (r_1 + size_0) % size_0;
            r_2 = _S71;
        }
        var c_5 : u32 = pictures_0[_S63 + u32(r_2.y) * w_2 + u32(r_2.x)];
        var one_0 : vec4<f32> = vec4<f32>(f32((c_5 & (u32(255)))), f32((((c_5 >> (u32(8)))) & (u32(255)))), f32((((c_5 >> (u32(16)))) & (u32(255)))), f32((c_5 >> (u32(24))))) / vec4<f32>(255.0f);
        if(((how_0 & (u32(4)))) != u32(0))
        {
            one_0[i32(3)] = 1.0f;
        }
        if(((how_0 & (u32(1)))) != u32(0))
        {
            var _S72 : vec3<f32> = select(pow((one_0.xyz + vec3<f32>(0.054999999701976776f)) / vec3<f32>(1.0549999475479126f), vec3<f32>(2.4000000953674316f)), one_0.xyz / vec3<f32>(12.920000076293945f), ((one_0.xyz) <= vec3<f32>(0.040449999272823334f)));
            one_0.x = _S72.x;
            one_0.y = _S72.y;
            one_0.z = _S72.z;
        }
        var _S73 : vec4<f32> = one_0;
        var _S74 : f32;
        if(_S69 != i32(0))
        {
            _S74 = f_1.x;
        }
        else
        {
            _S74 = 1.0f - f_1.x;
        }
        var _S75 : vec4<f32> = _S73 * vec4<f32>(_S74);
        var _S76 : f32;
        if(_S70 != i32(0))
        {
            _S76 = f_1.y;
        }
        else
        {
            _S76 = 1.0f - f_1.y;
        }
        var all_2 : vec4<f32> = all_1 + _S75 * vec4<f32>(_S76);
        i_4 = i_4 + i32(1);
        all_1 = all_2;
    }
    return all_1;
}

struct Place_0
{
     p_9 : vec3<f32>,
     flat_0 : vec3<f32>,
     n_12 : vec3<f32>,
     ink_4 : vec3<f32>,
     glow_1 : vec3<f32>,
     takes_1 : vec3<f32>,
     rough_0 : f32,
     metal_0 : f32,
     through_0 : f32,
     bends_0 : f32,
     opacity_0 : f32,
     out_0 : bool,
     unlit_0 : bool,
};

fn place_0( h_5 : Hit_0,  o_3 : vec3<f32>,  d_3 : vec3<f32>) -> Place_0
{
    var s_3 : Thing_0 = thing_5(h_5.thing_3);
    var t_4 : vec4<u32> = triangles_0[h_5.triangle_0];
    var a_3 : Point_std430_0 = points_0[t_4.x];
    var b_5 : Point_std430_0 = points_0[t_4.y];
    var c_6 : Point_std430_0 = points_0[t_4.z];
    var w_3 : vec3<f32> = vec3<f32>(1.0f - h_5.uv_0.x - h_5.uv_0.y, h_5.uv_0);
    var x_7 : Place_0;
    x_7.p_9 = o_3 + d_3 * vec3<f32>(h_5.t_0);
    var _S77 : vec3<f32> = a_3.p_1.xyz;
    var _S78 : vec3<f32> = b_5.p_1.xyz - _S77;
    var _S79 : vec3<f32> = c_6.p_1.xyz - _S77;
    x_7.flat_0 = normalize(turned_0(s_3, cross(_S78, _S79)));
    var _S80 : f32 = w_3.x;
    var _S81 : f32 = w_3.y;
    var _S82 : f32 = w_3.z;
    x_7.n_12 = normalize(turned_0(s_3, a_3.n_0.xyz * vec3<f32>(_S80) + b_5.n_0.xyz * vec3<f32>(_S81) + c_6.n_0.xyz * vec3<f32>(_S82)));
    var _S83 : vec2<f32> = vec2<f32>(a_3.p_1.w, a_3.n_0.w);
    var _S84 : vec2<f32> = vec2<f32>(b_5.p_1.w, b_5.n_0.w);
    var _S85 : vec2<f32> = vec2<f32>(c_6.p_1.w, c_6.n_0.w);
    var uv_3 : vec2<f32> = _S83 * vec2<f32>(_S80) + _S84 * vec2<f32>(_S81) + _S85 * vec2<f32>(_S82);
    var m_2 : Stuff_std430_0 = stuffs_0[s_3.of_0.z + t_4.w];
    x_7.ink_4 = m_2.ink_0.xyz;
    x_7.rough_0 = m_2.ink_0.w;
    x_7.metal_0 = m_2.kind_0.x;
    x_7.through_0 = m_2.kind_0.y;
    x_7.bends_0 = m_2.kind_0.z;
    x_7.opacity_0 = m_2.kind_0.w;
    x_7.glow_1 = m_2.glow_0.xyz;
    x_7.unlit_0 = ((m_2.glow_0.w) > 0.0f);
    x_7.takes_1 = m_2.takes_0.xyz;
    var _S86 : f32 = m_2.maps_0.x;
    if((_S86 >= 0.0f))
    {
        var k_4 : vec4<f32> = picture_0(i32(_S86), uv_3);
        x_7.ink_4 = x_7.ink_4 * k_4.xyz;
        x_7.opacity_0 = x_7.opacity_0 * k_4.w;
    }
    var _S87 : f32 = m_2.maps_0.y;
    if((_S87 >= 0.0f))
    {
        var k_5 : vec4<f32> = picture_0(i32(_S87), uv_3);
        x_7.rough_0 = x_7.rough_0 * k_5.y;
        x_7.metal_0 = x_7.metal_0 * k_5.z;
    }
    var _S88 : f32 = m_2.maps_0.w;
    if((_S88 >= 0.0f))
    {
        var _S89 : vec4<f32> = picture_0(i32(_S88), uv_3);
        x_7.glow_1 = x_7.glow_1 * _S89.xyz;
    }
    var _S90 : f32 = m_2.maps_0.z;
    if((_S90 >= 0.0f))
    {
        var g_0 : vec2<f32> = _S84 - _S83;
        var k_6 : vec2<f32> = _S85 - _S83;
        var _S91 : f32 = k_6.y;
        var _S92 : f32 = g_0.y;
        var det_2 : f32 = g_0.x * _S91 - k_6.x * _S92;
        if(((abs(det_2)) > 9.999999960041972e-13f))
        {
            var u_1 : vec3<f32> = (_S78 * vec3<f32>(_S91) - _S79 * vec3<f32>(_S92)) / vec3<f32>(det_2);
            var u_2 : vec3<f32> = vec3<f32>(dot(s_3.r_0[i32(0)].xyz, u_1), dot(s_3.r_0[i32(1)].xyz, u_1), dot(s_3.r_0[i32(2)].xyz, u_1));
            var u_3 : vec3<f32> = normalize(u_2 - x_7.n_12 * vec3<f32>(dot(u_2, x_7.n_12)));
            var _S93 : vec3<f32> = cross(x_7.n_12, u_3);
            var _S94 : f32;
            if((det_2 < 0.0f))
            {
                _S94 = -1.0f;
            }
            else
            {
                _S94 = 1.0f;
            }
            var v_6 : vec3<f32> = _S93 * vec3<f32>(_S94);
            var _S95 : vec4<f32> = picture_0(i32(_S90), uv_3);
            var q_2 : vec3<f32> = _S95.xyz * vec3<f32>(2.0f) - vec3<f32>(1.0f);
            x_7.n_12 = normalize(u_3 * vec3<f32>(q_2.x) + v_6 * vec3<f32>(q_2.y) + x_7.n_12 * vec3<f32>(q_2.z));
        }
    }
    var _S96 : bool = ((dot(x_7.flat_0, d_3)) > 0.0f);
    x_7.out_0 = _S96;
    if(_S96)
    {
        x_7.flat_0 = - x_7.flat_0;
        x_7.n_12 = - x_7.n_12;
        var _S97 : bool;
        if((m_2.takes_0.w) == 0.0f)
        {
            _S97 = (x_7.through_0) == 0.0f;
        }
        else
        {
            _S97 = false;
        }
        if(_S97)
        {
            x_7.opacity_0 = 0.0f;
        }
    }
    var k_7 : f32 = dot(x_7.n_12, - d_3);
    if((k_7 < 0.0010000000474974513f))
    {
        x_7.n_12 = normalize(x_7.n_12 - d_3 * vec3<f32>((0.0010000000474974513f - k_7)));
    }
    x_7.rough_0 = clamp(x_7.rough_0, 0.029999999329447746f, 1.0f);
    return x_7;
}

fn seen_0( c_7 : ptr<uniform, Eye_std140_0>,  p_10 : vec3<f32>) -> vec2<f32>
{
    var v_7 : vec3<f32> = p_10 - (*c_7).p_0.xyz;
    var z_3 : f32 = - dot(v_7, (*c_7).z_0.xyz);
    return vec2<f32>(dot(v_7, (*c_7).x_0.xyz) / (z_3 * (*c_7).x_0.w), - dot(v_7, (*c_7).y_0.xyz) / (z_3 * (*c_7).y_0.w));
}

fn across_0( n_13 : vec3<f32>,  a_4 : ptr<function, vec3<f32>>,  b_6 : ptr<function, vec3<f32>>)
{
    var _S98 : f32 = n_13.z;
    var s_4 : f32;
    if((_S98 >= 0.0f))
    {
        s_4 = 1.0f;
    }
    else
    {
        s_4 = -1.0f;
    }
    var k_8 : f32 = -1.0f / (s_4 + _S98);
    var _S99 : f32 = n_13.x;
    var _S100 : f32 = n_13.y;
    var m_3 : f32 = _S99 * _S100 * k_8;
    (*a_4) = vec3<f32>(1.0f + s_4 * _S99 * _S99 * k_8, s_4 * m_3, - s_4 * _S99);
    (*b_6) = vec3<f32>(m_3, s_4 + _S100 * _S100 * k_8, - _S100);
    return;
}

fn facet_0( n_14 : vec3<f32>,  a_5 : f32,  v_8 : vec3<f32>) -> vec3<f32>
{
    var t_5 : vec3<f32>;
    var b_7 : vec3<f32>;
    across_0(n_14, &(t_5), &(b_7));
    var w_4 : vec3<f32> = normalize(vec3<f32>(a_5 * dot(v_8, t_5), a_5 * dot(v_8, b_7), dot(v_8, n_14)));
    var k_9 : vec2<f32> = chances_0();
    var turn_0 : f32 = k_9.x * 2.0f * 3.1415927410125732f;
    var _S101 : f32 = w_4.z;
    var z_4 : f32 = (1.0f - k_9.y) * (1.0f + _S101) - _S101;
    var r_3 : f32 = sqrt(saturate(1.0f - z_4 * z_4));
    var c_8 : vec3<f32> = vec3<f32>(r_3 * cos(turn_0), r_3 * sin(turn_0), z_4) + w_4;
    var h_6 : vec3<f32> = normalize(vec3<f32>(a_5 * c_8.x, a_5 * c_8.y, max(9.99999997475242708e-07f, c_8.z)));
    return normalize(t_5 * vec3<f32>(h_6.x) + b_7 * vec3<f32>(h_6.y) + n_14 * vec3<f32>(h_6.z));
}

fn spread_0( nh_0 : f32,  a_6 : f32) -> f32
{
    var a2_0 : f32 = a_6 * a_6;
    var x_8 : f32 = nh_0 * nh_0 * (a2_0 - 1.0f) + 1.0f;
    return a2_0 / max(3.1415927410125732f * x_8 * x_8, 9.999999960041972e-13f);
}

fn hidden_0( nv_0 : f32,  a_7 : f32) -> f32
{
    var _S102 : f32 = a_7 * a_7;
    return 2.0f * nv_0 / max(nv_0 + sqrt(_S102 + (1.0f - _S102) * nv_0 * nv_0), 9.99999971718068537e-10f);
}

fn shine_0( x_9 : Place_0) -> vec3<f32>
{
    return mix(vec3<f32>(0.039999999105930328f), x_9.ink_4, vec3<f32>(x_9.metal_0));
}

fn edge_0( f0_0 : vec3<f32>,  c_9 : f32) -> vec3<f32>
{
    return f0_0 + (vec3<f32>(1.0f) - f0_0) * vec3<f32>(pow(saturate(1.0f - c_9), 5.0f));
}

fn shiny_0( x_10 : Place_0,  v_9 : vec3<f32>) -> f32
{
    var _S103 : vec3<f32> = vec3<f32>(0.33000001311302185f);
    var a_8 : f32 = dot(edge_0(shine_0(x_10), dot(x_10.n_12, v_9)), _S103);
    return clamp(a_8 / max(a_8 + dot(x_10.ink_4 * vec3<f32>((1.0f - x_10.metal_0)), _S103), 9.9999997473787516e-05f), 0.15000000596046448f, 1.0f);
}

fn sends_0( x_11 : Place_0,  v_10 : vec3<f32>,  l_1 : vec3<f32>) -> vec4<f32>
{
    var nl_0 : f32 = dot(x_11.n_12, l_1);
    var nv_1 : f32 = dot(x_11.n_12, v_10);
    var _S104 : bool;
    if((nl_0 <= 0.0f))
    {
        _S104 = true;
    }
    else
    {
        _S104 = (nv_1 <= 0.0f);
    }
    if(_S104)
    {
        _S104 = true;
    }
    else
    {
        _S104 = ((dot(x_11.flat_0, l_1)) <= 0.0f);
    }
    if(_S104)
    {
        return vec4<f32>(vec4<i32>(i32(0)));
    }
    var _S105 : f32 = x_11.rough_0;
    var a_9 : f32 = _S105 * _S105;
    var h_7 : vec3<f32> = normalize(v_10 + l_1);
    var d_4 : f32 = spread_0(saturate(dot(x_11.n_12, h_7)), a_9);
    var g_1 : f32 = hidden_0(nv_1, a_9);
    var s_5 : f32 = shiny_0(x_11, v_10);
    var f_3 : vec3<f32> = edge_0(shine_0(x_11), dot(v_10, h_7));
    var _S106 : f32 = 4.0f * nv_1;
    return vec4<f32>(f_3 * vec3<f32>((d_4 * g_1 * hidden_0(nl_0, a_9) / _S106)) + (vec3<f32>(1.0f) - f_3) * x_11.ink_4 * vec3<f32>((1.0f - x_11.metal_0)) * vec3<f32>(nl_0) / vec3<f32>(3.1415927410125732f), s_5 * d_4 * g_1 / _S106 + (1.0f - s_5) * nl_0 / 3.1415927410125732f);
}

fn passes_0( o_4 : vec3<f32>,  d_5 : vec3<f32>,  far_9 : f32) -> vec3<f32>
{
    var h_8 : Hit_0;
    var _S107 : bool = meets_0(o_4, d_5, far_9, true, u32(1), &(h_8));
    if(_S107)
    {
        return vec3<f32>(vec3<i32>(i32(0)));
    }
    if((job_0.ground_0.w) == 0.0f)
    {
        return vec3<f32>(vec3<i32>(i32(1)));
    }
    var _S108 : vec3<f32> = vec3<f32>(vec3<i32>(i32(1)));
    var _S109 : vec3<f32> = o_4;
    var i_5 : i32 = i32(0);
    var _S110 : f32 = far_9;
    var left_0 : vec3<f32> = _S108;
    loop
    {
        if((i_5 < i32(12)))
        {
        }
        else
        {
            break;
        }
        var _S111 : bool = meets_0(_S109, d_5, _S110, false, u32(2), &(h_8));
        if(!_S111)
        {
            return left_0;
        }
        var x_12 : Place_0 = place_0(h_8, _S109, d_5);
        var _S112 : vec3<f32> = vec3<f32>(1.0f);
        var _S113 : vec3<f32>;
        if(x_12.out_0)
        {
            _S113 = exp(- x_12.takes_1 * vec3<f32>(h_8.t_0));
        }
        else
        {
            _S113 = x_12.ink_4;
        }
        var left_1 : vec3<f32> = left_0 * mix(_S112, vec3<f32>(x_12.through_0) * _S113, vec3<f32>(x_12.opacity_0));
        if(((max(left_1.x, max(left_1.y, left_1.z))) < 0.0010000000474974513f))
        {
            return vec3<f32>(vec3<i32>(i32(0)));
        }
        var _S114 : f32 = max(9.9999997473787516e-05f, h_8.t_0 * 9.9999997473787516e-06f);
        var _S115 : vec3<f32> = x_12.p_9 + d_5 * vec3<f32>(_S114);
        var _S116 : f32 = _S110 - (h_8.t_0 + _S114);
        var _S117 : i32 = i_5 + i32(1);
        _S109 = _S115;
        i_5 = _S117;
        _S110 = _S116;
        left_0 = left_1;
    }
    return vec3<f32>(vec3<i32>(i32(0)));
}

fn lit_0( x_13 : Place_0,  v_11 : vec3<f32>,  from_1 : vec3<f32>,  whole_2 : ptr<function, f32>) -> vec3<f32>
{
    var mine_0 : f32;
    var u_4 : f32;
    (*whole_2) = 0.0f;
    var _S118 : f32 = chance_0();
    var k_10 : u32 = u32(0);
    var mine_1 : f32 = 0.0f;
    var i_6 : u32 = u32(0);
    var u_5 : f32 = _S118;
    loop
    {
        if((i_6 < (job_0.lamps_0)))
        {
        }
        else
        {
            break;
        }
        var _S119 : Lamp_std430_0 = lamps_1[i_6];
        var _S120 : f32 = asked_0(&(_S119), from_1, x_13.n_12);
        (*whole_2) = (*whole_2) + _S120;
        if((_S120 <= 0.0f))
        {
            i_6 = i_6 + u32(1);
            continue;
        }
        var k_11 : u32;
        if(((u_5 * (*whole_2)) < _S120))
        {
            var u_6 : f32 = u_5 * ((*whole_2) / _S120);
            k_11 = i_6;
            mine_0 = _S120;
            u_4 = u_6;
        }
        else
        {
            var _S121 : f32 = (u_5 * (*whole_2) - _S120) / ((*whole_2) - _S120);
            k_11 = k_10;
            mine_0 = mine_1;
            u_4 = _S121;
        }
        k_10 = k_11;
        mine_1 = mine_0;
        u_5 = u_4;
        i_6 = i_6 + u32(1);
    }
    if(((*whole_2) <= 0.0f))
    {
        return vec3<f32>(vec3<i32>(i32(0)));
    }
    var _S122 : Lamp_std430_0 = lamps_1[k_10];
    var p_11 : f32 = mine_1 / (*whole_2);
    var gives_1 : vec3<f32> = _S122.gives_0.xyz;
    var _S123 : vec4<f32> = _S122.at_0;
    var _S124 : f32 = _S122.at_0.w;
    var flat_1 : bool = _S124 == 0.0f;
    var two_0 : vec2<f32> = chances_0();
    var l_2 : vec3<f32>;
    var gives_2 : vec3<f32>;
    if(_S124 == 2.0f)
    {
        var r_4 : f32 = sqrt(two_0.x);
        var turn_1 : f32 = two_0.y * 2.0f * 3.1415927410125732f;
        var _S125 : vec3<f32> = _S122.to_0.xyz;
        var a_10 : vec3<f32>;
        var b_8 : vec3<f32>;
        across_0(_S125, &(a_10), &(b_8));
        var _S126 : vec3<f32> = normalize(- _S125 + (a_10 * vec3<f32>(cos(turn_1)) + b_8 * vec3<f32>(sin(turn_1))) * vec3<f32>(r_4) * vec3<f32>(_S122.x_1.w));
        mine_0 = 1.0e+09f;
        l_2 = _S126;
        gives_2 = gives_1;
        u_4 = p_11;
    }
    else
    {
        var at_2 : vec3<f32> = _S123.xyz;
        if(flat_1)
        {
            l_2 = at_2 + (_S122.x_1.xyz * vec3<f32>((2.0f * two_0.x - 1.0f)) + _S122.y_1.xyz * vec3<f32>((2.0f * two_0.y - 1.0f)));
        }
        else
        {
            l_2 = at_2;
        }
        var l_3 : vec3<f32> = l_2 - from_1;
        var far_10 : f32 = length(l_3);
        var l_4 : vec3<f32> = l_3 / vec3<f32>(far_10);
        var c_10 : f32 = - dot(l_4, _S122.to_0.xyz);
        if(flat_1)
        {
            if((c_10 <= 0.0f))
            {
                return vec3<f32>(vec3<i32>(i32(0)));
            }
            var p_12 : f32 = p_11 * (far_10 * far_10 / (c_10 * _S122.x_1.w));
            gives_2 = gives_1;
            mine_0 = p_12;
        }
        else
        {
            var _S127 : f32 = reach_0(&(_S122), far_10, c_10);
            gives_2 = gives_1 * vec3<f32>(_S127);
            mine_0 = p_11;
        }
        var _S128 : f32 = mine_0;
        mine_0 = far_10;
        l_2 = l_4;
        u_4 = _S128;
    }
    var f_4 : vec4<f32> = sends_0(x_13, v_11, l_2);
    var _S129 : vec3<f32> = f_4.xyz;
    var _S130 : bool;
    if((all(((_S129 <= vec3<f32>(9.99999993922529029e-09f))))))
    {
        _S130 = true;
    }
    else
    {
        _S130 = (all(((gives_2 <= vec3<f32>(0.0f)))));
    }
    if(_S130)
    {
        return vec3<f32>(vec3<i32>(i32(0)));
    }
    var part_0 : f32;
    if(flat_1)
    {
        var _S131 : f32 = f_4.w;
        part_0 = u_4 / (u_4 * u_4 + _S131 * _S131);
    }
    else
    {
        part_0 = 1.0f / u_4;
    }
    var _S132 : vec3<f32> = _S129 * gives_2 * vec3<f32>(part_0);
    var _S133 : vec3<f32> = passes_0(from_1, l_2, mine_0 * 0.99989998340606689f);
    return _S132 * _S133;
}

fn bounce_0( x_14 : Place_0,  v_12 : vec3<f32>) -> vec3<f32>
{
    var _S134 : f32 = chance_0();
    if((_S134 < (shiny_0(x_14, v_12))))
    {
        var _S135 : vec3<f32> = - v_12;
        var _S136 : f32 = x_14.rough_0;
        var _S137 : vec3<f32> = facet_0(x_14.n_12, _S136 * _S136, v_12);
        return reflect(_S135, _S137);
    }
    var t_6 : vec3<f32>;
    var b_9 : vec3<f32>;
    across_0(x_14.n_12, &(t_6), &(b_9));
    var k_12 : vec2<f32> = chances_0();
    var u_7 : f32 = k_12.x;
    var turn_2 : f32 = k_12.y * 2.0f * 3.1415927410125732f;
    var r_5 : f32 = sqrt(u_7);
    return normalize(t_6 * vec3<f32>((r_5 * cos(turn_2))) + b_9 * vec3<f32>((r_5 * sin(turn_2))) + x_14.n_12 * vec3<f32>(sqrt(1.0f - u_7)));
}

fn path_0( o_5 : vec3<f32>,  d_6 : vec3<f32>,  turn_3 : vec2<f32>) -> Seen_0
{
    var _S138 : vec3<f32> = vec3<f32>(0.0f);
    var s_6 : Seen_0 = Seen_x24init_0(_S138, _S138, _S138, 0.0f, u32(0), vec2<f32>(0.0f), false);
    var _S139 : vec3<f32> = vec3<f32>(vec3<i32>(i32(1)));
    s_6.ink_2 = _S139;
    s_6.thing_1 = u32(4294967295);
    s_6.n_1 = - d_6;
    var _S140 : vec3<f32> = vec3<f32>(vec3<i32>(i32(0)));
    var b_10 : From_0 = From_x24init_0(_S138, _S138, 0.0f, 0.0f);
    b_10.was_2 = -1.0f;
    var _S141 : bool = ((job_0.paths_0) > u32(1));
    var _S142 : vec3<f32> = o_5;
    var _S143 : vec3<f32> = d_6;
    var sent_0 : bool = false;
    var looked_0 : bool = false;
    var clear_0 : bool = _S141;
    var i_7 : u32 = u32(0);
    var turns_0 : u32 = u32(0);
    var left_2 : vec3<f32> = _S139;
    var light_3 : vec3<f32> = _S140;
    loop
    {
        var _S144 : bool;
        if((i_7 < (job_0.bounces_0 + u32(24))))
        {
            _S144 = (turns_0 < (job_0.bounces_0));
        }
        else
        {
            _S144 = false;
        }
        if(_S144)
        {
        }
        else
        {
            break;
        }
        var _S145 : u32 = i_7 + u32(1);
        throws_0 = u32(16) * _S145;
        var h_9 : Hit_0;
        var any_1 : bool = meets_0(_S142, _S143, 1.0e+09f, false, u32(3), &(h_9));
        var light_4 : vec3<f32>;
        var k_13 : f32;
        if(((b_10.was_2) > 0.0f))
        {
            if(any_1)
            {
                k_13 = h_9.t_0;
            }
            else
            {
                k_13 = 1.0e+09f;
            }
            light_4 = light_3 + left_2 * lamp_0(_S142, _S143, k_13, b_10);
        }
        else
        {
            light_4 = light_3;
        }
        if(!any_1)
        {
            if(s_6.straight_0)
            {
                sent_0 = true;
            }
            else
            {
                sent_0 = !sent_0;
            }
            s_6.straight_0 = sent_0;
            if(looked_0)
            {
                light_3 = light_4 + left_2 * sky_1(_S143);
            }
            else
            {
                light_3 = light_4;
            }
            break;
        }
        var x_15 : Place_0 = place_0(h_9, _S142, _S143);
        var on_0 : f32 = max(9.9999997473787516e-05f, h_9.t_0 * 9.9999997473787516e-06f) + 9.99999997475242708e-07f * length(x_15.p_9);
        var _S146 : bool;
        if((s_6.thing_1) == u32(4294967295))
        {
            _S146 = ((x_15.opacity_0) > 0.10000000149011612f);
        }
        else
        {
            _S146 = false;
        }
        if(_S146)
        {
            s_6.far_1 = distance(x_15.p_9, job_0.now_0.p_0.xyz);
            s_6.n_1 = x_15.n_12;
            s_6.thing_1 = h_9.thing_3;
            var g_2 : Thing_0 = thing_5(h_9.thing_3);
            var t_7 : vec4<u32> = triangles_0[h_9.triangle_0];
            var w_5 : vec3<f32> = vec3<f32>(1.0f - h_9.uv_0.x - h_9.uv_0.y, h_9.uv_0);
            var p_13 : vec4<f32> = vec4<f32>(points_0[t_7.x].p_1.xyz * vec3<f32>(w_5.x) + points_0[t_7.y].p_1.xyz * vec3<f32>(w_5.y) + points_0[t_7.z].p_1.xyz * vec3<f32>(w_5.z), 1.0f);
            var _S147 : vec2<f32> = seen_0(&(job_0.was_0), vec3<f32>(dot(g_2.was_1[i32(0)], p_13), dot(g_2.was_1[i32(1)], p_13), dot(g_2.was_1[i32(2)], p_13)));
            var _S148 : vec2<f32> = seen_0(&(job_0.now_0), x_15.p_9);
            s_6.moved_1 = (_S147 - _S148) * vec2<f32>(0.5f);
        }
        var _S149 : f32 = chance_0();
        var left_3 : vec3<f32>;
        var sent_1 : bool;
        if((_S149 >= (x_15.opacity_0)))
        {
            _S142 = x_15.p_9 + _S143 * vec3<f32>(on_0);
            sent_1 = sent_0;
            left_3 = left_2;
            light_3 = light_4;
            sent_0 = sent_1;
            i_7 = _S145;
            left_2 = left_3;
            continue;
        }
        var _S150 : bool;
        if(looked_0)
        {
            _S150 = clear_0;
        }
        else
        {
            _S150 = false;
        }
        var _S151 : bool;
        if(_S150)
        {
            _S151 = (s_6.thing_1) != u32(4294967295);
        }
        else
        {
            _S151 = false;
        }
        if(_S151)
        {
            s_6.thing_1 = s_6.thing_1 * u32(4099) + h_9.thing_3 + u32(1);
            s_6.n_1 = x_15.n_12;
        }
        var _S152 : bool;
        if(clear_0)
        {
            _S152 = ((x_15.rough_0) < 0.10000000149011612f);
        }
        else
        {
            _S152 = false;
        }
        var _S153 : bool;
        if(_S152)
        {
            if(((x_15.through_0) > 0.5f))
            {
                _S153 = true;
            }
            else
            {
                _S153 = ((x_15.metal_0) > 0.5f);
            }
        }
        else
        {
            _S153 = false;
        }
        var clear_1 : bool;
        if(_S153)
        {
            clear_1 = !x_15.unlit_0;
        }
        else
        {
            clear_1 = false;
        }
        var _S154 : bool;
        if(s_6.straight_0)
        {
            _S154 = true;
        }
        else
        {
            if(!clear_1)
            {
                _S154 = !sent_0;
            }
            else
            {
                _S154 = false;
            }
        }
        s_6.straight_0 = _S154;
        var left_4 : vec3<f32>;
        var looked_1 : bool;
        if(!looked_0)
        {
            if(x_15.unlit_0)
            {
                looked_1 = true;
            }
            else
            {
                looked_1 = ((x_15.through_0) > 0.0f);
            }
            if(looked_1)
            {
                left_4 = _S139;
            }
            else
            {
                left_4 = max(mix(x_15.ink_4, _S139, vec3<f32>(0.039999999105930328f)), vec3<f32>(0.019999999552965164f));
            }
            s_6.ink_2 = left_4;
            looked_1 = true;
        }
        else
        {
            looked_1 = looked_0;
        }
        var light_5 : vec3<f32> = light_4 + left_2 * x_15.glow_1;
        if(x_15.unlit_0)
        {
            var light_6 : vec3<f32> = light_5 + left_2 * x_15.ink_4;
            looked_0 = looked_1;
            light_3 = light_6;
            break;
        }
        var v_13 : vec3<f32> = - _S143;
        var _S155 : bool;
        if(((x_15.through_0) > 0.0f))
        {
            var _S156 : f32 = chance_0();
            _S155 = (_S156 < (x_15.through_0));
        }
        else
        {
            _S155 = false;
        }
        var n_15 : vec3<f32>;
        var light_7 : vec3<f32>;
        var left_5 : vec3<f32>;
        var turns_1 : u32;
        if(_S155)
        {
            if(x_15.out_0)
            {
                left_4 = left_2 * exp(- x_15.takes_1 * vec3<f32>(h_9.t_0));
            }
            else
            {
                left_4 = left_2;
            }
            if(((x_15.rough_0) > 0.039999999105930328f))
            {
                var _S157 : vec3<f32> = facet_0(x_15.n_12, x_15.rough_0 * x_15.rough_0, v_13);
                n_15 = _S157;
            }
            else
            {
                n_15 = x_15.n_12;
            }
            if(x_15.out_0)
            {
                k_13 = x_15.bends_0;
            }
            else
            {
                k_13 = 1.0f / x_15.bends_0;
            }
            var _S158 : f32 = max(dot(n_15, v_13), 9.9999997473787516e-05f);
            var in2_0 : f32 = 1.0f - k_13 * k_13 * (1.0f - _S158 * _S158);
            var f_5 : f32;
            if((in2_0 > 0.0f))
            {
                var z_5 : f32 = sqrt(in2_0);
                var _S159 : f32 = k_13 * _S158;
                var a_11 : f32 = (_S159 - z_5) / (_S159 + z_5);
                var _S160 : f32 = k_13 * z_5;
                var b_11 : f32 = (_S158 - _S160) / (_S158 + _S160);
                f_5 = 0.5f * (a_11 * a_11 + b_11 * b_11);
            }
            else
            {
                f_5 = 1.0f;
            }
            var _S161 : bool = (i_7 < u32(2));
            var often_0 : f32;
            if(_S161)
            {
                often_0 = clamp(f_5, 0.25f, max(f_5, 0.75f));
            }
            else
            {
                often_0 = f_5;
            }
            var _S162 : f32;
            if(_S161)
            {
                _S162 = turn_3[i_7];
            }
            else
            {
                var _S163 : f32 = chance_0();
                _S162 = _S163;
            }
            if((_S162 < often_0))
            {
                var left_6 : vec3<f32> = left_4 * vec3<f32>((f_5 / often_0));
                if(sent_0)
                {
                    sent_1 = true;
                }
                else
                {
                    sent_1 = clear_1;
                }
                var _S164 : vec3<f32> = reflect(_S143, n_15);
                left_3 = x_15.p_9 + x_15.flat_0 * vec3<f32>(on_0);
                light_7 = _S164;
                left_5 = left_6;
            }
            else
            {
                var left_7 : vec3<f32> = left_4 * vec3<f32>(((1.0f - f_5) / (1.0f - often_0)));
                var _S165 : vec3<f32> = normalize(_S143 * vec3<f32>(k_13) + n_15 * vec3<f32>((k_13 * _S158 - sqrt(in2_0))));
                var _S166 : vec3<f32> = x_15.p_9 - x_15.flat_0 * vec3<f32>(on_0);
                if(!x_15.out_0)
                {
                    left_3 = left_7 * x_15.ink_4;
                }
                else
                {
                    left_3 = left_7;
                }
                var _S167 : vec3<f32> = left_3;
                left_3 = _S166;
                light_7 = _S165;
                sent_1 = sent_0;
                left_5 = _S167;
            }
            b_10.was_2 = 1.0e+06f;
            left_4 = left_3;
            n_15 = light_7;
            left_3 = left_5;
            turns_1 = turns_0;
            light_7 = light_5;
        }
        else
        {
            var _S168 : vec3<f32> = x_15.p_9 + x_15.flat_0 * vec3<f32>(on_0);
            var _S169 : f32 = b_10.whole_0;
            var _S170 : vec3<f32> = lit_0(x_15, v_13, _S168, &(_S169));
            b_10.whole_0 = _S169;
            var light_8 : vec3<f32> = light_5 + left_2 * _S170;
            var _S171 : vec3<f32> = bounce_0(x_15, v_13);
            var f_6 : vec4<f32> = sends_0(x_15, v_13, _S171);
            var _S172 : f32 = f_6.w;
            if((_S172 <= 0.0f))
            {
                looked_0 = looked_1;
                light_3 = light_8;
                break;
            }
            var left_8 : vec3<f32> = left_2 * (f_6.xyz / vec3<f32>(_S172));
            b_10.was_2 = _S172;
            b_10.p_2 = _S168;
            b_10.n_4 = x_15.n_12;
            var _S173 : u32 = turns_0 + u32(1);
            left_4 = _S168;
            n_15 = _S171;
            sent_1 = sent_0;
            left_3 = left_8;
            turns_1 = _S173;
            light_7 = light_8;
        }
        if((i_7 > u32(2)))
        {
            var _S174 : f32 = min(max(left_3.x, max(left_3.y, left_3.z)), 0.94999998807907104f);
            var _S175 : f32 = chance_0();
            if((_S175 >= _S174))
            {
                looked_0 = looked_1;
                light_3 = light_7;
                break;
            }
            left_5 = left_3 / vec3<f32>(_S174);
        }
        else
        {
            left_5 = left_3;
        }
        _S142 = left_4;
        _S143 = n_15;
        looked_0 = looked_1;
        clear_0 = clear_1;
        turns_0 = turns_1;
        left_3 = left_5;
        light_3 = light_7;
        sent_0 = sent_1;
        i_7 = _S145;
        left_2 = left_3;
    }
    s_6.light_1 = light_3;
    if(!looked_0)
    {
        s_6.thing_1 = u32(4294967295);
    }
    return s_6;
}

struct Dot_0
{
     light_0 : vec2<u32>,
     facing_0 : u32,
     far_0 : f32,
     moved_0 : u32,
     thing_0 : u32,
     ink_1 : u32,
     luck_0 : f32,
};

fn Dot_x24init_0( light_9 : vec2<u32>,  facing_1 : u32,  far_11 : f32,  moved_3 : u32,  thing_6 : u32,  ink_5 : u32,  luck_1 : f32) -> Dot_0
{
    var _S176 : Dot_0;
    _S176.light_0 = light_9;
    _S176.facing_0 = facing_1;
    _S176.far_0 = far_11;
    _S176.moved_0 = moved_3;
    _S176.thing_0 = thing_6;
    _S176.ink_1 = ink_5;
    _S176.luck_0 = luck_1;
    return _S176;
}

fn packed_0( c_11 : vec4<f32>) -> vec2<u32>
{
    var h_10 : vec4<u32> = f32tof16_1(c_11);
    return vec2<u32>(((h_10.x) | ((((h_10.y) << (u32(16)))))), ((h_10.z) | ((((h_10.w) << (u32(16)))))));
}

fn facing_2( n_16 : vec3<f32>) -> u32
{
    var _S177 : vec3<f32> = n_16 / vec3<f32>((abs(n_16.x) + abs(n_16.y) + abs(n_16.z)));
    var _S178 : f32;
    if(((_S177.x) >= 0.0f))
    {
        _S178 = 1.0f;
    }
    else
    {
        _S178 = -1.0f;
    }
    var _S179 : f32;
    if(((_S177.y) >= 0.0f))
    {
        _S179 = 1.0f;
    }
    else
    {
        _S179 = -1.0f;
    }
    var s_7 : vec2<f32> = vec2<f32>(_S178, _S179);
    var p_14 : vec2<f32>;
    if(((_S177.z) >= 0.0f))
    {
        p_14 = _S177.xy;
    }
    else
    {
        p_14 = (vec2<f32>(1.0f) - abs(_S177.yx)) * s_7;
    }
    var _S180 : vec2<f32> = vec2<f32>(0.5f);
    var _S181 : vec2<u32> = vec2<u32>(round((p_14 * _S180 + _S180) * vec2<f32>(65535.0f)));
    return ((_S181.x) | ((((_S181.y) << (u32(16))))));
}

fn coloured_0( c_12 : vec4<f32>) -> u32
{
    var _S182 : vec4<u32> = vec4<u32>(round(sqrt(saturate(c_12)) * vec4<f32>(255.0f)));
    return ((((((_S182.x) | ((((_S182.y) << (u32(8))))))) | ((((_S182.z) << (u32(16))))))) | ((((_S182.w) << (u32(24))))));
}

struct Eye_0
{
     x_0 : vec4<f32>,
     y_0 : vec4<f32>,
     z_0 : vec4<f32>,
     p_0 : vec4<f32>,
};

@compute
@workgroup_size(8, 8, 1)
fn trace(@builtin(global_invocation_id) part_1 : vec3<u32>, @builtin(local_invocation_index) mine_2 : u32)
{
    var _S183 : f32;
    var id_0 : vec3<u32> = part_1 + vec3<u32>(u32(0), job_0.step_0, u32(0));
    var _S184 : u32 = id_0.x;
    var _S185 : bool;
    if((_S184 >= (job_0.w_0)))
    {
        _S185 = true;
    }
    else
    {
        _S185 = ((id_0.y) >= (job_0.h_0));
    }
    if(_S185)
    {
        return;
    }
    var _S186 : u32 = id_0.y;
    var begins_0 : u32 = (((winds_0(_S184)) | ((((winds_0(_S186)) << (u32(1))))))) * job_0.paths_0;
    dice_0 = pcg_0(job_0.seed_0 * u32(9781) + u32(1));
    way_0 = begins_0;
    throws_0 = u32(0);
    var _S187 : vec3<f32> = vec3<f32>(vec3<i32>(i32(0)));
    var _S188 : vec3<f32> = vec3<f32>(0.0f);
    var first_2 : Seen_0 = Seen_x24init_0(_S188, _S188, _S188, 0.0f, u32(0), vec2<f32>(0.0f), false);
    first_2.thing_1 = u32(4294967295);
    first_2.n_1 = job_0.now_0.z_0.xyz;
    var _S189 : vec2<f32> = chances_0();
    sums_0[mine_2] = vec4<f32>(vec4<i32>(i32(0)));
    var i_8 : u32 = u32(0);
    var there_0 : f32 = 0.0f;
    var ink_6 : vec3<f32> = _S187;
    loop
    {
        if((i_8 < (job_0.paths_0)))
        {
        }
        else
        {
            break;
        }
        way_0 = begins_0 + i_8;
        throws_0 = u32(8);
        var within_0 : vec2<f32>;
        if((job_0.paths_0) == u32(1))
        {
            var _S190 : f32 = chance_0();
            var _S191 : f32 = chance_0();
            within_0 = vec2<f32>(_S190, _S191);
        }
        else
        {
            within_0 = fract(vec2<f32>(0.5f) + vec2<f32>(f32(i_8)) * vec2<f32>(0.75487768650054932f, 0.56984031200408936f));
        }
        var q_3 : vec2<f32> = (vec2<f32>(id_0.xy) + within_0) / vec2<f32>(f32(job_0.w_0), f32(job_0.h_0)) * vec2<f32>(2.0f) - vec2<f32>(1.0f);
        var _S192 : u32 = (i_8 + u32(_S189.x * 8.0f)) % job_0.moments_0;
        moment_0 = _S192;
        var _S193 : f32 = job_0.open_0;
        if(((job_0.moments_0) > u32(1)))
        {
            _S183 = f32(moment_0) + 0.5f;
        }
        else
        {
            _S183 = f32(i_8) + _S189.y;
        }
        var _S194 : u32;
        if(((job_0.moments_0) > u32(1)))
        {
            _S194 = job_0.moments_0;
        }
        else
        {
            _S194 = job_0.paths_0;
        }
        var late_0 : f32 = _S193 * (1.0f - _S183 / f32(_S194));
        var c_13 : Eye_0;
        c_13.x_0 = job_0.now_0.x_0;
        c_13.y_0 = job_0.now_0.y_0;
        c_13.z_0 = job_0.now_0.z_0;
        c_13.p_0 = job_0.now_0.p_0;
        var _S195 : vec4<f32> = vec4<f32>(late_0);
        var _S196 : vec4<f32> = mix(c_13.x_0, job_0.was_0.x_0, _S195);
        c_13.x_0 = _S196;
        var _S197 : vec4<f32> = mix(c_13.y_0, job_0.was_0.y_0, _S195);
        c_13.y_0 = _S197;
        var _S198 : vec4<f32> = mix(c_13.z_0, job_0.was_0.z_0, _S195);
        c_13.z_0 = _S198;
        var _S199 : vec4<f32> = mix(c_13.p_0, job_0.was_0.p_0, _S195);
        c_13.p_0 = _S199;
        var s_8 : Seen_0 = path_0(_S199.xyz, normalize(_S196.xyz * vec3<f32>((q_3.x * _S196.w)) - _S197.xyz * vec3<f32>((q_3.y * _S197.w)) - _S198.xyz), fract(_S189 + vec2<f32>(f32(i_8)) * vec2<f32>(0.81917250156402588f, 0.67104363441467285f)));
        if((s_8.thing_1) == u32(4294967295))
        {
            i_8 = i_8 + u32(1);
            continue;
        }
        if(there_0 == 0.0f)
        {
            _S185 = true;
        }
        else
        {
            if(s_8.straight_0)
            {
                _S185 = !first_2.straight_0;
            }
            else
            {
                _S185 = false;
            }
        }
        if(_S185)
        {
            first_2 = s_8;
        }
        var _S200 : f32 = there_0 + 1.0f;
        var ink_7 : vec3<f32> = ink_6 + s_8.ink_2;
        if((all((isfinite_0(s_8.light_1)))))
        {
            var _S201 : vec3<f32> = min(s_8.light_1, vec3<f32>(24.0f) * s_8.ink_2);
            var _S202 : f32 = bright_0(_S201);
            sums_0[mine_2] = sums_0[mine_2] + vec4<f32>(_S201, _S202 * _S202);
        }
        there_0 = _S200;
        ink_6 = ink_7;
        i_8 = i_8 + u32(1);
    }
    var light_10 : vec3<f32> = sums_0[mine_2].xyz;
    var square_0 : f32 = sums_0[mine_2].w;
    var k_14 : f32 = 1.0f / max(there_0, 1.0f);
    var x_16 : Dot_0 = Dot_x24init_0(vec2<u32>(u32(0)), u32(0), 0.0f, u32(0), u32(0), u32(0), 0.0f);
    var _S203 : vec3<f32> = vec3<f32>(k_14);
    var _S204 : vec3<f32> = max(ink_6 * _S203, vec3<f32>(0.019999999552965164f));
    x_16.light_0 = packed_0(vec4<f32>(light_10 * _S203 / _S204, 1.0f));
    x_16.facing_0 = facing_2(first_2.n_1);
    if((there_0 > 0.0f))
    {
        _S183 = first_2.far_1;
    }
    else
    {
        _S183 = 1.0e+09f;
    }
    x_16.far_0 = _S183;
    var m_4 : vec2<u32> = f32tof16_0(first_2.moved_1);
    x_16.moved_0 = ((m_4.x) | ((((m_4.y) << (u32(16))))));
    x_16.thing_0 = first_2.thing_1;
    x_16.ink_1 = coloured_0(vec4<f32>(_S204, there_0 / f32(job_0.paths_0)));
    var mean_0 : f32 = bright_0(light_10) * k_14;
    var _S205 : f32 = bright_0(_S204);
    x_16.luck_0 = max(square_0 * k_14 - mean_0 * mean_0, 0.0f) * k_14 / max(_S205 * _S205, 9.9999997473787516e-05f);
    var _S206 : u32 = _S186 * job_0.w_0 + _S184;
    dots_0[_S206].light_0 = x_16.light_0;
    dots_0[_S206].facing_0 = x_16.facing_0;
    dots_0[_S206].far_0 = x_16.far_0;
    dots_0[_S206].moved_0 = x_16.moved_0;
    dots_0[_S206].thing_0 = x_16.thing_0;
    dots_0[_S206].ink_1 = x_16.ink_1;
    dots_0[_S206].luck_0 = x_16.luck_0;
    return;
}

//// keep
struct Eye_std140_0
{
    @align(16) x_0 : vec4<f32>,
    @align(16) y_0 : vec4<f32>,
    @align(16) z_0 : vec4<f32>,
    @align(16) p_0 : vec4<f32>,
};

struct Job_std140_0
{
    @align(16) now_0 : Eye_std140_0,
    @align(16) was_0 : Eye_std140_0,
    @align(16) sky_0 : vec4<f32>,
    @align(16) ground_0 : vec4<f32>,
    @align(16) up_0 : vec4<f32>,
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) paths_0 : u32,
    @align(4) seed_0 : u32,
    @align(16) lamps_0 : u32,
    @align(4) bounces_0 : u32,
    @align(8) step_0 : u32,
    @align(4) first_0 : u32,
    @align(16) moments_0 : u32,
    @align(4) things_0 : u32,
    @align(8) open_0 : f32,
};

@binding(0) @group(0) var<uniform> job_0 : Job_std140_0;
struct Dot_std430_0
{
    @align(8) light_0 : vec2<u32>,
    @align(8) facing_0 : u32,
    @align(4) far_0 : f32,
    @align(8) moved_0 : u32,
    @align(4) thing_0 : u32,
    @align(8) ink_0 : u32,
    @align(4) luck_0 : f32,
};

@binding(8) @group(0) var<storage, read_write> dots_0 : array<Dot_std430_0>;

@binding(11) @group(0) var<storage, read_write> to_0 : array<vec2<u32>>;

@binding(9) @group(0) var<storage, read> before_0 : array<Dot_std430_0>;

@binding(10) @group(0) var<storage, read_write> from_0 : array<vec2<u32>>;

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

fn f16tof32_0( value_1 : vec2<u32>) -> vec2<f32>
{
    var result_1 : vec2<f32>;
    result_1[i32(0)] = (unpack2x16float((value_1[i32(0)])).x);
    result_1[i32(1)] = (unpack2x16float((value_1[i32(1)])).x);
    return result_1;
}

fn f16tof32_1( value_2 : vec4<u32>) -> vec4<f32>
{
    var result_2 : vec4<f32>;
    result_2[i32(0)] = (unpack2x16float((value_2[i32(0)])).x);
    result_2[i32(1)] = (unpack2x16float((value_2[i32(1)])).x);
    result_2[i32(2)] = (unpack2x16float((value_2[i32(2)])).x);
    result_2[i32(3)] = (unpack2x16float((value_2[i32(3)])).x);
    return result_2;
}

fn opened_0( p_1 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_1.x;
    var _S2 : u32 = p_1.y;
    return f16tof32_1(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn bright_0( c_0 : vec3<f32>) -> f32
{
    return dot(c_0, vec3<f32>(0.30000001192092896f, 0.60000002384185791f, 0.10000000149011612f));
}

fn faces_0( u_0 : u32) -> vec3<f32>
{
    var p_2 : vec2<f32> = vec2<f32>(f32((u_0 & (u32(65535)))), f32((u_0 >> (u32(16))))) / vec2<f32>(65535.0f) * vec2<f32>(2.0f) - vec2<f32>(1.0f);
    var _S3 : vec3<f32> = vec3<f32>(p_2, 1.0f - abs(p_2.x) - abs(p_2.y));
    var n_0 : vec3<f32> = _S3;
    var t_0 : f32 = saturate(- _S3.z);
    var _S4 : f32;
    if(((_S3.x) >= 0.0f))
    {
        _S4 = - t_0;
    }
    else
    {
        _S4 = t_0;
    }
    n_0[i32(0)] = n_0[i32(0)] + _S4;
    if(((n_0.y) >= 0.0f))
    {
        _S4 = - t_0;
    }
    else
    {
        _S4 = t_0;
    }
    n_0[i32(1)] = n_0[i32(1)] + _S4;
    return normalize(n_0);
}

fn packed_0( c_1 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_1);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

@compute
@workgroup_size(8, 8, 1)
fn keep(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var most_0 : vec3<f32>;
    var alike_0 : f32;
    var _S5 : u32 = id_0.x;
    var unsure_0 : bool;
    if((_S5 >= (job_0.w_0)))
    {
        unsure_0 = true;
    }
    else
    {
        unsure_0 = ((id_0.y) >= (job_0.h_0));
    }
    if(unsure_0)
    {
        return;
    }
    var _S6 : vec2<i32> = vec2<i32>(id_0.xy);
    var size_0 : vec2<i32> = vec2<i32>(i32(job_0.w_0), i32(job_0.h_0));
    var at_0 : u32 = id_0.y * job_0.w_0 + _S5;
    var x_1 : Dot_std430_0 = dots_0[at_0];
    var c_2 : vec3<f32> = opened_0(dots_0[at_0].light_0).xyz;
    var _S7 : vec3<f32> = vec3<f32>(vec3<i32>(i32(0)));
    if((dots_0[at_0].thing_0) == u32(4294967295))
    {
        to_0[at_0] = x_1.light_0;
        return;
    }
    var most_1 : vec3<f32> = _S7;
    var next_0 : vec3<f32> = _S7;
    var j_0 : i32 = i32(-1);
    var sum_0 : vec3<f32> = _S7;
    var square_0 : vec3<f32> = _S7;
    var alike_1 : f32 = 0.0f;
    var luck_1 : f32 = x_1.luck_0;
    loop
    {
        if((j_0 <= i32(1)))
        {
        }
        else
        {
            break;
        }
        most_0 = most_1;
        var next_1 : vec3<f32> = next_0;
        var i_0 : i32 = i32(-1);
        alike_0 = alike_1;
        var luck_2 : f32 = luck_1;
        loop
        {
            if((i_0 <= i32(1)))
            {
            }
            else
            {
                break;
            }
            var s_0 : vec2<i32> = clamp(_S6 + vec2<i32>(i_0, j_0), vec2<i32>(i32(0)), size_0 - vec2<i32>(i32(1)));
            var y_1 : Dot_std430_0 = dots_0[u32(s_0.y) * job_0.w_0 + u32(s_0.x)];
            var k_0 : vec3<f32> = opened_0(dots_0[u32(s_0.y) * job_0.w_0 + u32(s_0.x)].light_0).xyz;
            var sum_1 : vec3<f32> = sum_0 + k_0;
            var square_1 : vec3<f32> = square_0 + k_0 * k_0;
            if((dots_0[u32(s_0.y) * job_0.w_0 + u32(s_0.x)].thing_0) == (x_1.thing_0))
            {
                if(i_0 != i32(0))
                {
                    unsure_0 = true;
                }
                else
                {
                    unsure_0 = j_0 != i32(0);
                }
            }
            else
            {
                unsure_0 = false;
            }
            if(unsure_0)
            {
                var _S8 : f32 = bright_0(k_0);
                var most_2 : vec3<f32>;
                var next_2 : vec3<f32>;
                if((_S8 > (bright_0(most_0))))
                {
                    most_2 = k_0;
                    next_2 = most_0;
                }
                else
                {
                    if((_S8 > (bright_0(next_1))))
                    {
                        most_2 = k_0;
                    }
                    else
                    {
                        most_2 = next_1;
                    }
                    var _S9 : vec3<f32> = most_2;
                    most_2 = most_0;
                    next_2 = _S9;
                }
                var _S10 : f32 = alike_0 + 1.0f;
                var luck_3 : f32 = luck_2 + y_1.luck_0;
                most_0 = most_2;
                next_1 = next_2;
                alike_0 = _S10;
                luck_2 = luck_3;
            }
            i_0 = i_0 + i32(1);
            sum_0 = sum_1;
            square_0 = square_1;
        }
        var _S11 : i32 = j_0 + i32(1);
        most_1 = most_0;
        next_0 = next_1;
        j_0 = _S11;
        alike_1 = alike_0;
        luck_1 = luck_2;
    }
    if((job_0.paths_0) == u32(1))
    {
        unsure_0 = true;
    }
    else
    {
        unsure_0 = ((sqrt(x_1.luck_0)) > (0.20000000298023224f * bright_0(c_2)));
    }
    if(unsure_0)
    {
        unsure_0 = (alike_1 > 3.0f);
    }
    else
    {
        unsure_0 = false;
    }
    if(unsure_0)
    {
        unsure_0 = ((bright_0(c_2)) > (bright_0(next_0)));
    }
    else
    {
        unsure_0 = false;
    }
    if(unsure_0)
    {
        most_0 = next_0;
    }
    else
    {
        most_0 = c_2;
    }
    var _S12 : vec3<f32> = vec3<f32>(9.0f);
    var many_0 : vec3<f32> = sum_0 / _S12;
    if(((job_0.paths_0) > u32(1)))
    {
        luck_1 = luck_1 / (alike_1 + 1.0f);
    }
    else
    {
        luck_1 = bright_0(max(square_0 / _S12 - many_0 * many_0, _S7));
    }
    var _S13 : vec2<i32> = vec2<i32>(round(f16tof32_0(vec2<u32>(((x_1.moved_0) & (u32(65535))), ((x_1.moved_0) >> (u32(16))))) * vec2<f32>(size_0) + vec2<f32>(_S6)));
    if((job_0.first_0) == u32(0))
    {
        unsure_0 = (all(((_S13 >= vec2<i32>(i32(0))))));
    }
    else
    {
        unsure_0 = false;
    }
    if(unsure_0)
    {
        unsure_0 = (all(((_S13 < size_0))));
    }
    else
    {
        unsure_0 = false;
    }
    if(unsure_0)
    {
        var b_0 : u32 = u32(_S13.y) * job_0.w_0 + u32(_S13.x);
        var y_2 : Dot_std430_0 = before_0[b_0];
        if((y_2.thing_0) == (x_1.thing_0))
        {
            unsure_0 = ((dot(faces_0(y_2.facing_0), faces_0(x_1.facing_0))) > 0.80000001192092896f);
        }
        else
        {
            unsure_0 = false;
        }
        if(unsure_0)
        {
            var sum_2 : vec3<f32> = sum_0 / _S12;
            var wide_0 : vec3<f32> = sqrt(max(square_0 / _S12 - sum_2 * sum_2, _S7)) * vec3<f32>(2.5f) + vec3<f32>(0.019999999552965164f);
            var old_0 : vec4<f32> = opened_0(from_0[b_0]);
            var _S14 : f32 = min(old_0.w + 1.0f, 24.0f);
            var _S15 : vec3<f32> = mix(clamp(old_0.xyz, sum_2 - wide_0, sum_2 + wide_0), most_0, vec3<f32>((1.0f / _S14)));
            alike_0 = _S14;
            most_0 = _S15;
        }
        else
        {
            alike_0 = 1.0f;
        }
    }
    else
    {
        alike_0 = 1.0f;
    }
    dots_0[at_0].moved_0 = (bitcast<u32>((sqrt(luck_1 / alike_0))));
    to_0[at_0] = packed_0(vec4<f32>(most_0, alike_0));
    return;
}

//// share
struct Eye_std140_0
{
    @align(16) x_0 : vec4<f32>,
    @align(16) y_0 : vec4<f32>,
    @align(16) z_0 : vec4<f32>,
    @align(16) p_0 : vec4<f32>,
};

struct Job_std140_0
{
    @align(16) now_0 : Eye_std140_0,
    @align(16) was_0 : Eye_std140_0,
    @align(16) sky_0 : vec4<f32>,
    @align(16) ground_0 : vec4<f32>,
    @align(16) up_0 : vec4<f32>,
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) paths_0 : u32,
    @align(4) seed_0 : u32,
    @align(16) lamps_0 : u32,
    @align(4) bounces_0 : u32,
    @align(8) step_0 : u32,
    @align(4) first_0 : u32,
    @align(16) moments_0 : u32,
    @align(4) things_0 : u32,
    @align(8) open_0 : f32,
};

@binding(0) @group(0) var<uniform> job_0 : Job_std140_0;
struct Dot_std430_0
{
    @align(8) light_0 : vec2<u32>,
    @align(8) facing_0 : u32,
    @align(4) far_0 : f32,
    @align(8) moved_0 : u32,
    @align(4) thing_0 : u32,
    @align(8) ink_0 : u32,
    @align(4) luck_0 : f32,
};

@binding(8) @group(0) var<storage, read_write> dots_0 : array<Dot_std430_0>;

@binding(10) @group(0) var<storage, read_write> from_0 : array<vec2<u32>>;

@binding(11) @group(0) var<storage, read_write> to_0 : array<vec2<u32>>;

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

const near_0 : array<f32, i32(3)> = array<f32, i32(3)>( 0.375f, 0.25f, 0.0625f );
fn f16tof32_0( value_1 : vec4<u32>) -> vec4<f32>
{
    var result_1 : vec4<f32>;
    result_1[i32(0)] = (unpack2x16float((value_1[i32(0)])).x);
    result_1[i32(1)] = (unpack2x16float((value_1[i32(1)])).x);
    result_1[i32(2)] = (unpack2x16float((value_1[i32(2)])).x);
    result_1[i32(3)] = (unpack2x16float((value_1[i32(3)])).x);
    return result_1;
}

fn opened_0( p_1 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_1.x;
    var _S2 : u32 = p_1.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn faces_0( u_0 : u32) -> vec3<f32>
{
    var p_2 : vec2<f32> = vec2<f32>(f32((u_0 & (u32(65535)))), f32((u_0 >> (u32(16))))) / vec2<f32>(65535.0f) * vec2<f32>(2.0f) - vec2<f32>(1.0f);
    var _S3 : vec3<f32> = vec3<f32>(p_2, 1.0f - abs(p_2.x) - abs(p_2.y));
    var n_0 : vec3<f32> = _S3;
    var t_0 : f32 = saturate(- _S3.z);
    var _S4 : f32;
    if(((_S3.x) >= 0.0f))
    {
        _S4 = - t_0;
    }
    else
    {
        _S4 = t_0;
    }
    n_0[i32(0)] = n_0[i32(0)] + _S4;
    if(((n_0.y) >= 0.0f))
    {
        _S4 = - t_0;
    }
    else
    {
        _S4 = t_0;
    }
    n_0[i32(1)] = n_0[i32(1)] + _S4;
    return normalize(n_0);
}

fn bright_0( c_0 : vec3<f32>) -> f32
{
    return dot(c_0, vec3<f32>(0.30000001192092896f, 0.60000002384185791f, 0.10000000149011612f));
}

fn packed_0( c_1 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_1);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

@compute
@workgroup_size(8, 8, 1)
fn share(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var _S5 : u32 = id_0.x;
    var _S6 : bool;
    if((_S5 >= (job_0.w_0)))
    {
        _S6 = true;
    }
    else
    {
        _S6 = ((id_0.y) >= (job_0.h_0));
    }
    if(_S6)
    {
        return;
    }
    var _S7 : vec2<i32> = vec2<i32>(id_0.xy);
    var _S8 : vec2<i32> = vec2<i32>(i32(job_0.w_0), i32(job_0.h_0));
    var at_0 : u32 = id_0.y * job_0.w_0 + _S5;
    var x_1 : Dot_std430_0 = dots_0[at_0];
    var c_2 : vec4<f32> = opened_0(from_0[at_0]);
    if((dots_0[at_0].thing_0) == u32(4294967295))
    {
        to_0[at_0] = from_0[at_0];
        return;
    }
    var _S9 : vec3<f32> = faces_0(x_1.facing_0);
    var _S10 : vec3<f32> = c_2.xyz;
    var _S11 : vec3<f32> = _S10 * vec3<f32>(0.140625f);
    var l_0 : f32 = bright_0(_S10);
    var _S12 : f32 = 4.0f * (bitcast<f32>((x_1.moved_0))) / sqrt(f32(job_0.step_0)) + 0.0099999997764825821f * l_0 + 9.9999997473787516e-05f;
    var j_0 : i32 = i32(-2);
    var sum_0 : vec3<f32> = _S11;
    var all_0 : f32 = 0.140625f;
    loop
    {
        if((j_0 <= i32(2)))
        {
        }
        else
        {
            break;
        }
        var i_0 : i32 = i32(-2);
        var sum_1 : vec3<f32> = sum_0;
        var all_1 : f32 = all_0;
        loop
        {
            if((i_0 <= i32(2)))
            {
            }
            else
            {
                break;
            }
            var q_0 : vec2<i32> = _S7 + vec2<i32>(i_0, j_0) * vec2<i32>(i32(job_0.step_0));
            if(i_0 == i32(0))
            {
                _S6 = j_0 == i32(0);
            }
            else
            {
                _S6 = false;
            }
            var _S13 : bool;
            if(_S6)
            {
                _S13 = true;
            }
            else
            {
                _S13 = (any(((q_0 < vec2<i32>(i32(0))))));
            }
            var _S14 : bool;
            if(_S13)
            {
                _S14 = true;
            }
            else
            {
                _S14 = (any(((q_0 >= _S8))));
            }
            if(_S14)
            {
                i_0 = i_0 + i32(1);
                continue;
            }
            var k_0 : u32 = u32(q_0.y) * job_0.w_0 + u32(q_0.x);
            var y_1 : Dot_std430_0 = dots_0[k_0];
            if((dots_0[k_0].thing_0) != (x_1.thing_0))
            {
                i_0 = i_0 + i32(1);
                continue;
            }
            var d_0 : vec3<f32> = opened_0(from_0[k_0]).xyz;
            var w_1 : f32 = near_0[abs(i_0)] * near_0[abs(j_0)] * pow(saturate(dot(_S9, faces_0(y_1.facing_0))), 64.0f) * exp(- abs(x_1.far_0 - y_1.far_0) / (x_1.far_0 * 0.019999999552965164f * f32(job_0.step_0) + 9.9999997473787516e-05f) - abs(l_0 - bright_0(d_0)) / _S12);
            var all_2 : f32 = all_1 + w_1;
            sum_1 = sum_1 + d_0 * vec3<f32>(w_1);
            all_1 = all_2;
            i_0 = i_0 + i32(1);
        }
        j_0 = j_0 + i32(1);
        sum_0 = sum_1;
        all_0 = all_1;
    }
    to_0[at_0] = packed_0(vec4<f32>(sum_0 / vec3<f32>(all_0), c_2.w));
    return;
}

//// show
struct Eye_std140_0
{
    @align(16) x_0 : vec4<f32>,
    @align(16) y_0 : vec4<f32>,
    @align(16) z_0 : vec4<f32>,
    @align(16) p_0 : vec4<f32>,
};

struct Job_std140_0
{
    @align(16) now_0 : Eye_std140_0,
    @align(16) was_0 : Eye_std140_0,
    @align(16) sky_0 : vec4<f32>,
    @align(16) ground_0 : vec4<f32>,
    @align(16) up_0 : vec4<f32>,
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) paths_0 : u32,
    @align(4) seed_0 : u32,
    @align(16) lamps_0 : u32,
    @align(4) bounces_0 : u32,
    @align(8) step_0 : u32,
    @align(4) first_0 : u32,
    @align(16) moments_0 : u32,
    @align(4) things_0 : u32,
    @align(8) open_0 : f32,
};

@binding(0) @group(0) var<uniform> job_0 : Job_std140_0;
struct Dot_std430_0
{
    @align(8) light_0 : vec2<u32>,
    @align(8) facing_0 : u32,
    @align(4) far_0 : f32,
    @align(8) moved_0 : u32,
    @align(4) thing_0 : u32,
    @align(8) ink_0 : u32,
    @align(4) luck_0 : f32,
};

@binding(8) @group(0) var<storage, read_write> dots_0 : array<Dot_std430_0>;

@binding(10) @group(0) var<storage, read_write> from_0 : array<vec2<u32>>;

@binding(12) @group(0) var shown_0 : texture_storage_2d<rgba16float, write>;

@binding(13) @group(0) var depth_0 : texture_storage_2d<r32float, write>;

fn f16tof32_0( value_0 : vec4<u32>) -> vec4<f32>
{
    var result_0 : vec4<f32>;
    result_0[i32(0)] = (unpack2x16float((value_0[i32(0)])).x);
    result_0[i32(1)] = (unpack2x16float((value_0[i32(1)])).x);
    result_0[i32(2)] = (unpack2x16float((value_0[i32(2)])).x);
    result_0[i32(3)] = (unpack2x16float((value_0[i32(3)])).x);
    return result_0;
}

fn colour_0( u_0 : u32) -> vec4<f32>
{
    var c_0 : vec4<f32> = vec4<f32>(f32((u_0 & (u32(255)))), f32((((u_0 >> (u32(8)))) & (u32(255)))), f32((((u_0 >> (u32(16)))) & (u32(255)))), f32((u_0 >> (u32(24))))) / vec4<f32>(255.0f);
    return c_0 * c_0;
}

fn opened_0( p_1 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_1.x;
    var _S2 : u32 = p_1.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn away_0( id_0 : vec2<u32>,  x_1 : ptr<function, Dot_std430_0>) -> f32
{
    var q_0 : vec2<f32> = (vec2<f32>(id_0) + vec2<f32>(0.5f)) / vec2<f32>(f32(job_0.w_0), f32(job_0.h_0)) * vec2<f32>(2.0f) - vec2<f32>(1.0f);
    var _S3 : f32;
    if(((*x_1).thing_0) == u32(4294967295))
    {
        _S3 = 1.0e+09f;
    }
    else
    {
        _S3 = (*x_1).far_0 / length(vec3<f32>(q_0.x * job_0.now_0.x_0.w, q_0.y * job_0.now_0.y_0.w, 1.0f));
    }
    return _S3;
}

@compute
@workgroup_size(8, 8, 1)
fn show(@builtin(global_invocation_id) id_1 : vec3<u32>)
{
    var _S4 : u32 = id_1.x;
    var _S5 : bool;
    if((_S4 >= (job_0.w_0)))
    {
        _S5 = true;
    }
    else
    {
        _S5 = ((id_1.y) >= (job_0.h_0));
    }
    if(_S5)
    {
        return;
    }
    var at_0 : u32 = id_1.y * job_0.w_0 + _S4;
    var _S6 : Dot_std430_0 = dots_0[at_0];
    var ink_1 : vec4<f32> = colour_0(_S6.ink_0);
    var _S7 : vec2<u32> = id_1.xy;
    textureStore((shown_0), (_S7), (vec4<f32>(opened_0(from_0[at_0]).xyz * ink_1.xyz, ink_1.w)));
    var _S8 : f32 = away_0(_S7, &(_S6));
    textureStore((depth_0), (_S7), vec4<f32>((_S8), 0, 0, 1));
    return;
}

