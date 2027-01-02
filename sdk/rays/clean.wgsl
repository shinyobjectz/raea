//// parts
struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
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

@binding(15) @group(0) var<storage, read_write> exposure_0 : array<f32>;

fn f16tof32_0( value_0 : vec4<u32>) -> vec4<f32>
{
    var result_0 : vec4<f32>;
    result_0[i32(0)] = (unpack2x16float((value_0[i32(0)])).x);
    result_0[i32(1)] = (unpack2x16float((value_0[i32(1)])).x);
    result_0[i32(2)] = (unpack2x16float((value_0[i32(2)])).x);
    result_0[i32(3)] = (unpack2x16float((value_0[i32(3)])).x);
    return result_0;
}

fn opened_0( p_0 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_0.x;
    var _S2 : u32 = p_0.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn colour_0( u_0 : u32) -> vec4<f32>
{
    var c_0 : vec4<f32> = vec4<f32>(f32((u_0 & (u32(255)))), f32((((u_0 >> (u32(8)))) & (u32(255)))), f32((((u_0 >> (u32(16)))) & (u32(255)))), f32((u_0 >> (u32(24))))) / vec4<f32>(255.0f);
    return c_0 * c_0;
}

fn inked_0( x_1 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    return max(colour_0((*x_1).ink_0).xyz, vec3<f32>(0.019999999552965164f));
}

fn seen_0( x_2 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    var _S3 : vec3<f32>;
    if(((*x_2).thing_0) != u32(4294967295))
    {
        var _S4 : vec3<f32> = max(opened_0((*x_2).light_0).xyz, vec3<f32>(vec3<i32>(i32(0))));
        var _S5 : vec3<f32> = inked_0(&((*x_2)));
        _S3 = _S4 * _S5;
    }
    else
    {
        _S3 = vec3<f32>(vec3<i32>(i32(0)));
    }
    return _S3;
}

@compute
@workgroup_size(8, 8, 1)
fn parts(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var _S6 : u32;
    var size_0 : vec2<u32> = vec2<u32>(layer_0.W_0, layer_0.H_0);
    var many_0 : vec2<u32> = (size_0 + vec2<u32>(u32(15))) / vec2<u32>(u32(16));
    var _S7 : vec2<u32> = id_0.xy;
    if((any(((_S7 >= many_0)))))
    {
        return;
    }
    var from_0 : vec2<u32> = _S7 * size_0 / many_0;
    var to_0 : vec2<u32> = (_S7 + vec2<u32>(u32(1))) * size_0 / many_0;
    var _S8 : u32 = from_0.y;
    var y_1 : u32 = _S8;
    var sum_0 : f32 = 0.0f;
    loop
    {
        var _S9 : u32 = to_0.y;
        _S6 = _S9;
        if((y_1 < _S9))
        {
        }
        else
        {
            break;
        }
        var x_3 : u32 = from_0.x;
        loop
        {
            if((x_3 < (to_0.x)))
            {
            }
            else
            {
                break;
            }
            var _S10 : Dot_std430_0 = dots_0[y_1 * layer_0.W_0 + x_3];
            var _S11 : vec3<f32> = seen_0(&(_S10));
            var sum_1 : f32 = sum_0 + dot(_S11, vec3<f32>(0.21267099678516388f, 0.71516001224517822f, 0.072168998420238495f));
            x_3 = x_3 + u32(1);
            sum_0 = sum_1;
        }
        y_1 = y_1 + u32(1);
    }
    exposure_0[u32(1) + id_0.y * many_0.x + id_0.x] = sum_0 / f32((to_0.x - from_0.x) * (_S6 - _S8));
    return;
}

//// expose
struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(15) @group(0) var<storage, read_write> exposure_0 : array<f32>;

@compute
@workgroup_size(1, 1, 1)
fn expose()
{
    var _S1 : vec2<u32> = (vec2<u32>(layer_0.W_0, layer_0.H_0) + vec2<u32>(u32(15))) / vec2<u32>(u32(16));
    var i_0 : u32 = u32(1);
    var sum_0 : f32 = 0.0f;
    var n_0 : f32 = 0.0f;
    loop
    {
        if((i_0 <= (_S1.x * _S1.y)))
        {
        }
        else
        {
            break;
        }
        if((exposure_0[i_0] > 9.99999993922529029e-09f))
        {
            var _S2 : f32 = n_0 + 1.0f;
            sum_0 = sum_0 + log2(exposure_0[i_0]);
            n_0 = _S2;
        }
        i_0 = i_0 + u32(1);
    }
    if((n_0 > 0.0f))
    {
        sum_0 = 0.18000000715255737f / exp2(sum_0 / n_0);
    }
    else
    {
        sum_0 = 1.0f;
    }
    exposure_0[i32(0)] = sum_0;
    return;
}

//// enter
struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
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

@binding(15) @group(0) var<storage, read_write> exposure_0 : array<f32>;

@binding(20) @group(0) var<storage, read_write> sizes_0 : array<vec2<u32>>;

@binding(16) @group(0) var<storage, read> numbers_0 : array<vec2<u32>>;

@binding(19) @group(0) var<storage, read_write> gives_1 : array<vec2<u32>>;

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

fn f16tof32_0( value_1 : vec4<u32>) -> vec4<f32>
{
    var result_1 : vec4<f32>;
    result_1[i32(0)] = (unpack2x16float((value_1[i32(0)])).x);
    result_1[i32(1)] = (unpack2x16float((value_1[i32(1)])).x);
    result_1[i32(2)] = (unpack2x16float((value_1[i32(2)])).x);
    result_1[i32(3)] = (unpack2x16float((value_1[i32(3)])).x);
    return result_1;
}

fn opened_0( p_0 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_0.x;
    var _S2 : u32 = p_0.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn colour_0( u_0 : u32) -> vec4<f32>
{
    var c_0 : vec4<f32> = vec4<f32>(f32((u_0 & (u32(255)))), f32((((u_0 >> (u32(8)))) & (u32(255)))), f32((((u_0 >> (u32(16)))) & (u32(255)))), f32((u_0 >> (u32(24))))) / vec4<f32>(255.0f);
    return c_0 * c_0;
}

fn inked_0( x_1 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    return max(colour_0((*x_1).ink_0).xyz, vec3<f32>(0.019999999552965164f));
}

fn seen_0( x_2 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    var _S3 : vec3<f32>;
    if(((*x_2).thing_0) != u32(4294967295))
    {
        var _S4 : vec3<f32> = max(opened_0((*x_2).light_0).xyz, vec3<f32>(vec3<i32>(i32(0))));
        var _S5 : vec3<f32> = inked_0(&((*x_2)));
        _S3 = _S4 * _S5;
    }
    else
    {
        _S3 = vec3<f32>(vec3<i32>(i32(0)));
    }
    return _S3;
}

fn faces_0( u_1 : u32) -> vec3<f32>
{
    var p_1 : vec2<f32> = vec2<f32>(f32((u_1 & (u32(65535)))), f32((u_1 >> (u32(16))))) / vec2<f32>(65535.0f) * vec2<f32>(2.0f) - vec2<f32>(1.0f);
    var _S6 : vec3<f32> = vec3<f32>(p_1, 1.0f - abs(p_1.x) - abs(p_1.y));
    var n_0 : vec3<f32> = _S6;
    var t_1 : f32 = saturate(- _S6.z);
    var _S7 : f32;
    if(((_S6.x) >= 0.0f))
    {
        _S7 = - t_1;
    }
    else
    {
        _S7 = t_1;
    }
    n_0[i32(0)] = n_0[i32(0)] + _S7;
    if(((n_0.y) >= 0.0f))
    {
        _S7 = - t_1;
    }
    else
    {
        _S7 = t_1;
    }
    n_0[i32(1)] = n_0[i32(1)] + _S7;
    return normalize(n_0);
}

fn packed_0( c_1 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_1);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

fn keep4_0( f_0 : vec4<f32>) -> vec2<u32>
{
    return packed_0(f_0);
}

fn even_0( y_1 : f32) -> f32
{
    var _S8 : f32;
    if((y_1 <= 1.57945760292932391e-06f))
    {
        _S8 = 1412.837646484375f * y_1;
    }
    else
    {
        if((y_1 <= 0.032208763062953949f))
        {
            _S8 = 1.6459317207336426f * pow(y_1, 0.43138498067855835f) - 0.0029413960874080658f;
        }
        else
        {
            _S8 = 0.19265325367450714f * log(y_1 + 0.0062602609395980835f) + 0.99862015247344971f;
        }
    }
    return _S8 / (0.19265325367450714f * log(65504.0078125f) + 0.99862015247344971f);
}

fn read_0( k_0 : vec2<u32>) -> vec4<f32>
{
    return opened_0(k_0);
}

fn settled_0( v_0 : vec4<f32>) -> vec4<f32>
{
    return clamp(round(v_0), vec4<f32>(vec4<i32>(i32(0))), vec4<f32>(vec4<i32>(i32(255))));
}

var<private> four_0 : array<array<f32, i32(32)>, i32(4)>;

fn asks_0( size_0 : vec2<u32>,  p_2 : vec2<u32>,  n_1 : u32,  v_1 : vec4<f32>)
{
    gives_1[(p_2.y * size_0.x + p_2.x) * u32(32) + n_1] = keep4_0(v_1);
    return;
}

@compute
@workgroup_size(8, 8, 1)
fn enter(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var i_0 : u32;
    var k_1 : u32;
    var m_0 : u32;
    var e_0 : u32;
    var v_2 : vec4<f32>;
    var _S9 : vec2<u32> = vec2<u32>(u32(2));
    var half_1 : vec2<u32> = vec2<u32>(layer_0.w_0, layer_0.h_0) / _S9;
    var _S10 : vec2<u32> = id_0.xy;
    if((any(((_S10 >= half_1)))))
    {
        return;
    }
    var q_0 : u32 = u32(0);
    loop
    {
        if((q_0 < u32(4)))
        {
        }
        else
        {
            break;
        }
        var at_0 : vec2<u32> = _S10 * _S9 + vec2<u32>((q_0 & (u32(1))), (q_0 >> (u32(1))));
        var _S11 : vec2<u32> = min(at_0 + vec2<u32>(layer_0.x_0, layer_0.y_0), vec2<u32>(layer_0.W_0, layer_0.H_0) - vec2<u32>(u32(1)));
        var _S12 : Dot_std430_0 = dots_0[_S11.y * layer_0.W_0 + _S11.x];
        var there_0 : bool = (_S12.thing_0) != u32(4294967295);
        var _S13 : vec3<f32> = seen_0(&(_S12));
        var _S14 : vec3<f32> = min(_S13 * vec3<f32>(exposure_0[i32(0)]), vec3<f32>(vec3<i32>(i32(60000))));
        var ink_1 : vec3<f32>;
        if(there_0)
        {
            var _S15 : vec3<f32> = inked_0(&(_S12));
            ink_1 = _S15;
        }
        else
        {
            ink_1 = vec3<f32>(vec3<i32>(i32(0)));
        }
        var _S16 : vec3<f32>;
        if(there_0)
        {
            _S16 = faces_0(_S12.facing_0);
        }
        else
        {
            _S16 = vec3<f32>(vec3<i32>(i32(0)));
        }
        var _S17 : vec3<f32> = vec3<f32>(0.5f);
        var n_2 : vec3<f32> = _S16 * _S17 + _S17;
        sizes_0[at_0.y * layer_0.w_0 + at_0.x] = keep4_0(vec4<f32>(_S14, 1.0f));
        var _S18 : array<vec4<f32>, i32(3)> = array<vec4<f32>, i32(3)>( vec4<f32>(even_0(_S14.x), even_0(_S14.y), even_0(_S14.z), ink_1.x), vec4<f32>(ink_1.yz, n_2.xy), vec4<f32>(n_2.z, 0.0f, 0.0f, 0.0f) );
        var y_2 : array<vec4<f32>, i32(16)>;
        i_0 = u32(0);
        var k_2 : u32 = u32(16);
        loop
        {
            if((i_0 < u32(16)))
            {
            }
            else
            {
                break;
            }
            var _S19 : vec4<f32> = read_0(numbers_0[i_0]);
            m_0 = u32(0);
            k_1 = k_2;
            v_2 = _S19;
            loop
            {
                if((m_0 < u32(3)))
                {
                }
                else
                {
                    break;
                }
                e_0 = u32(0);
                loop
                {
                    if((e_0 < u32(4)))
                    {
                    }
                    else
                    {
                        break;
                    }
                    var _S20 : u32 = k_1 + u32(1);
                    var v_3 : vec4<f32> = v_2 + read_0(numbers_0[k_1]) * vec4<f32>(_S18[m_0][e_0]);
                    e_0 = e_0 + u32(1);
                    k_1 = _S20;
                    v_2 = v_3;
                }
                m_0 = m_0 + u32(1);
            }
            y_2[i_0] = max(v_2, vec4<f32>(vec4<i32>(i32(0))));
            i_0 = i_0 + u32(1);
            k_2 = k_1;
        }
        var k_3 : u32 = k_2 + u32(8);
        var i_1 : u32 = u32(0);
        k_1 = k_3;
        loop
        {
            if((i_1 < u32(8)))
            {
            }
            else
            {
                break;
            }
            var _S21 : vec4<f32> = read_0(numbers_0[k_2 + i_1]);
            m_0 = u32(0);
            v_2 = _S21;
            loop
            {
                if((m_0 < u32(16)))
                {
                }
                else
                {
                    break;
                }
                e_0 = u32(0);
                var k_4 : u32 = k_1;
                loop
                {
                    if((e_0 < u32(4)))
                    {
                    }
                    else
                    {
                        break;
                    }
                    var _S22 : u32 = k_4 + u32(1);
                    var v_4 : vec4<f32> = v_2 + read_0(numbers_0[k_4]) * vec4<f32>(y_2[m_0][e_0]);
                    e_0 = e_0 + u32(1);
                    k_4 = _S22;
                    v_2 = v_4;
                }
                m_0 = m_0 + u32(1);
                k_1 = k_4;
            }
            var _S23 : vec4<f32> = settled_0(v_2);
            e_0 = u32(0);
            loop
            {
                if((e_0 < u32(4)))
                {
                }
                else
                {
                    break;
                }
                four_0[q_0][i_1 * u32(4) + e_0] = _S23[e_0];
                e_0 = e_0 + u32(1);
            }
            i_1 = i_1 + u32(1);
        }
        q_0 = q_0 + u32(1);
    }
    i_0 = u32(0);
    loop
    {
        if((i_0 < u32(32)))
        {
        }
        else
        {
            break;
        }
        asks_0(half_1, _S10, i_0, vec4<f32>(four_0[i32(0)][i_0], four_0[i32(1)][i_0], four_0[i32(2)][i_0], four_0[i32(3)][i_0]));
        i_0 = i_0 + u32(1);
    }
    return;
}

//// halve
struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(20) @group(0) var<storage, read_write> sizes_0 : array<vec2<u32>>;

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

fn f16tof32_0( value_1 : vec4<u32>) -> vec4<f32>
{
    var result_1 : vec4<f32>;
    result_1[i32(0)] = (unpack2x16float((value_1[i32(0)])).x);
    result_1[i32(1)] = (unpack2x16float((value_1[i32(1)])).x);
    result_1[i32(2)] = (unpack2x16float((value_1[i32(2)])).x);
    result_1[i32(3)] = (unpack2x16float((value_1[i32(3)])).x);
    return result_1;
}

fn begins_0( level_0 : u32) -> u32
{
    var i_0 : u32 = u32(0);
    var n_0 : u32 = u32(0);
    loop
    {
        if((i_0 < level_0))
        {
        }
        else
        {
            break;
        }
        var n_1 : u32 = n_0 + (((layer_0.w_0) >> (i_0))) * (((layer_0.h_0) >> (i_0)));
        i_0 = i_0 + u32(1);
        n_0 = n_1;
    }
    return n_0;
}

fn opened_0( p_0 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_0.x;
    var _S2 : u32 = p_0.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn read_0( k_0 : vec2<u32>) -> vec4<f32>
{
    return opened_0(k_0);
}

fn packed_0( c_0 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_0);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

fn keep4_0( f_0 : vec4<f32>) -> vec2<u32>
{
    return packed_0(f_0);
}

@compute
@workgroup_size(8, 8, 1)
fn halve(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var l_1 : u32 = layer_0.last_0;
    var w_1 : u32 = ((layer_0.w_0) >> ((layer_0.last_0)));
    var _S3 : u32 = layer_0.last_0 - u32(1);
    var up_0 : u32 = ((layer_0.w_0) >> (_S3));
    var _S4 : u32 = id_0.x;
    var _S5 : bool;
    if((_S4 >= w_1))
    {
        _S5 = true;
    }
    else
    {
        _S5 = ((id_0.y) >= (((layer_0.h_0) >> (l_1))));
    }
    if(_S5)
    {
        return;
    }
    var _S6 : u32 = id_0.y;
    var at_0 : u32 = begins_0(_S3) + _S6 * u32(2) * up_0 + _S4 * u32(2);
    var _S7 : u32 = at_0 + up_0;
    sizes_0[begins_0(l_1) + _S6 * w_1 + _S4] = keep4_0((read_0(sizes_0[at_0]) + read_0(sizes_0[at_0 + u32(1)]) + read_0(sizes_0[_S7]) + read_0(sizes_0[_S7 + u32(1)])) * vec4<f32>(0.25f));
    return;
}

//// gather
struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(17) @group(0) var<storage, read_write> a_0 : array<vec2<u32>>;

@binding(20) @group(0) var<storage, read_write> sizes_0 : array<vec2<u32>>;

@binding(21) @group(0) var<storage, read_write> cleaned_0 : array<vec2<u32>>;

@binding(15) @group(0) var<storage, read_write> exposure_0 : array<f32>;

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

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

fn f16tof32_0( value_1 : vec4<u32>) -> vec4<f32>
{
    var result_1 : vec4<f32>;
    result_1[i32(0)] = (unpack2x16float((value_1[i32(0)])).x);
    result_1[i32(1)] = (unpack2x16float((value_1[i32(1)])).x);
    result_1[i32(2)] = (unpack2x16float((value_1[i32(2)])).x);
    result_1[i32(3)] = (unpack2x16float((value_1[i32(3)])).x);
    return result_1;
}

fn begins_0( level_0 : u32) -> u32
{
    var i_0 : u32 = u32(0);
    var n_0 : u32 = u32(0);
    loop
    {
        if((i_0 < level_0))
        {
        }
        else
        {
            break;
        }
        var n_1 : u32 = n_0 + (((layer_0.w_0) >> (i_0))) * (((layer_0.h_0) >> (i_0)));
        i_0 = i_0 + u32(1);
        n_0 = n_1;
    }
    return n_0;
}

fn opened_0( p_0 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_0.x;
    var _S2 : u32 = p_0.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn read_0( k_0 : vec2<u32>) -> vec4<f32>
{
    return opened_0(k_0);
}

fn answer_0( size_0 : vec2<u32>,  p_1 : vec2<u32>,  n_2 : u32) -> f32
{
    var _S3 : u32 = p_1.y;
    var _S4 : u32 = p_1.x;
    return read_0(a_0[(_S3 / u32(2) * size_0.x + _S4 / u32(2)) * layer_0.left_0 + n_2])[((_S3 & (u32(1)))) * u32(2) + ((_S4 & (u32(1))))];
}

fn packed_0( c_0 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_0);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

fn keep4_0( f_0 : vec4<f32>) -> vec2<u32>
{
    return packed_0(f_0);
}

fn colour_0( u_0 : u32) -> vec4<f32>
{
    var c_1 : vec4<f32> = vec4<f32>(f32((u_0 & (u32(255)))), f32((((u_0 >> (u32(8)))) & (u32(255)))), f32((((u_0 >> (u32(16)))) & (u32(255)))), f32((u_0 >> (u32(24))))) / vec4<f32>(255.0f);
    return c_1 * c_1;
}

fn inked_0( x_1 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    return max(colour_0((*x_1).ink_0).xyz, vec3<f32>(0.019999999552965164f));
}

@compute
@workgroup_size(8, 8, 1)
fn gather(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var l_1 : u32 = layer_0.last_0;
    var w_1 : vec2<i32> = (vec2<i32>(i32(layer_0.w_0), i32(layer_0.h_0)) >> (vec2<u32>(layer_0.last_0)));
    var _S5 : vec2<i32> = vec2<i32>(i32(2));
    var low_0 : vec2<i32> = w_1 / _S5;
    var _S6 : vec2<u32> = id_0.xy;
    var _S7 : vec2<i32> = vec2<i32>(_S6);
    if((any(((_S7 >= w_1)))))
    {
        return;
    }
    var p_2 : vec2<u32> = _S6 + vec2<u32>(layer_0.x_0, layer_0.y_0);
    var _S8 : bool;
    if(l_1 == u32(0))
    {
        if((any(((p_2 < vec2<u32>(layer_0.l_0, layer_0.t_0))))))
        {
            _S8 = true;
        }
        else
        {
            _S8 = (any(((p_2 >= vec2<u32>(layer_0.r_0, layer_0.b_0)))));
        }
    }
    else
    {
        _S8 = false;
    }
    if(_S8)
    {
        return;
    }
    var own_0 : u32 = begins_0(l_1);
    var _S9 : vec3<f32> = vec3<f32>(vec3<i32>(i32(0)));
    var i_1 : u32 = u32(0);
    var sum_0 : f32 = 0.0f;
    var c_2 : vec3<f32> = _S9;
    loop
    {
        if((i_1 < u32(25)))
        {
        }
        else
        {
            break;
        }
        var q_0 : vec2<i32> = clamp(_S7 + vec2<i32>(i32(i_1 % u32(5)), i32(i_1 / u32(5))) - _S5, vec2<i32>(i32(0)), w_1 - vec2<i32>(i32(1)));
        var k_1 : f32 = exp(answer_0(vec2<u32>(low_0), _S6, i_1));
        var sum_1 : f32 = sum_0 + k_1;
        var c_3 : vec3<f32> = c_2 + vec3<f32>(k_1) * read_0(sizes_0[own_0 + u32(q_0.y * w_1.x) + u32(q_0.x)]).xyz;
        i_1 = i_1 + u32(1);
        sum_0 = sum_1;
        c_2 = c_3;
    }
    var c_4 : vec3<f32> = c_2 / vec3<f32>(sum_0);
    if((l_1 < u32(4)))
    {
        var _S10 : u32 = begins_0(l_1 + u32(1));
        i_1 = u32(0);
        sum_0 = 0.0f;
        var u_1 : vec3<f32> = _S9;
        loop
        {
            if((i_1 < u32(4)))
            {
            }
            else
            {
                break;
            }
            var _S11 : vec2<i32> = vec2<i32>(i32(1));
            var _S12 : vec2<i32> = (_S7 + _S11) / _S5;
            var q_1 : vec2<i32> = clamp(_S12 - _S11 + vec2<i32>(i32((i_1 & (u32(1)))), i32((i_1 >> (u32(1))))), vec2<i32>(i32(0)), low_0 - _S11);
            var k_2 : f32 = exp(answer_0(vec2<u32>(low_0), _S6, u32(25) + i_1));
            var sum_2 : f32 = sum_0 + k_2;
            var u_2 : vec3<f32> = u_1 + vec3<f32>(k_2) * read_0(cleaned_0[_S10 + u32(q_1.y * low_0.x) + u32(q_1.x)]).xyz;
            i_1 = i_1 + u32(1);
            sum_0 = sum_2;
            u_1 = u_2;
        }
        c_2 = mix(c_4, u_1 / vec3<f32>(sum_0), vec3<f32>((1.0f / (1.0f + exp(- answer_0(vec2<u32>(low_0), _S6, u32(29)))))));
    }
    else
    {
        c_2 = c_4;
    }
    if((l_1 > u32(0)))
    {
        cleaned_0[own_0 + id_0.y * u32(w_1.x) + id_0.x] = keep4_0(vec4<f32>(c_2, 1.0f));
        return;
    }
    var at_0 : u32 = p_2.y * layer_0.W_0 + p_2.x;
    var _S13 : Dot_std430_0 = dots_0[at_0];
    var _S14 : vec3<f32> = inked_0(&(_S13));
    to_0[at_0] = packed_0(vec4<f32>(c_2 / (vec3<f32>(exposure_0[i32(0)]) * _S14), 1.0f));
    return;
}

//// fold
struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(16) @group(0) var<storage, read> numbers_0 : array<vec2<u32>>;

@binding(17) @group(0) var<storage, read_write> a_0 : array<vec2<u32>>;

@binding(18) @group(0) var<storage, read_write> b_1 : array<vec2<u32>>;

@binding(19) @group(0) var<storage, read_write> gives_1 : array<vec2<u32>>;

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

fn f16tof32_0( value_1 : vec4<u32>) -> vec4<f32>
{
    var result_1 : vec4<f32>;
    result_1[i32(0)] = (unpack2x16float((value_1[i32(0)])).x);
    result_1[i32(1)] = (unpack2x16float((value_1[i32(1)])).x);
    result_1[i32(2)] = (unpack2x16float((value_1[i32(2)])).x);
    result_1[i32(3)] = (unpack2x16float((value_1[i32(3)])).x);
    return result_1;
}

fn opened_0( p_0 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_0.x;
    var _S2 : u32 = p_0.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn read_0( k_0 : vec2<u32>) -> vec4<f32>
{
    return opened_0(k_0);
}

var<workgroup> near_0 : array<vec4<f32>, i32(324)>;

fn given_0( p_1 : vec2<i32>,  k_1 : u32) -> vec4<f32>
{
    var _S3 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
    var _S4 : i32 = p_1.x;
    var there_0 : bool;
    if((_S4 >= i32(0)))
    {
        there_0 = ((p_1.y) >= i32(0));
    }
    else
    {
        there_0 = false;
    }
    if(there_0)
    {
        there_0 = (_S4 < i32(layer_0.w_0));
    }
    else
    {
        there_0 = false;
    }
    if(there_0)
    {
        there_0 = ((p_1.y) < i32(layer_0.h_0));
    }
    else
    {
        there_0 = false;
    }
    var v_0 : vec4<f32>;
    if(there_0)
    {
        v_0 = read_0(a_0[(u32(((p_1.y) >> ((layer_0.half_0)))) * (((layer_0.w_0) >> ((layer_0.half_0)))) + u32((_S4 >> ((layer_0.half_0))))) * layer_0.left_0 + k_1]);
    }
    else
    {
        v_0 = _S3;
    }
    if(there_0)
    {
        there_0 = (layer_0.half_0) != u32(0);
    }
    else
    {
        there_0 = false;
    }
    if(there_0)
    {
        v_0 = min(v_0 + read_0(b_1[(u32(p_1.y) * layer_0.w_0 + u32(_S4)) * layer_0.right_0 + k_1]), vec4<f32>(vec4<i32>(i32(255))));
    }
    return v_0;
}

fn settled_0( v_1 : vec4<f32>) -> vec4<f32>
{
    return clamp(round(v_1), vec4<f32>(vec4<i32>(i32(0))), vec4<f32>(vec4<i32>(i32(255))));
}

fn packed_0( c_0 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_0);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

fn keep4_0( f_0 : vec4<f32>) -> vec2<u32>
{
    return packed_0(f_0);
}

@compute
@workgroup_size(8, 8, 1)
fn fold(@builtin(workgroup_id) g_0 : vec3<u32>, @builtin(local_invocation_id) l_1 : vec3<u32>, @builtin(local_invocation_index) me_0 : u32)
{
    var corner_0 : vec2<i32> = vec2<i32>(g_0.xy) * vec2<i32>(i32(8), i32(8)) * vec2<i32>(i32(2));
    var _S5 : vec2<u32> = vec2<u32>(corner_0) + l_1.xy * vec2<u32>(u32(2));
    var _S6 : u32 = g_0.z;
    var _S7 : u32 = layer_0.first_0 + _S6 / u32(2) * (layer_0.left_0 * u32(144) + u32(4)) + _S6 % u32(2) * u32(2);
    var _S8 : u32 = l_1.y * u32(2) * u32(18) + l_1.x * u32(2);
    var sum_0 : array<vec4<f32>, i32(8)>;
    sum_0[u32(0)] = read_0(numbers_0[_S7]);
    var _S9 : u32 = _S7 + u32(1);
    sum_0[u32(1)] = read_0(numbers_0[_S9]);
    sum_0[u32(2)] = read_0(numbers_0[_S7]);
    sum_0[u32(3)] = read_0(numbers_0[_S9]);
    sum_0[u32(4)] = read_0(numbers_0[_S7]);
    sum_0[u32(5)] = read_0(numbers_0[_S9]);
    sum_0[u32(6)] = read_0(numbers_0[_S7]);
    sum_0[u32(7)] = read_0(numbers_0[_S9]);
    var k_2 : u32 = u32(0);
    loop
    {
        if((k_2 < (layer_0.left_0)))
        {
        }
        else
        {
            break;
        }
        var i_0 : u32 = me_0;
        loop
        {
            if((i_0 < u32(324)))
            {
            }
            else
            {
                break;
            }
            near_0[i_0] = given_0(corner_0 + vec2<i32>(i32(i_0 % u32(18)), i32(i_0 / u32(18))) - vec2<i32>(i32(1)), k_2);
            i_0 = i_0 + u32(64);
        }
        workgroupBarrier();
        var part_0 : array<vec4<f32>, i32(8)>;
        var _S10 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
        part_0[u32(0)] = _S10;
        part_0[u32(1)] = _S10;
        part_0[u32(2)] = _S10;
        part_0[u32(3)] = _S10;
        part_0[u32(4)] = _S10;
        part_0[u32(5)] = _S10;
        part_0[u32(6)] = _S10;
        part_0[u32(7)] = _S10;
        var row_0 : u32 = u32(0);
        loop
        {
            if((row_0 < u32(3)))
            {
            }
            else
            {
                break;
            }
            var m_0 : array<vec4<f32>, i32(8)>;
            var _S11 : u32 = _S7 + u32(4);
            var _S12 : u32 = row_0 * u32(3);
            var _S13 : u32 = k_2 % u32(4) * u32(4);
            var _S14 : u32 = _S13 * u32(4);
            m_0[u32(0)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S14]);
            var _S15 : u32 = (_S13 + u32(1)) * u32(4);
            m_0[u32(1)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S15]);
            var _S16 : u32 = (_S13 + u32(2)) * u32(4);
            m_0[u32(2)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S16]);
            var _S17 : u32 = (_S13 + u32(3)) * u32(4);
            m_0[u32(3)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S17]);
            m_0[u32(4)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S14 + u32(1)]);
            m_0[u32(5)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S15 + u32(1)]);
            m_0[u32(6)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S16 + u32(1)]);
            m_0[u32(7)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12) * u32(64) + _S17 + u32(1)]);
            var _S18 : u32 = _S8 + row_0 * u32(18);
            var _S19 : vec4<f32> = vec4<f32>(near_0[_S18].x);
            var _S20 : vec4<f32> = vec4<f32>(near_0[_S18].y);
            var _S21 : vec4<f32> = vec4<f32>(near_0[_S18].z);
            var _S22 : vec4<f32> = vec4<f32>(near_0[_S18].w);
            var _S23 : vec4<f32> = part_0[u32(0)] + (m_0[i32(0)] * _S19 + m_0[i32(1)] * _S20 + m_0[i32(2)] * _S21 + m_0[i32(3)] * _S22);
            var _S24 : vec4<f32> = part_0[u32(1)] + (m_0[i32(4)] * _S19 + m_0[i32(5)] * _S20 + m_0[i32(6)] * _S21 + m_0[i32(7)] * _S22);
            var _S25 : u32 = _S18 + u32(1);
            var _S26 : vec4<f32> = vec4<f32>(near_0[_S25].x);
            var _S27 : vec4<f32> = vec4<f32>(near_0[_S25].y);
            var _S28 : vec4<f32> = vec4<f32>(near_0[_S25].z);
            var _S29 : vec4<f32> = vec4<f32>(near_0[_S25].w);
            var _S30 : vec4<f32> = part_0[u32(2)] + (m_0[i32(0)] * _S26 + m_0[i32(1)] * _S27 + m_0[i32(2)] * _S28 + m_0[i32(3)] * _S29);
            var _S31 : vec4<f32> = part_0[u32(3)] + (m_0[i32(4)] * _S26 + m_0[i32(5)] * _S27 + m_0[i32(6)] * _S28 + m_0[i32(7)] * _S29);
            var _S32 : u32 = row_0 + u32(1);
            var _S33 : u32 = _S8 + _S32 * u32(18);
            var _S34 : vec4<f32> = vec4<f32>(near_0[_S33].x);
            var _S35 : vec4<f32> = vec4<f32>(near_0[_S33].y);
            var _S36 : vec4<f32> = vec4<f32>(near_0[_S33].z);
            var _S37 : vec4<f32> = vec4<f32>(near_0[_S33].w);
            var _S38 : vec4<f32> = part_0[u32(4)] + (m_0[i32(0)] * _S34 + m_0[i32(1)] * _S35 + m_0[i32(2)] * _S36 + m_0[i32(3)] * _S37);
            var _S39 : vec4<f32> = part_0[u32(5)] + (m_0[i32(4)] * _S34 + m_0[i32(5)] * _S35 + m_0[i32(6)] * _S36 + m_0[i32(7)] * _S37);
            var _S40 : u32 = _S33 + u32(1);
            var _S41 : vec4<f32> = vec4<f32>(near_0[_S40].x);
            var _S42 : vec4<f32> = vec4<f32>(near_0[_S40].y);
            var _S43 : vec4<f32> = vec4<f32>(near_0[_S40].z);
            var _S44 : vec4<f32> = vec4<f32>(near_0[_S40].w);
            var _S45 : vec4<f32> = part_0[u32(6)] + (m_0[i32(0)] * _S41 + m_0[i32(1)] * _S42 + m_0[i32(2)] * _S43 + m_0[i32(3)] * _S44);
            var _S46 : vec4<f32> = part_0[u32(7)] + (m_0[i32(4)] * _S41 + m_0[i32(5)] * _S42 + m_0[i32(6)] * _S43 + m_0[i32(7)] * _S44);
            var m_1 : array<vec4<f32>, i32(8)>;
            m_1[u32(0)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S14]);
            m_1[u32(1)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S15]);
            m_1[u32(2)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S16]);
            m_1[u32(3)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S17]);
            m_1[u32(4)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S14 + u32(1)]);
            m_1[u32(5)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S15 + u32(1)]);
            m_1[u32(6)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S16 + u32(1)]);
            m_1[u32(7)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(1)) * u32(64) + _S17 + u32(1)]);
            var _S47 : vec4<f32> = vec4<f32>(near_0[_S25].x);
            var _S48 : vec4<f32> = vec4<f32>(near_0[_S25].y);
            var _S49 : vec4<f32> = vec4<f32>(near_0[_S25].z);
            var _S50 : vec4<f32> = vec4<f32>(near_0[_S25].w);
            var _S51 : vec4<f32> = _S23 + (m_1[i32(0)] * _S47 + m_1[i32(1)] * _S48 + m_1[i32(2)] * _S49 + m_1[i32(3)] * _S50);
            var _S52 : vec4<f32> = _S24 + (m_1[i32(4)] * _S47 + m_1[i32(5)] * _S48 + m_1[i32(6)] * _S49 + m_1[i32(7)] * _S50);
            var _S53 : vec4<f32> = vec4<f32>(near_0[_S25 + u32(1)].x);
            var _S54 : vec4<f32> = vec4<f32>(near_0[_S25 + u32(1)].y);
            var _S55 : vec4<f32> = vec4<f32>(near_0[_S25 + u32(1)].z);
            var _S56 : vec4<f32> = vec4<f32>(near_0[_S25 + u32(1)].w);
            var _S57 : vec4<f32> = _S30 + (m_1[i32(0)] * _S53 + m_1[i32(1)] * _S54 + m_1[i32(2)] * _S55 + m_1[i32(3)] * _S56);
            var _S58 : vec4<f32> = _S31 + (m_1[i32(4)] * _S53 + m_1[i32(5)] * _S54 + m_1[i32(6)] * _S55 + m_1[i32(7)] * _S56);
            var _S59 : vec4<f32> = vec4<f32>(near_0[_S40].x);
            var _S60 : vec4<f32> = vec4<f32>(near_0[_S40].y);
            var _S61 : vec4<f32> = vec4<f32>(near_0[_S40].z);
            var _S62 : vec4<f32> = vec4<f32>(near_0[_S40].w);
            var _S63 : vec4<f32> = _S38 + (m_1[i32(0)] * _S59 + m_1[i32(1)] * _S60 + m_1[i32(2)] * _S61 + m_1[i32(3)] * _S62);
            var _S64 : vec4<f32> = _S39 + (m_1[i32(4)] * _S59 + m_1[i32(5)] * _S60 + m_1[i32(6)] * _S61 + m_1[i32(7)] * _S62);
            var _S65 : vec4<f32> = vec4<f32>(near_0[_S40 + u32(1)].x);
            var _S66 : vec4<f32> = vec4<f32>(near_0[_S40 + u32(1)].y);
            var _S67 : vec4<f32> = vec4<f32>(near_0[_S40 + u32(1)].z);
            var _S68 : vec4<f32> = vec4<f32>(near_0[_S40 + u32(1)].w);
            var _S69 : vec4<f32> = _S45 + (m_1[i32(0)] * _S65 + m_1[i32(1)] * _S66 + m_1[i32(2)] * _S67 + m_1[i32(3)] * _S68);
            var _S70 : vec4<f32> = _S46 + (m_1[i32(4)] * _S65 + m_1[i32(5)] * _S66 + m_1[i32(6)] * _S67 + m_1[i32(7)] * _S68);
            var m_2 : array<vec4<f32>, i32(8)>;
            m_2[u32(0)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S14]);
            m_2[u32(1)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S15]);
            m_2[u32(2)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S16]);
            m_2[u32(3)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S17]);
            m_2[u32(4)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S14 + u32(1)]);
            m_2[u32(5)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S15 + u32(1)]);
            m_2[u32(6)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S16 + u32(1)]);
            m_2[u32(7)] = read_0(numbers_0[_S11 + (k_2 / u32(4) * u32(9) + _S12 + u32(2)) * u32(64) + _S17 + u32(1)]);
            var _S71 : u32 = _S18 + u32(2);
            var _S72 : vec4<f32> = vec4<f32>(near_0[_S71].x);
            var _S73 : vec4<f32> = vec4<f32>(near_0[_S71].y);
            var _S74 : vec4<f32> = vec4<f32>(near_0[_S71].z);
            var _S75 : vec4<f32> = vec4<f32>(near_0[_S71].w);
            part_0[u32(0)] = _S51 + (m_2[i32(0)] * _S72 + m_2[i32(1)] * _S73 + m_2[i32(2)] * _S74 + m_2[i32(3)] * _S75);
            part_0[u32(1)] = _S52 + (m_2[i32(4)] * _S72 + m_2[i32(5)] * _S73 + m_2[i32(6)] * _S74 + m_2[i32(7)] * _S75);
            var _S76 : vec4<f32> = vec4<f32>(near_0[_S71 + u32(1)].x);
            var _S77 : vec4<f32> = vec4<f32>(near_0[_S71 + u32(1)].y);
            var _S78 : vec4<f32> = vec4<f32>(near_0[_S71 + u32(1)].z);
            var _S79 : vec4<f32> = vec4<f32>(near_0[_S71 + u32(1)].w);
            part_0[u32(2)] = _S57 + (m_2[i32(0)] * _S76 + m_2[i32(1)] * _S77 + m_2[i32(2)] * _S78 + m_2[i32(3)] * _S79);
            part_0[u32(3)] = _S58 + (m_2[i32(4)] * _S76 + m_2[i32(5)] * _S77 + m_2[i32(6)] * _S78 + m_2[i32(7)] * _S79);
            var _S80 : u32 = _S33 + u32(2);
            var _S81 : vec4<f32> = vec4<f32>(near_0[_S80].x);
            var _S82 : vec4<f32> = vec4<f32>(near_0[_S80].y);
            var _S83 : vec4<f32> = vec4<f32>(near_0[_S80].z);
            var _S84 : vec4<f32> = vec4<f32>(near_0[_S80].w);
            part_0[u32(4)] = _S63 + (m_2[i32(0)] * _S81 + m_2[i32(1)] * _S82 + m_2[i32(2)] * _S83 + m_2[i32(3)] * _S84);
            part_0[u32(5)] = _S64 + (m_2[i32(4)] * _S81 + m_2[i32(5)] * _S82 + m_2[i32(6)] * _S83 + m_2[i32(7)] * _S84);
            var _S85 : vec4<f32> = vec4<f32>(near_0[_S80 + u32(1)].x);
            var _S86 : vec4<f32> = vec4<f32>(near_0[_S80 + u32(1)].y);
            var _S87 : vec4<f32> = vec4<f32>(near_0[_S80 + u32(1)].z);
            var _S88 : vec4<f32> = vec4<f32>(near_0[_S80 + u32(1)].w);
            part_0[u32(6)] = _S69 + (m_2[i32(0)] * _S85 + m_2[i32(1)] * _S86 + m_2[i32(2)] * _S87 + m_2[i32(3)] * _S88);
            part_0[u32(7)] = _S70 + (m_2[i32(4)] * _S85 + m_2[i32(5)] * _S86 + m_2[i32(6)] * _S87 + m_2[i32(7)] * _S88);
            row_0 = _S32;
        }
        sum_0[u32(0)] = sum_0[u32(0)] + part_0[u32(0)];
        sum_0[u32(1)] = sum_0[u32(1)] + part_0[u32(1)];
        sum_0[u32(2)] = sum_0[u32(2)] + part_0[u32(2)];
        sum_0[u32(3)] = sum_0[u32(3)] + part_0[u32(3)];
        sum_0[u32(4)] = sum_0[u32(4)] + part_0[u32(4)];
        sum_0[u32(5)] = sum_0[u32(5)] + part_0[u32(5)];
        sum_0[u32(6)] = sum_0[u32(6)] + part_0[u32(6)];
        sum_0[u32(7)] = sum_0[u32(7)] + part_0[u32(7)];
        workgroupBarrier();
        k_2 = k_2 + u32(1);
    }
    var _S89 : u32 = _S5.x;
    var _S90 : u32 = _S5.y;
    var _S91 : bool;
    if((_S89 < (layer_0.w_0)))
    {
        _S91 = (_S90 < (layer_0.h_0));
    }
    else
    {
        _S91 = false;
    }
    if(_S91)
    {
        var _S92 : u32 = _S6 * u32(2);
        gives_1[(_S90 * layer_0.w_0 + _S89) * layer_0.gives_0 + _S92] = keep4_0(settled_0(sum_0[u32(0)]));
        gives_1[(_S90 * layer_0.w_0 + _S89) * layer_0.gives_0 + _S92 + u32(1)] = keep4_0(settled_0(sum_0[u32(1)]));
    }
    var x_1 : u32 = _S89 + u32(1);
    if((x_1 < (layer_0.w_0)))
    {
        _S91 = (_S90 < (layer_0.h_0));
    }
    else
    {
        _S91 = false;
    }
    if(_S91)
    {
        var _S93 : u32 = _S6 * u32(2);
        gives_1[(_S90 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S93] = keep4_0(settled_0(sum_0[u32(2)]));
        gives_1[(_S90 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S93 + u32(1)] = keep4_0(settled_0(sum_0[u32(3)]));
    }
    var y_1 : u32 = _S90 + u32(1);
    if((_S89 < (layer_0.w_0)))
    {
        _S91 = (y_1 < (layer_0.h_0));
    }
    else
    {
        _S91 = false;
    }
    if(_S91)
    {
        var _S94 : u32 = _S6 * u32(2);
        gives_1[(y_1 * layer_0.w_0 + _S89) * layer_0.gives_0 + _S94] = keep4_0(settled_0(sum_0[u32(4)]));
        gives_1[(y_1 * layer_0.w_0 + _S89) * layer_0.gives_0 + _S94 + u32(1)] = keep4_0(settled_0(sum_0[u32(5)]));
    }
    if((x_1 < (layer_0.w_0)))
    {
        _S91 = (y_1 < (layer_0.h_0));
    }
    else
    {
        _S91 = false;
    }
    if(_S91)
    {
        var _S95 : u32 = _S6 * u32(2);
        gives_1[(y_1 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S95] = keep4_0(settled_0(sum_0[u32(6)]));
        gives_1[(y_1 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S95 + u32(1)] = keep4_0(settled_0(sum_0[u32(7)]));
    }
    return;
}

//// flat
struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(16) @group(0) var<storage, read> numbers_0 : array<vec2<u32>>;

@binding(17) @group(0) var<storage, read_write> a_0 : array<vec2<u32>>;

@binding(18) @group(0) var<storage, read_write> b_1 : array<vec2<u32>>;

@binding(19) @group(0) var<storage, read_write> gives_1 : array<vec2<u32>>;

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

fn f16tof32_0( value_1 : vec4<u32>) -> vec4<f32>
{
    var result_1 : vec4<f32>;
    result_1[i32(0)] = (unpack2x16float((value_1[i32(0)])).x);
    result_1[i32(1)] = (unpack2x16float((value_1[i32(1)])).x);
    result_1[i32(2)] = (unpack2x16float((value_1[i32(2)])).x);
    result_1[i32(3)] = (unpack2x16float((value_1[i32(3)])).x);
    return result_1;
}

fn opened_0( p_0 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_0.x;
    var _S2 : u32 = p_0.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn read_0( k_0 : vec2<u32>) -> vec4<f32>
{
    return opened_0(k_0);
}

fn settled_0( v_0 : vec4<f32>) -> vec4<f32>
{
    return clamp(round(v_0), vec4<f32>(vec4<i32>(i32(0))), vec4<f32>(vec4<i32>(i32(255))));
}

fn packed_0( c_0 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_0);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

fn keep4_0( f_0 : vec4<f32>) -> vec2<u32>
{
    return packed_0(f_0);
}

@compute
@workgroup_size(8, 8, 1)
fn flat(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var s_0 : u32;
    var many_0 : u32 = layer_0.pool_0 + u32(1);
    var _S3 : u32 = id_0.z;
    var o_0 : u32 = _S3 * u32(2);
    var _S4 : u32 = layer_0.first_0 + _S3 / u32(2) * (layer_0.left_0 * u32(16) + u32(4)) + _S3 % u32(2) * u32(2);
    var _S5 : u32 = id_0.x;
    var _S6 : u32 = _S5 * many_0;
    var _S7 : bool;
    if((_S6 >= (layer_0.w_0)))
    {
        _S7 = true;
    }
    else
    {
        _S7 = ((id_0.y * many_0) >= (layer_0.h_0));
    }
    if(_S7)
    {
        return;
    }
    var _S8 : vec4<f32> = vec4<f32>(-10000.0f);
    var most_0 : array<vec4<f32>, i32(2)>;
    most_0[i32(0)] = _S8;
    most_0[i32(1)] = _S8;
    var q_0 : u32 = u32(0);
    loop
    {
        if((q_0 < (many_0 * many_0)))
        {
        }
        else
        {
            break;
        }
        var _S9 : u32 = (id_0.y * many_0 + ((q_0 >> (u32(1))))) * layer_0.w_0 + _S6 + ((q_0 & (u32(1))));
        var _S10 : u32 = _S4 + u32(4);
        var _S11 : vec4<f32> = read_0(numbers_0[_S4 + u32(1)]);
        var v_1 : array<vec4<f32>, i32(2)>;
        v_1[i32(0)] = read_0(numbers_0[_S4]);
        v_1[i32(1)] = _S11;
        var k_1 : u32 = u32(0);
        var at_0 : u32 = _S10;
        loop
        {
            if((k_1 < (layer_0.left_0)))
            {
            }
            else
            {
                break;
            }
            var _S12 : vec4<f32> = read_0(a_0[_S9 * layer_0.left_0 + k_1]);
            s_0 = u32(0);
            loop
            {
                if((s_0 < u32(2)))
                {
                }
                else
                {
                    break;
                }
                v_1[s_0] = v_1[s_0] + (read_0(numbers_0[at_0 + s_0]) * vec4<f32>(_S12.x) + read_0(numbers_0[at_0 + u32(4) + s_0]) * vec4<f32>(_S12.y) + read_0(numbers_0[at_0 + u32(8) + s_0]) * vec4<f32>(_S12.z) + read_0(numbers_0[at_0 + u32(12) + s_0]) * vec4<f32>(_S12.w));
                s_0 = s_0 + u32(1);
            }
            var at_1 : u32 = at_0 + u32(16);
            k_1 = k_1 + u32(1);
            at_0 = at_1;
        }
        s_0 = u32(0);
        loop
        {
            if((s_0 < u32(2)))
            {
            }
            else
            {
                break;
            }
            if((layer_0.kept_0) != 0.0f)
            {
                v_1[s_0] = v_1[s_0] + read_0(b_1[_S9 * layer_0.right_0 + o_0 + s_0]) * vec4<f32>(layer_0.kept_0);
            }
            var _S13 : u32 = s_0;
            var _S14 : vec4<f32> = most_0[_S13];
            var _S15 : vec4<f32>;
            if((layer_0.last_0) != u32(0))
            {
                _S15 = v_1[s_0];
            }
            else
            {
                _S15 = settled_0(v_1[s_0]);
            }
            most_0[_S13] = max(_S14, _S15);
            s_0 = s_0 + u32(1);
        }
        q_0 = q_0 + u32(1);
    }
    var _S16 : u32 = id_0.y;
    var _S17 : u32 = layer_0.w_0 / many_0;
    var to_0 : u32 = (_S16 * _S17 + _S5) * layer_0.gives_0 + o_0;
    gives_1[to_0] = keep4_0(most_0[i32(0)]);
    gives_1[to_0 + u32(1)] = keep4_0(most_0[i32(1)]);
    return;
}

//// enter16
enable f16;

struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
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

@binding(15) @group(0) var<storage, read_write> exposure_0 : array<f32>;

@binding(20) @group(0) var<storage, read_write> sizes_0 : array<vec4<f16>>;

@binding(16) @group(0) var<storage, read> numbers_0 : array<vec4<f16>>;

@binding(19) @group(0) var<storage, read_write> gives_1 : array<vec4<f16>>;

fn f16tof32_0( value_0 : vec4<u32>) -> vec4<f32>
{
    var result_0 : vec4<f32>;
    result_0[i32(0)] = (unpack2x16float((value_0[i32(0)])).x);
    result_0[i32(1)] = (unpack2x16float((value_0[i32(1)])).x);
    result_0[i32(2)] = (unpack2x16float((value_0[i32(2)])).x);
    result_0[i32(3)] = (unpack2x16float((value_0[i32(3)])).x);
    return result_0;
}

fn opened_0( p_0 : vec2<u32>) -> vec4<f32>
{
    var _S1 : u32 = p_0.x;
    var _S2 : u32 = p_0.y;
    return f16tof32_0(vec4<u32>((_S1 & (u32(65535))), (_S1 >> (u32(16))), (_S2 & (u32(65535))), (_S2 >> (u32(16)))));
}

fn colour_0( u_0 : u32) -> vec4<f32>
{
    var c_0 : vec4<f32> = vec4<f32>(f32((u_0 & (u32(255)))), f32((((u_0 >> (u32(8)))) & (u32(255)))), f32((((u_0 >> (u32(16)))) & (u32(255)))), f32((u_0 >> (u32(24))))) / vec4<f32>(255.0f);
    return c_0 * c_0;
}

fn inked_0( x_1 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    return max(colour_0((*x_1).ink_0).xyz, vec3<f32>(0.019999999552965164f));
}

fn seen_0( x_2 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    var _S3 : vec3<f32>;
    if(((*x_2).thing_0) != u32(4294967295))
    {
        var _S4 : vec3<f32> = max(opened_0((*x_2).light_0).xyz, vec3<f32>(vec3<i32>(i32(0))));
        var _S5 : vec3<f32> = inked_0(&((*x_2)));
        _S3 = _S4 * _S5;
    }
    else
    {
        _S3 = vec3<f32>(vec3<i32>(i32(0)));
    }
    return _S3;
}

fn faces_0( u_1 : u32) -> vec3<f32>
{
    var p_1 : vec2<f32> = vec2<f32>(f32((u_1 & (u32(65535)))), f32((u_1 >> (u32(16))))) / vec2<f32>(65535.0f) * vec2<f32>(2.0f) - vec2<f32>(1.0f);
    var _S6 : vec3<f32> = vec3<f32>(p_1, 1.0f - abs(p_1.x) - abs(p_1.y));
    var n_0 : vec3<f32> = _S6;
    var t_1 : f32 = saturate(- _S6.z);
    var _S7 : f32;
    if(((_S6.x) >= 0.0f))
    {
        _S7 = - t_1;
    }
    else
    {
        _S7 = t_1;
    }
    n_0[i32(0)] = n_0[i32(0)] + _S7;
    if(((n_0.y) >= 0.0f))
    {
        _S7 = - t_1;
    }
    else
    {
        _S7 = t_1;
    }
    n_0[i32(1)] = n_0[i32(1)] + _S7;
    return normalize(n_0);
}

fn keep4_0( f_0 : vec4<f16>) -> vec4<f16>
{
    return f_0;
}

fn even_0( y_1 : f32) -> f32
{
    var _S8 : f32;
    if((y_1 <= 1.57945760292932391e-06f))
    {
        _S8 = 1412.837646484375f * y_1;
    }
    else
    {
        if((y_1 <= 0.032208763062953949f))
        {
            _S8 = 1.6459317207336426f * pow(y_1, 0.43138498067855835f) - 0.0029413960874080658f;
        }
        else
        {
            _S8 = 0.19265325367450714f * log(y_1 + 0.0062602609395980835f) + 0.99862015247344971f;
        }
    }
    return _S8 / (0.19265325367450714f * log(65504.0078125f) + 0.99862015247344971f);
}

fn read_0( k_0 : vec4<f16>) -> vec4<f16>
{
    return k_0;
}

fn settled_0( v_0 : vec4<f32>) -> vec4<f16>
{
    return vec4<f16>(clamp(round(v_0), vec4<f32>(vec4<i32>(i32(0))), vec4<f32>(vec4<i32>(i32(255)))));
}

var<private> four_0 : array<array<f32, i32(32)>, i32(4)>;

fn asks_0( size_0 : vec2<u32>,  p_2 : vec2<u32>,  n_1 : u32,  v_1 : vec4<f16>)
{
    gives_1[(p_2.y * size_0.x + p_2.x) * u32(32) + n_1] = keep4_0(v_1);
    return;
}

@compute
@workgroup_size(8, 8, 1)
fn enter(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var i_0 : u32;
    var k_1 : u32;
    var m_0 : u32;
    var e_0 : u32;
    var _S9 : vec2<u32> = vec2<u32>(u32(2));
    var half_1 : vec2<u32> = vec2<u32>(layer_0.w_0, layer_0.h_0) / _S9;
    var _S10 : vec2<u32> = id_0.xy;
    if((any(((_S10 >= half_1)))))
    {
        return;
    }
    var q_0 : u32 = u32(0);
    loop
    {
        if((q_0 < u32(4)))
        {
        }
        else
        {
            break;
        }
        var at_0 : vec2<u32> = _S10 * _S9 + vec2<u32>((q_0 & (u32(1))), (q_0 >> (u32(1))));
        var _S11 : vec2<u32> = min(at_0 + vec2<u32>(layer_0.x_0, layer_0.y_0), vec2<u32>(layer_0.W_0, layer_0.H_0) - vec2<u32>(u32(1)));
        var _S12 : Dot_std430_0 = dots_0[_S11.y * layer_0.W_0 + _S11.x];
        var there_0 : bool = (_S12.thing_0) != u32(4294967295);
        var _S13 : vec3<f32> = seen_0(&(_S12));
        var _S14 : vec3<f32> = min(_S13 * vec3<f32>(exposure_0[i32(0)]), vec3<f32>(vec3<i32>(i32(60000))));
        var ink_1 : vec3<f32>;
        if(there_0)
        {
            var _S15 : vec3<f32> = inked_0(&(_S12));
            ink_1 = _S15;
        }
        else
        {
            ink_1 = vec3<f32>(vec3<i32>(i32(0)));
        }
        var _S16 : vec3<f32>;
        if(there_0)
        {
            _S16 = faces_0(_S12.facing_0);
        }
        else
        {
            _S16 = vec3<f32>(vec3<i32>(i32(0)));
        }
        var _S17 : vec3<f32> = vec3<f32>(0.5f);
        var n_2 : vec3<f32> = _S16 * _S17 + _S17;
        sizes_0[at_0.y * layer_0.w_0 + at_0.x] = keep4_0(vec4<f16>(vec4<f32>(_S14, 1.0f)));
        var _S18 : array<vec4<f16>, i32(3)> = array<vec4<f16>, i32(3)>( vec4<f16>(vec4<f32>(even_0(_S14.x), even_0(_S14.y), even_0(_S14.z), ink_1.x)), vec4<f16>(vec4<f32>(ink_1.yz, n_2.xy)), vec4<f16>(vec4<f32>(n_2.z, 0.0f, 0.0f, 0.0f)) );
        var y_2 : array<vec4<f16>, i32(16)>;
        i_0 = u32(0);
        var k_2 : u32 = u32(16);
        loop
        {
            if((i_0 < u32(16)))
            {
            }
            else
            {
                break;
            }
            var _S19 : vec4<f16> = read_0(numbers_0[i_0]);
            m_0 = u32(0);
            k_1 = k_2;
            var v_2 : vec4<f16> = _S19;
            loop
            {
                if((m_0 < u32(3)))
                {
                }
                else
                {
                    break;
                }
                e_0 = u32(0);
                loop
                {
                    if((e_0 < u32(4)))
                    {
                    }
                    else
                    {
                        break;
                    }
                    var _S20 : u32 = k_1 + u32(1);
                    var v_3 : vec4<f16> = v_2 + read_0(numbers_0[k_1]) * vec4<f16>(_S18[m_0][e_0]);
                    e_0 = e_0 + u32(1);
                    k_1 = _S20;
                    v_2 = v_3;
                }
                m_0 = m_0 + u32(1);
            }
            y_2[i_0] = max(v_2, vec4<f16>(vec4<i32>(i32(0))));
            i_0 = i_0 + u32(1);
            k_2 = k_1;
        }
        var k_3 : u32 = k_2 + u32(8);
        var i_1 : u32 = u32(0);
        k_1 = k_3;
        loop
        {
            if((i_1 < u32(8)))
            {
            }
            else
            {
                break;
            }
            var _S21 : vec4<f32> = vec4<f32>(read_0(numbers_0[k_2 + i_1]));
            m_0 = u32(0);
            var v_4 : vec4<f32> = _S21;
            loop
            {
                if((m_0 < u32(16)))
                {
                }
                else
                {
                    break;
                }
                e_0 = u32(0);
                var k_4 : u32 = k_1;
                loop
                {
                    if((e_0 < u32(4)))
                    {
                    }
                    else
                    {
                        break;
                    }
                    var _S22 : u32 = k_4 + u32(1);
                    var v_5 : vec4<f32> = v_4 + vec4<f32>(read_0(numbers_0[k_4]) * vec4<f16>(y_2[m_0][e_0]));
                    e_0 = e_0 + u32(1);
                    k_4 = _S22;
                    v_4 = v_5;
                }
                m_0 = m_0 + u32(1);
                k_1 = k_4;
            }
            var _S23 : vec4<f32> = vec4<f32>(settled_0(v_4));
            e_0 = u32(0);
            loop
            {
                if((e_0 < u32(4)))
                {
                }
                else
                {
                    break;
                }
                four_0[q_0][i_1 * u32(4) + e_0] = _S23[e_0];
                e_0 = e_0 + u32(1);
            }
            i_1 = i_1 + u32(1);
        }
        q_0 = q_0 + u32(1);
    }
    i_0 = u32(0);
    loop
    {
        if((i_0 < u32(32)))
        {
        }
        else
        {
            break;
        }
        asks_0(half_1, _S10, i_0, vec4<f16>(vec4<f32>(four_0[i32(0)][i_0], four_0[i32(1)][i_0], four_0[i32(2)][i_0], four_0[i32(3)][i_0])));
        i_0 = i_0 + u32(1);
    }
    return;
}

//// halve16
enable f16;

struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(20) @group(0) var<storage, read_write> sizes_0 : array<vec4<f16>>;

fn begins_0( level_0 : u32) -> u32
{
    var i_0 : u32 = u32(0);
    var n_0 : u32 = u32(0);
    loop
    {
        if((i_0 < level_0))
        {
        }
        else
        {
            break;
        }
        var n_1 : u32 = n_0 + (((layer_0.w_0) >> (i_0))) * (((layer_0.h_0) >> (i_0)));
        i_0 = i_0 + u32(1);
        n_0 = n_1;
    }
    return n_0;
}

fn read_0( k_0 : vec4<f16>) -> vec4<f16>
{
    return k_0;
}

fn keep4_0( f_0 : vec4<f16>) -> vec4<f16>
{
    return f_0;
}

@compute
@workgroup_size(8, 8, 1)
fn halve(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var l_1 : u32 = layer_0.last_0;
    var w_1 : u32 = ((layer_0.w_0) >> ((layer_0.last_0)));
    var _S1 : u32 = layer_0.last_0 - u32(1);
    var up_0 : u32 = ((layer_0.w_0) >> (_S1));
    var _S2 : u32 = id_0.x;
    var _S3 : bool;
    if((_S2 >= w_1))
    {
        _S3 = true;
    }
    else
    {
        _S3 = ((id_0.y) >= (((layer_0.h_0) >> (l_1))));
    }
    if(_S3)
    {
        return;
    }
    var _S4 : u32 = id_0.y;
    var at_0 : u32 = begins_0(_S1) + _S4 * u32(2) * up_0 + _S2 * u32(2);
    var _S5 : u32 = at_0 + up_0;
    sizes_0[begins_0(l_1) + _S4 * w_1 + _S2] = keep4_0((read_0(sizes_0[at_0]) + read_0(sizes_0[at_0 + u32(1)]) + read_0(sizes_0[_S5]) + read_0(sizes_0[_S5 + u32(1)])) * vec4<f16>(vec4<f32>(0.25f)));
    return;
}

//// gather16
enable f16;

struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(17) @group(0) var<storage, read_write> a_0 : array<vec4<f16>>;

@binding(20) @group(0) var<storage, read_write> sizes_0 : array<vec4<f16>>;

@binding(21) @group(0) var<storage, read_write> cleaned_0 : array<vec4<f16>>;

@binding(15) @group(0) var<storage, read_write> exposure_0 : array<f32>;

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

fn f32tof16_0( value_0 : vec4<f32>) -> vec4<u32>
{
    var result_0 : vec4<u32>;
    result_0[i32(0)] = (pack2x16float(vec2f((value_0[i32(0)]),0.0)));
    result_0[i32(1)] = (pack2x16float(vec2f((value_0[i32(1)]),0.0)));
    result_0[i32(2)] = (pack2x16float(vec2f((value_0[i32(2)]),0.0)));
    result_0[i32(3)] = (pack2x16float(vec2f((value_0[i32(3)]),0.0)));
    return result_0;
}

fn begins_0( level_0 : u32) -> u32
{
    var i_0 : u32 = u32(0);
    var n_0 : u32 = u32(0);
    loop
    {
        if((i_0 < level_0))
        {
        }
        else
        {
            break;
        }
        var n_1 : u32 = n_0 + (((layer_0.w_0) >> (i_0))) * (((layer_0.h_0) >> (i_0)));
        i_0 = i_0 + u32(1);
        n_0 = n_1;
    }
    return n_0;
}

fn read_0( k_0 : vec4<f16>) -> vec4<f16>
{
    return k_0;
}

fn answer_0( size_0 : vec2<u32>,  p_0 : vec2<u32>,  n_2 : u32) -> f32
{
    var _S1 : u32 = p_0.y;
    var _S2 : u32 = p_0.x;
    return f32(read_0(a_0[(_S1 / u32(2) * size_0.x + _S2 / u32(2)) * layer_0.left_0 + n_2])[((_S1 & (u32(1)))) * u32(2) + ((_S2 & (u32(1))))]);
}

fn keep4_0( f_0 : vec4<f16>) -> vec4<f16>
{
    return f_0;
}

fn colour_0( u_0 : u32) -> vec4<f32>
{
    var c_0 : vec4<f32> = vec4<f32>(f32((u_0 & (u32(255)))), f32((((u_0 >> (u32(8)))) & (u32(255)))), f32((((u_0 >> (u32(16)))) & (u32(255)))), f32((u_0 >> (u32(24))))) / vec4<f32>(255.0f);
    return c_0 * c_0;
}

fn inked_0( x_1 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    return max(colour_0((*x_1).ink_0).xyz, vec3<f32>(0.019999999552965164f));
}

fn packed_0( c_1 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_1);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

@compute
@workgroup_size(8, 8, 1)
fn gather(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var l_1 : u32 = layer_0.last_0;
    var w_1 : vec2<i32> = (vec2<i32>(i32(layer_0.w_0), i32(layer_0.h_0)) >> (vec2<u32>(layer_0.last_0)));
    var _S3 : vec2<i32> = vec2<i32>(i32(2));
    var low_0 : vec2<i32> = w_1 / _S3;
    var _S4 : vec2<u32> = id_0.xy;
    var _S5 : vec2<i32> = vec2<i32>(_S4);
    if((any(((_S5 >= w_1)))))
    {
        return;
    }
    var p_1 : vec2<u32> = _S4 + vec2<u32>(layer_0.x_0, layer_0.y_0);
    var _S6 : bool;
    if(l_1 == u32(0))
    {
        if((any(((p_1 < vec2<u32>(layer_0.l_0, layer_0.t_0))))))
        {
            _S6 = true;
        }
        else
        {
            _S6 = (any(((p_1 >= vec2<u32>(layer_0.r_0, layer_0.b_0)))));
        }
    }
    else
    {
        _S6 = false;
    }
    if(_S6)
    {
        return;
    }
    var own_0 : u32 = begins_0(l_1);
    var _S7 : vec3<f32> = vec3<f32>(vec3<i32>(i32(0)));
    var i_1 : u32 = u32(0);
    var sum_0 : f32 = 0.0f;
    var c_2 : vec3<f32> = _S7;
    loop
    {
        if((i_1 < u32(25)))
        {
        }
        else
        {
            break;
        }
        var q_0 : vec2<i32> = clamp(_S5 + vec2<i32>(i32(i_1 % u32(5)), i32(i_1 / u32(5))) - _S3, vec2<i32>(i32(0)), w_1 - vec2<i32>(i32(1)));
        var k_1 : f32 = exp(answer_0(vec2<u32>(low_0), _S4, i_1));
        var sum_1 : f32 = sum_0 + k_1;
        var c_3 : vec3<f32> = c_2 + vec3<f32>(k_1) * vec3<f32>(read_0(sizes_0[own_0 + u32(q_0.y * w_1.x) + u32(q_0.x)]).xyz);
        i_1 = i_1 + u32(1);
        sum_0 = sum_1;
        c_2 = c_3;
    }
    var c_4 : vec3<f32> = c_2 / vec3<f32>(sum_0);
    if((l_1 < u32(4)))
    {
        var _S8 : u32 = begins_0(l_1 + u32(1));
        i_1 = u32(0);
        sum_0 = 0.0f;
        var u_1 : vec3<f32> = _S7;
        loop
        {
            if((i_1 < u32(4)))
            {
            }
            else
            {
                break;
            }
            var _S9 : vec2<i32> = vec2<i32>(i32(1));
            var _S10 : vec2<i32> = (_S5 + _S9) / _S3;
            var q_1 : vec2<i32> = clamp(_S10 - _S9 + vec2<i32>(i32((i_1 & (u32(1)))), i32((i_1 >> (u32(1))))), vec2<i32>(i32(0)), low_0 - _S9);
            var k_2 : f32 = exp(answer_0(vec2<u32>(low_0), _S4, u32(25) + i_1));
            var sum_2 : f32 = sum_0 + k_2;
            var u_2 : vec3<f32> = u_1 + vec3<f32>(k_2) * vec3<f32>(read_0(cleaned_0[_S8 + u32(q_1.y * low_0.x) + u32(q_1.x)]).xyz);
            i_1 = i_1 + u32(1);
            sum_0 = sum_2;
            u_1 = u_2;
        }
        c_2 = mix(c_4, u_1 / vec3<f32>(sum_0), vec3<f32>((1.0f / (1.0f + exp(- answer_0(vec2<u32>(low_0), _S4, u32(29)))))));
    }
    else
    {
        c_2 = c_4;
    }
    if((l_1 > u32(0)))
    {
        cleaned_0[own_0 + id_0.y * u32(w_1.x) + id_0.x] = keep4_0(vec4<f16>(vec4<f32>(c_2, 1.0f)));
        return;
    }
    var at_0 : u32 = p_1.y * layer_0.W_0 + p_1.x;
    var _S11 : Dot_std430_0 = dots_0[at_0];
    var _S12 : vec3<f32> = inked_0(&(_S11));
    to_0[at_0] = packed_0(vec4<f32>(c_2 / (vec3<f32>(exposure_0[i32(0)]) * _S12), 1.0f));
    return;
}

//// fold16
enable f16;

struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(16) @group(0) var<storage, read> numbers_0 : array<vec4<f16>>;

@binding(17) @group(0) var<storage, read_write> a_0 : array<vec4<f16>>;

@binding(18) @group(0) var<storage, read_write> b_1 : array<vec4<f16>>;

@binding(19) @group(0) var<storage, read_write> gives_1 : array<vec4<f16>>;

fn read_0( k_0 : vec4<f16>) -> vec4<f16>
{
    return k_0;
}

var<workgroup> near_0 : array<vec4<f16>, i32(324)>;

fn given_0( p_0 : vec2<i32>,  k_1 : u32) -> vec4<f16>
{
    var _S1 : vec4<f16> = vec4<f16>(vec4<i32>(i32(0)));
    var _S2 : i32 = p_0.x;
    var there_0 : bool;
    if((_S2 >= i32(0)))
    {
        there_0 = ((p_0.y) >= i32(0));
    }
    else
    {
        there_0 = false;
    }
    if(there_0)
    {
        there_0 = (_S2 < i32(layer_0.w_0));
    }
    else
    {
        there_0 = false;
    }
    if(there_0)
    {
        there_0 = ((p_0.y) < i32(layer_0.h_0));
    }
    else
    {
        there_0 = false;
    }
    var v_0 : vec4<f16>;
    if(there_0)
    {
        v_0 = read_0(a_0[(u32(((p_0.y) >> ((layer_0.half_0)))) * (((layer_0.w_0) >> ((layer_0.half_0)))) + u32((_S2 >> ((layer_0.half_0))))) * layer_0.left_0 + k_1]);
    }
    else
    {
        v_0 = _S1;
    }
    if(there_0)
    {
        there_0 = (layer_0.half_0) != u32(0);
    }
    else
    {
        there_0 = false;
    }
    if(there_0)
    {
        v_0 = min(v_0 + read_0(b_1[(u32(p_0.y) * layer_0.w_0 + u32(_S2)) * layer_0.right_0 + k_1]), vec4<f16>(vec4<i32>(i32(255))));
    }
    return v_0;
}

fn settled_0( v_1 : vec4<f32>) -> vec4<f16>
{
    return vec4<f16>(clamp(round(v_1), vec4<f32>(vec4<i32>(i32(0))), vec4<f32>(vec4<i32>(i32(255)))));
}

fn keep4_0( f_0 : vec4<f16>) -> vec4<f16>
{
    return f_0;
}

@compute
@workgroup_size(8, 8, 1)
fn fold(@builtin(workgroup_id) g_0 : vec3<u32>, @builtin(local_invocation_id) l_1 : vec3<u32>, @builtin(local_invocation_index) me_0 : u32)
{
    var corner_0 : vec2<i32> = vec2<i32>(g_0.xy) * vec2<i32>(i32(8), i32(8)) * vec2<i32>(i32(2));
    var _S3 : vec2<u32> = vec2<u32>(corner_0) + l_1.xy * vec2<u32>(u32(2));
    var _S4 : u32 = g_0.z;
    var _S5 : u32 = layer_0.first_0 + _S4 / u32(2) * (layer_0.left_0 * u32(144) + u32(4)) + _S4 % u32(2) * u32(2);
    var _S6 : u32 = l_1.y * u32(2) * u32(18) + l_1.x * u32(2);
    var sum_0 : array<vec4<f32>, i32(8)>;
    sum_0[u32(0)] = vec4<f32>(read_0(numbers_0[_S5]));
    var _S7 : u32 = _S5 + u32(1);
    sum_0[u32(1)] = vec4<f32>(read_0(numbers_0[_S7]));
    sum_0[u32(2)] = vec4<f32>(read_0(numbers_0[_S5]));
    sum_0[u32(3)] = vec4<f32>(read_0(numbers_0[_S7]));
    sum_0[u32(4)] = vec4<f32>(read_0(numbers_0[_S5]));
    sum_0[u32(5)] = vec4<f32>(read_0(numbers_0[_S7]));
    sum_0[u32(6)] = vec4<f32>(read_0(numbers_0[_S5]));
    sum_0[u32(7)] = vec4<f32>(read_0(numbers_0[_S7]));
    var k_2 : u32 = u32(0);
    loop
    {
        if((k_2 < (layer_0.left_0)))
        {
        }
        else
        {
            break;
        }
        var i_0 : u32 = me_0;
        loop
        {
            if((i_0 < u32(324)))
            {
            }
            else
            {
                break;
            }
            near_0[i_0] = given_0(corner_0 + vec2<i32>(i32(i_0 % u32(18)), i32(i_0 / u32(18))) - vec2<i32>(i32(1)), k_2);
            i_0 = i_0 + u32(64);
        }
        workgroupBarrier();
        var part_0 : array<vec4<f16>, i32(8)>;
        var _S8 : vec4<f16> = vec4<f16>(vec4<i32>(i32(0)));
        part_0[u32(0)] = _S8;
        part_0[u32(1)] = _S8;
        part_0[u32(2)] = _S8;
        part_0[u32(3)] = _S8;
        part_0[u32(4)] = _S8;
        part_0[u32(5)] = _S8;
        part_0[u32(6)] = _S8;
        part_0[u32(7)] = _S8;
        var row_0 : u32 = u32(0);
        loop
        {
            if((row_0 < u32(3)))
            {
            }
            else
            {
                break;
            }
            var m_0 : array<vec4<f16>, i32(8)>;
            var _S9 : u32 = _S5 + u32(4);
            var _S10 : u32 = row_0 * u32(3);
            var _S11 : u32 = k_2 % u32(4) * u32(4);
            var _S12 : u32 = _S11 * u32(4);
            m_0[u32(0)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S12]);
            var _S13 : u32 = (_S11 + u32(1)) * u32(4);
            m_0[u32(1)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S13]);
            var _S14 : u32 = (_S11 + u32(2)) * u32(4);
            m_0[u32(2)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S14]);
            var _S15 : u32 = (_S11 + u32(3)) * u32(4);
            m_0[u32(3)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S15]);
            m_0[u32(4)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S12 + u32(1)]);
            m_0[u32(5)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S13 + u32(1)]);
            m_0[u32(6)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S14 + u32(1)]);
            m_0[u32(7)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10) * u32(64) + _S15 + u32(1)]);
            var _S16 : u32 = _S6 + row_0 * u32(18);
            var _S17 : vec4<f16> = vec4<f16>(near_0[_S16].x);
            var _S18 : vec4<f16> = vec4<f16>(near_0[_S16].y);
            var _S19 : vec4<f16> = vec4<f16>(near_0[_S16].z);
            var _S20 : vec4<f16> = vec4<f16>(near_0[_S16].w);
            var _S21 : vec4<f16> = part_0[u32(0)] + (m_0[i32(0)] * _S17 + m_0[i32(1)] * _S18 + m_0[i32(2)] * _S19 + m_0[i32(3)] * _S20);
            var _S22 : vec4<f16> = part_0[u32(1)] + (m_0[i32(4)] * _S17 + m_0[i32(5)] * _S18 + m_0[i32(6)] * _S19 + m_0[i32(7)] * _S20);
            var _S23 : u32 = _S16 + u32(1);
            var _S24 : vec4<f16> = vec4<f16>(near_0[_S23].x);
            var _S25 : vec4<f16> = vec4<f16>(near_0[_S23].y);
            var _S26 : vec4<f16> = vec4<f16>(near_0[_S23].z);
            var _S27 : vec4<f16> = vec4<f16>(near_0[_S23].w);
            var _S28 : vec4<f16> = part_0[u32(2)] + (m_0[i32(0)] * _S24 + m_0[i32(1)] * _S25 + m_0[i32(2)] * _S26 + m_0[i32(3)] * _S27);
            var _S29 : vec4<f16> = part_0[u32(3)] + (m_0[i32(4)] * _S24 + m_0[i32(5)] * _S25 + m_0[i32(6)] * _S26 + m_0[i32(7)] * _S27);
            var _S30 : u32 = row_0 + u32(1);
            var _S31 : u32 = _S6 + _S30 * u32(18);
            var _S32 : vec4<f16> = vec4<f16>(near_0[_S31].x);
            var _S33 : vec4<f16> = vec4<f16>(near_0[_S31].y);
            var _S34 : vec4<f16> = vec4<f16>(near_0[_S31].z);
            var _S35 : vec4<f16> = vec4<f16>(near_0[_S31].w);
            var _S36 : vec4<f16> = part_0[u32(4)] + (m_0[i32(0)] * _S32 + m_0[i32(1)] * _S33 + m_0[i32(2)] * _S34 + m_0[i32(3)] * _S35);
            var _S37 : vec4<f16> = part_0[u32(5)] + (m_0[i32(4)] * _S32 + m_0[i32(5)] * _S33 + m_0[i32(6)] * _S34 + m_0[i32(7)] * _S35);
            var _S38 : u32 = _S31 + u32(1);
            var _S39 : vec4<f16> = vec4<f16>(near_0[_S38].x);
            var _S40 : vec4<f16> = vec4<f16>(near_0[_S38].y);
            var _S41 : vec4<f16> = vec4<f16>(near_0[_S38].z);
            var _S42 : vec4<f16> = vec4<f16>(near_0[_S38].w);
            var _S43 : vec4<f16> = part_0[u32(6)] + (m_0[i32(0)] * _S39 + m_0[i32(1)] * _S40 + m_0[i32(2)] * _S41 + m_0[i32(3)] * _S42);
            var _S44 : vec4<f16> = part_0[u32(7)] + (m_0[i32(4)] * _S39 + m_0[i32(5)] * _S40 + m_0[i32(6)] * _S41 + m_0[i32(7)] * _S42);
            var m_1 : array<vec4<f16>, i32(8)>;
            m_1[u32(0)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S12]);
            m_1[u32(1)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S13]);
            m_1[u32(2)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S14]);
            m_1[u32(3)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S15]);
            m_1[u32(4)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S12 + u32(1)]);
            m_1[u32(5)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S13 + u32(1)]);
            m_1[u32(6)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S14 + u32(1)]);
            m_1[u32(7)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(1)) * u32(64) + _S15 + u32(1)]);
            var _S45 : vec4<f16> = vec4<f16>(near_0[_S23].x);
            var _S46 : vec4<f16> = vec4<f16>(near_0[_S23].y);
            var _S47 : vec4<f16> = vec4<f16>(near_0[_S23].z);
            var _S48 : vec4<f16> = vec4<f16>(near_0[_S23].w);
            var _S49 : vec4<f16> = _S21 + (m_1[i32(0)] * _S45 + m_1[i32(1)] * _S46 + m_1[i32(2)] * _S47 + m_1[i32(3)] * _S48);
            var _S50 : vec4<f16> = _S22 + (m_1[i32(4)] * _S45 + m_1[i32(5)] * _S46 + m_1[i32(6)] * _S47 + m_1[i32(7)] * _S48);
            var _S51 : vec4<f16> = vec4<f16>(near_0[_S23 + u32(1)].x);
            var _S52 : vec4<f16> = vec4<f16>(near_0[_S23 + u32(1)].y);
            var _S53 : vec4<f16> = vec4<f16>(near_0[_S23 + u32(1)].z);
            var _S54 : vec4<f16> = vec4<f16>(near_0[_S23 + u32(1)].w);
            var _S55 : vec4<f16> = _S28 + (m_1[i32(0)] * _S51 + m_1[i32(1)] * _S52 + m_1[i32(2)] * _S53 + m_1[i32(3)] * _S54);
            var _S56 : vec4<f16> = _S29 + (m_1[i32(4)] * _S51 + m_1[i32(5)] * _S52 + m_1[i32(6)] * _S53 + m_1[i32(7)] * _S54);
            var _S57 : vec4<f16> = vec4<f16>(near_0[_S38].x);
            var _S58 : vec4<f16> = vec4<f16>(near_0[_S38].y);
            var _S59 : vec4<f16> = vec4<f16>(near_0[_S38].z);
            var _S60 : vec4<f16> = vec4<f16>(near_0[_S38].w);
            var _S61 : vec4<f16> = _S36 + (m_1[i32(0)] * _S57 + m_1[i32(1)] * _S58 + m_1[i32(2)] * _S59 + m_1[i32(3)] * _S60);
            var _S62 : vec4<f16> = _S37 + (m_1[i32(4)] * _S57 + m_1[i32(5)] * _S58 + m_1[i32(6)] * _S59 + m_1[i32(7)] * _S60);
            var _S63 : vec4<f16> = vec4<f16>(near_0[_S38 + u32(1)].x);
            var _S64 : vec4<f16> = vec4<f16>(near_0[_S38 + u32(1)].y);
            var _S65 : vec4<f16> = vec4<f16>(near_0[_S38 + u32(1)].z);
            var _S66 : vec4<f16> = vec4<f16>(near_0[_S38 + u32(1)].w);
            var _S67 : vec4<f16> = _S43 + (m_1[i32(0)] * _S63 + m_1[i32(1)] * _S64 + m_1[i32(2)] * _S65 + m_1[i32(3)] * _S66);
            var _S68 : vec4<f16> = _S44 + (m_1[i32(4)] * _S63 + m_1[i32(5)] * _S64 + m_1[i32(6)] * _S65 + m_1[i32(7)] * _S66);
            var m_2 : array<vec4<f16>, i32(8)>;
            m_2[u32(0)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S12]);
            m_2[u32(1)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S13]);
            m_2[u32(2)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S14]);
            m_2[u32(3)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S15]);
            m_2[u32(4)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S12 + u32(1)]);
            m_2[u32(5)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S13 + u32(1)]);
            m_2[u32(6)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S14 + u32(1)]);
            m_2[u32(7)] = read_0(numbers_0[_S9 + (k_2 / u32(4) * u32(9) + _S10 + u32(2)) * u32(64) + _S15 + u32(1)]);
            var _S69 : u32 = _S16 + u32(2);
            var _S70 : vec4<f16> = vec4<f16>(near_0[_S69].x);
            var _S71 : vec4<f16> = vec4<f16>(near_0[_S69].y);
            var _S72 : vec4<f16> = vec4<f16>(near_0[_S69].z);
            var _S73 : vec4<f16> = vec4<f16>(near_0[_S69].w);
            part_0[u32(0)] = _S49 + (m_2[i32(0)] * _S70 + m_2[i32(1)] * _S71 + m_2[i32(2)] * _S72 + m_2[i32(3)] * _S73);
            part_0[u32(1)] = _S50 + (m_2[i32(4)] * _S70 + m_2[i32(5)] * _S71 + m_2[i32(6)] * _S72 + m_2[i32(7)] * _S73);
            var _S74 : vec4<f16> = vec4<f16>(near_0[_S69 + u32(1)].x);
            var _S75 : vec4<f16> = vec4<f16>(near_0[_S69 + u32(1)].y);
            var _S76 : vec4<f16> = vec4<f16>(near_0[_S69 + u32(1)].z);
            var _S77 : vec4<f16> = vec4<f16>(near_0[_S69 + u32(1)].w);
            part_0[u32(2)] = _S55 + (m_2[i32(0)] * _S74 + m_2[i32(1)] * _S75 + m_2[i32(2)] * _S76 + m_2[i32(3)] * _S77);
            part_0[u32(3)] = _S56 + (m_2[i32(4)] * _S74 + m_2[i32(5)] * _S75 + m_2[i32(6)] * _S76 + m_2[i32(7)] * _S77);
            var _S78 : u32 = _S31 + u32(2);
            var _S79 : vec4<f16> = vec4<f16>(near_0[_S78].x);
            var _S80 : vec4<f16> = vec4<f16>(near_0[_S78].y);
            var _S81 : vec4<f16> = vec4<f16>(near_0[_S78].z);
            var _S82 : vec4<f16> = vec4<f16>(near_0[_S78].w);
            part_0[u32(4)] = _S61 + (m_2[i32(0)] * _S79 + m_2[i32(1)] * _S80 + m_2[i32(2)] * _S81 + m_2[i32(3)] * _S82);
            part_0[u32(5)] = _S62 + (m_2[i32(4)] * _S79 + m_2[i32(5)] * _S80 + m_2[i32(6)] * _S81 + m_2[i32(7)] * _S82);
            var _S83 : vec4<f16> = vec4<f16>(near_0[_S78 + u32(1)].x);
            var _S84 : vec4<f16> = vec4<f16>(near_0[_S78 + u32(1)].y);
            var _S85 : vec4<f16> = vec4<f16>(near_0[_S78 + u32(1)].z);
            var _S86 : vec4<f16> = vec4<f16>(near_0[_S78 + u32(1)].w);
            part_0[u32(6)] = _S67 + (m_2[i32(0)] * _S83 + m_2[i32(1)] * _S84 + m_2[i32(2)] * _S85 + m_2[i32(3)] * _S86);
            part_0[u32(7)] = _S68 + (m_2[i32(4)] * _S83 + m_2[i32(5)] * _S84 + m_2[i32(6)] * _S85 + m_2[i32(7)] * _S86);
            row_0 = _S30;
        }
        sum_0[u32(0)] = sum_0[u32(0)] + vec4<f32>(part_0[u32(0)]);
        sum_0[u32(1)] = sum_0[u32(1)] + vec4<f32>(part_0[u32(1)]);
        sum_0[u32(2)] = sum_0[u32(2)] + vec4<f32>(part_0[u32(2)]);
        sum_0[u32(3)] = sum_0[u32(3)] + vec4<f32>(part_0[u32(3)]);
        sum_0[u32(4)] = sum_0[u32(4)] + vec4<f32>(part_0[u32(4)]);
        sum_0[u32(5)] = sum_0[u32(5)] + vec4<f32>(part_0[u32(5)]);
        sum_0[u32(6)] = sum_0[u32(6)] + vec4<f32>(part_0[u32(6)]);
        sum_0[u32(7)] = sum_0[u32(7)] + vec4<f32>(part_0[u32(7)]);
        workgroupBarrier();
        k_2 = k_2 + u32(1);
    }
    var _S87 : u32 = _S3.x;
    var _S88 : u32 = _S3.y;
    var _S89 : bool;
    if((_S87 < (layer_0.w_0)))
    {
        _S89 = (_S88 < (layer_0.h_0));
    }
    else
    {
        _S89 = false;
    }
    if(_S89)
    {
        var _S90 : u32 = _S4 * u32(2);
        gives_1[(_S88 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S90] = keep4_0(settled_0(sum_0[u32(0)]));
        gives_1[(_S88 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S90 + u32(1)] = keep4_0(settled_0(sum_0[u32(1)]));
    }
    var x_1 : u32 = _S87 + u32(1);
    if((x_1 < (layer_0.w_0)))
    {
        _S89 = (_S88 < (layer_0.h_0));
    }
    else
    {
        _S89 = false;
    }
    if(_S89)
    {
        var _S91 : u32 = _S4 * u32(2);
        gives_1[(_S88 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S91] = keep4_0(settled_0(sum_0[u32(2)]));
        gives_1[(_S88 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S91 + u32(1)] = keep4_0(settled_0(sum_0[u32(3)]));
    }
    var y_1 : u32 = _S88 + u32(1);
    if((_S87 < (layer_0.w_0)))
    {
        _S89 = (y_1 < (layer_0.h_0));
    }
    else
    {
        _S89 = false;
    }
    if(_S89)
    {
        var _S92 : u32 = _S4 * u32(2);
        gives_1[(y_1 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S92] = keep4_0(settled_0(sum_0[u32(4)]));
        gives_1[(y_1 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S92 + u32(1)] = keep4_0(settled_0(sum_0[u32(5)]));
    }
    if((x_1 < (layer_0.w_0)))
    {
        _S89 = (y_1 < (layer_0.h_0));
    }
    else
    {
        _S89 = false;
    }
    if(_S89)
    {
        var _S93 : u32 = _S4 * u32(2);
        gives_1[(y_1 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S93] = keep4_0(settled_0(sum_0[u32(6)]));
        gives_1[(y_1 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S93 + u32(1)] = keep4_0(settled_0(sum_0[u32(7)]));
    }
    return;
}

//// flat16
enable f16;

struct Layer_std140_0
{
    @align(16) w_0 : u32,
    @align(4) h_0 : u32,
    @align(8) left_0 : u32,
    @align(4) right_0 : u32,
    @align(16) gives_0 : u32,
    @align(4) first_0 : u32,
    @align(8) half_0 : u32,
    @align(4) pool_0 : u32,
    @align(16) last_0 : u32,
    @align(4) x_0 : u32,
    @align(8) y_0 : u32,
    @align(4) l_0 : u32,
    @align(16) t_0 : u32,
    @align(4) r_0 : u32,
    @align(8) b_0 : u32,
    @align(4) W_0 : u32,
    @align(16) H_0 : u32,
    @align(4) kept_0 : f32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(16) @group(0) var<storage, read> numbers_0 : array<vec4<f16>>;

@binding(17) @group(0) var<storage, read_write> a_0 : array<vec4<f16>>;

@binding(18) @group(0) var<storage, read_write> b_1 : array<vec4<f16>>;

@binding(19) @group(0) var<storage, read_write> gives_1 : array<vec4<f16>>;

fn read_0( k_0 : vec4<f16>) -> vec4<f16>
{
    return k_0;
}

fn settled_0( v_0 : vec4<f32>) -> vec4<f16>
{
    return vec4<f16>(clamp(round(v_0), vec4<f32>(vec4<i32>(i32(0))), vec4<f32>(vec4<i32>(i32(255)))));
}

fn keep4_0( f_0 : vec4<f16>) -> vec4<f16>
{
    return f_0;
}

@compute
@workgroup_size(8, 8, 1)
fn flat(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var s_0 : u32;
    var many_0 : u32 = layer_0.pool_0 + u32(1);
    var _S1 : u32 = id_0.z;
    var o_0 : u32 = _S1 * u32(2);
    var _S2 : u32 = layer_0.first_0 + _S1 / u32(2) * (layer_0.left_0 * u32(16) + u32(4)) + _S1 % u32(2) * u32(2);
    var _S3 : u32 = id_0.x;
    var _S4 : u32 = _S3 * many_0;
    var _S5 : bool;
    if((_S4 >= (layer_0.w_0)))
    {
        _S5 = true;
    }
    else
    {
        _S5 = ((id_0.y * many_0) >= (layer_0.h_0));
    }
    if(_S5)
    {
        return;
    }
    var _S6 : vec4<f16> = vec4<f16>(vec4<f32>(-10000.0f));
    var most_0 : array<vec4<f16>, i32(2)>;
    most_0[i32(0)] = _S6;
    most_0[i32(1)] = _S6;
    var q_0 : u32 = u32(0);
    loop
    {
        if((q_0 < (many_0 * many_0)))
        {
        }
        else
        {
            break;
        }
        var _S7 : u32 = (id_0.y * many_0 + ((q_0 >> (u32(1))))) * layer_0.w_0 + _S4 + ((q_0 & (u32(1))));
        var _S8 : u32 = _S2 + u32(4);
        var _S9 : vec4<f32> = vec4<f32>(read_0(numbers_0[_S2 + u32(1)]));
        var v_1 : array<vec4<f32>, i32(2)>;
        v_1[i32(0)] = vec4<f32>(read_0(numbers_0[_S2]));
        v_1[i32(1)] = _S9;
        var k_1 : u32 = u32(0);
        var at_0 : u32 = _S8;
        loop
        {
            if((k_1 < (layer_0.left_0)))
            {
            }
            else
            {
                break;
            }
            var _S10 : vec4<f16> = read_0(a_0[_S7 * layer_0.left_0 + k_1]);
            s_0 = u32(0);
            loop
            {
                if((s_0 < u32(2)))
                {
                }
                else
                {
                    break;
                }
                v_1[s_0] = v_1[s_0] + vec4<f32>(read_0(numbers_0[at_0 + s_0]) * vec4<f16>(_S10.x) + read_0(numbers_0[at_0 + u32(4) + s_0]) * vec4<f16>(_S10.y) + read_0(numbers_0[at_0 + u32(8) + s_0]) * vec4<f16>(_S10.z) + read_0(numbers_0[at_0 + u32(12) + s_0]) * vec4<f16>(_S10.w));
                s_0 = s_0 + u32(1);
            }
            var at_1 : u32 = at_0 + u32(16);
            k_1 = k_1 + u32(1);
            at_0 = at_1;
        }
        s_0 = u32(0);
        loop
        {
            if((s_0 < u32(2)))
            {
            }
            else
            {
                break;
            }
            if((layer_0.kept_0) != 0.0f)
            {
                v_1[s_0] = v_1[s_0] + vec4<f32>(read_0(b_1[_S7 * layer_0.right_0 + o_0 + s_0])) * vec4<f32>(layer_0.kept_0);
            }
            var _S11 : u32 = s_0;
            var _S12 : vec4<f16> = most_0[_S11];
            var _S13 : vec4<f16>;
            if((layer_0.last_0) != u32(0))
            {
                _S13 = vec4<f16>(v_1[s_0]);
            }
            else
            {
                _S13 = settled_0(v_1[s_0]);
            }
            most_0[_S11] = max(_S12, _S13);
            s_0 = s_0 + u32(1);
        }
        q_0 = q_0 + u32(1);
    }
    var _S14 : u32 = id_0.y;
    var _S15 : u32 = layer_0.w_0 / many_0;
    var to_0 : u32 = (_S14 * _S15 + _S3) * layer_0.gives_0 + o_0;
    gives_1[to_0] = keep4_0(most_0[i32(0)]);
    gives_1[to_0 + u32(1)] = keep4_0(most_0[i32(1)]);
    return;
}

