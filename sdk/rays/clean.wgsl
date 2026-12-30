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
    @align(4) none_0 : u32,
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
    @align(4) none_0 : u32,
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
    @align(4) none_0 : u32,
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

fn even_0( y_1 : f32) -> f32
{
    var _S6 : f32;
    if((y_1 <= 1.57945760292932391e-06f))
    {
        _S6 = 1412.837646484375f * y_1;
    }
    else
    {
        if((y_1 <= 0.032208763062953949f))
        {
            _S6 = 1.6459317207336426f * pow(y_1, 0.43138498067855835f) - 0.0029413960874080658f;
        }
        else
        {
            _S6 = 0.19265325367450714f * log(y_1 + 0.0062602609395980835f) + 0.99862015247344971f;
        }
    }
    return _S6 / (0.19265325367450714f * log(65504.0078125f) + 0.99862015247344971f);
}

fn faces_0( u_1 : u32) -> vec3<f32>
{
    var p_1 : vec2<f32> = vec2<f32>(f32((u_1 & (u32(65535)))), f32((u_1 >> (u32(16))))) / vec2<f32>(65535.0f) * vec2<f32>(2.0f) - vec2<f32>(1.0f);
    var _S7 : vec3<f32> = vec3<f32>(p_1, 1.0f - abs(p_1.x) - abs(p_1.y));
    var n_0 : vec3<f32> = _S7;
    var t_1 : f32 = saturate(- _S7.z);
    var _S8 : f32;
    if(((_S7.x) >= 0.0f))
    {
        _S8 = - t_1;
    }
    else
    {
        _S8 = t_1;
    }
    n_0[i32(0)] = n_0[i32(0)] + _S8;
    if(((n_0.y) >= 0.0f))
    {
        _S8 = - t_1;
    }
    else
    {
        _S8 = t_1;
    }
    n_0[i32(1)] = n_0[i32(1)] + _S8;
    return normalize(n_0);
}

fn packed_0( c_1 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_1);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

@compute
@workgroup_size(8, 8, 1)
fn enter(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var _S9 : u32 = id_0.x;
    var _S10 : bool;
    if((_S9 >= (layer_0.w_0)))
    {
        _S10 = true;
    }
    else
    {
        _S10 = ((id_0.y) >= (layer_0.h_0));
    }
    if(_S10)
    {
        return;
    }
    var at_0 : u32 = (id_0.y * layer_0.w_0 + _S9) * u32(3);
    var p_2 : vec2<u32> = id_0.xy + vec2<u32>(layer_0.x_0, layer_0.y_0);
    var _S11 : vec3<f32> = vec3<f32>(vec3<i32>(i32(0)));
    var _S12 : u32 = p_2.x;
    if((_S12 < (layer_0.W_0)))
    {
        _S10 = ((p_2.y) < (layer_0.H_0));
    }
    else
    {
        _S10 = false;
    }
    var c_2 : vec3<f32>;
    var ink_1 : vec3<f32>;
    var n_1 : vec3<f32>;
    if(_S10)
    {
        var _S13 : Dot_std430_0 = dots_0[p_2.y * layer_0.W_0 + _S12];
        var there_0 : bool = (_S13.thing_0) != u32(4294967295);
        var _S14 : vec3<f32> = seen_0(&(_S13));
        var c_3 : vec3<f32> = _S14 * vec3<f32>(exposure_0[i32(0)]);
        var _S15 : vec3<f32> = vec3<f32>(even_0(c_3.x), even_0(c_3.y), even_0(c_3.z));
        if(there_0)
        {
            var _S16 : vec3<f32> = inked_0(&(_S13));
            c_2 = _S16;
        }
        else
        {
            c_2 = _S11;
        }
        if(there_0)
        {
            ink_1 = faces_0(_S13.facing_0);
        }
        else
        {
            ink_1 = _S11;
        }
        var _S17 : vec3<f32> = vec3<f32>(0.5f);
        var _S18 : vec3<f32> = ink_1 * _S17 + _S17;
        var _S19 : vec3<f32> = c_2;
        c_2 = _S15;
        ink_1 = _S19;
        n_1 = _S18;
    }
    else
    {
        c_2 = _S11;
        ink_1 = _S11;
        n_1 = _S11;
    }
    to_0[at_0] = packed_0(vec4<f32>(c_2, ink_1.x));
    to_0[at_0 + u32(1)] = packed_0(vec4<f32>(ink_1.yz, n_1.xy));
    to_0[at_0 + u32(2)] = packed_0(vec4<f32>(n_1.z, 0.0f, 0.0f, 0.0f));
    return;
}

//// leave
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
    @align(4) none_0 : u32,
};

@binding(14) @group(0) var<uniform> layer_0 : Layer_std140_0;
@binding(10) @group(0) var<storage, read_write> from_0 : array<vec2<u32>>;

@binding(11) @group(0) var<storage, read_write> to_0 : array<vec2<u32>>;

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

fn uneven_0( x_1 : f32) -> f32
{
    var _S3 : f32 = x_1 * (0.19265325367450714f * log(65504.0078125f) + 0.99862015247344971f);
    var _S4 : f32;
    if((_S3 <= 0.0022315171081572771f))
    {
        _S4 = _S3 / 1412.837646484375f;
    }
    else
    {
        if((_S3 <= 0.37097474932670593f))
        {
            _S4 = pow((_S3 + 0.0029413960874080658f) / 1.6459317207336426f, 2.3181149959564209f);
        }
        else
        {
            _S4 = exp((_S3 - 0.99862015247344971f) / 0.19265325367450714f) - 0.0062602609395980835f;
        }
    }
    return _S4;
}

fn colour_0( u_0 : u32) -> vec4<f32>
{
    var c_0 : vec4<f32> = vec4<f32>(f32((u_0 & (u32(255)))), f32((((u_0 >> (u32(8)))) & (u32(255)))), f32((((u_0 >> (u32(16)))) & (u32(255)))), f32((u_0 >> (u32(24))))) / vec4<f32>(255.0f);
    return c_0 * c_0;
}

fn inked_0( x_2 : ptr<function, Dot_std430_0>) -> vec3<f32>
{
    return max(colour_0((*x_2).ink_0).xyz, vec3<f32>(0.019999999552965164f));
}

fn packed_0( c_1 : vec4<f32>) -> vec2<u32>
{
    var h_1 : vec4<u32> = f32tof16_0(c_1);
    return vec2<u32>(((h_1.x) | ((((h_1.y) << (u32(16)))))), ((h_1.z) | ((((h_1.w) << (u32(16)))))));
}

@compute
@workgroup_size(8, 8, 1)
fn leave(@builtin(global_invocation_id) id_0 : vec3<u32>)
{
    var p_1 : vec2<u32> = id_0.xy + vec2<u32>(layer_0.l_0, layer_0.t_0);
    var _S5 : u32 = p_1.x;
    var _S6 : bool;
    if((_S5 >= (layer_0.r_0)))
    {
        _S6 = true;
    }
    else
    {
        _S6 = ((p_1.y) >= (layer_0.b_0));
    }
    if(_S6)
    {
        return;
    }
    var _S7 : u32 = p_1.y;
    var _S8 : vec3<f32> = max(opened_0(from_0[(_S7 - layer_0.y_0) * layer_0.w_0 + _S5 - layer_0.x_0]).xyz, vec3<f32>(vec3<i32>(i32(0))));
    var at_0 : u32 = _S7 * layer_0.W_0 + _S5;
    var _S9 : vec3<f32> = vec3<f32>(uneven_0(_S8.x), uneven_0(_S8.y), uneven_0(_S8.z)) / vec3<f32>(exposure_0[i32(0)]);
    var _S10 : Dot_std430_0 = dots_0[at_0];
    var _S11 : vec3<f32> = inked_0(&(_S10));
    to_0[at_0] = packed_0(vec4<f32>(_S9 / _S11, 1.0f));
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
    @align(4) none_0 : u32,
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

fn inside_0( p_1 : vec2<i32>) -> bool
{
    var _S3 : i32 = p_1.x;
    var _S4 : bool;
    if((_S3 >= i32(0)))
    {
        _S4 = ((p_1.y) >= i32(0));
    }
    else
    {
        _S4 = false;
    }
    if(_S4)
    {
        _S4 = (_S3 < i32(layer_0.w_0));
    }
    else
    {
        _S4 = false;
    }
    if(_S4)
    {
        _S4 = ((p_1.y) < i32(layer_0.h_0));
    }
    else
    {
        _S4 = false;
    }
    return _S4;
}

var<workgroup> near_0 : array<vec4<f32>, i32(324)>;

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
    var _S5 : bool;
    var corner_0 : vec2<i32> = vec2<i32>(g_0.xy) * vec2<i32>(i32(8), i32(8)) * vec2<i32>(i32(2));
    var p_2 : vec2<u32> = vec2<u32>(corner_0) + l_1.xy * vec2<u32>(u32(2));
    var _S6 : u32 = g_0.z;
    var _S7 : u32 = _S6 * u32(2);
    var all_0 : u32 = layer_0.left_0 + layer_0.right_0;
    var at_0 : u32 = layer_0.first_0 + _S6 * (all_0 * u32(72) + u32(2));
    var _S8 : u32 = l_1.y * u32(2) * u32(18) + l_1.x * u32(2);
    var sum_0 : array<vec4<f32>, i32(8)>;
    sum_0[u32(0)] = read_0(numbers_0[at_0]);
    var _S9 : u32 = at_0 + u32(1);
    sum_0[u32(1)] = read_0(numbers_0[_S9]);
    sum_0[u32(2)] = read_0(numbers_0[at_0]);
    sum_0[u32(3)] = read_0(numbers_0[_S9]);
    sum_0[u32(4)] = read_0(numbers_0[at_0]);
    sum_0[u32(5)] = read_0(numbers_0[_S9]);
    sum_0[u32(6)] = read_0(numbers_0[at_0]);
    sum_0[u32(7)] = read_0(numbers_0[_S9]);
    var at_1 : u32 = at_0 + u32(2);
    var k_1 : u32 = u32(0);
    var at_2 : u32 = at_1;
    loop
    {
        if((k_1 < all_0))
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
            var q_0 : vec2<i32> = corner_0 + vec2<i32>(i32(i_0 % u32(18)), i32(i_0 / u32(18))) - vec2<i32>(i32(1));
            var _S10 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
            var _S11 : bool = inside_0(q_0);
            if(_S11)
            {
                _S5 = (k_1 < (layer_0.left_0));
            }
            else
            {
                _S5 = false;
            }
            var v_0 : vec4<f32>;
            if(_S5)
            {
                v_0 = read_0(a_0[(u32(((q_0.y) >> ((layer_0.half_0)))) * (((layer_0.w_0) >> ((layer_0.half_0)))) + u32(((q_0.x) >> ((layer_0.half_0))))) * layer_0.left_0 + k_1]);
            }
            else
            {
                v_0 = _S10;
            }
            var _S12 : bool;
            if(_S11)
            {
                _S12 = (k_1 >= (layer_0.left_0));
            }
            else
            {
                _S12 = false;
            }
            var v_1 : vec4<f32>;
            if(_S12)
            {
                v_1 = read_0(b_1[(u32(q_0.y) * layer_0.w_0 + u32(q_0.x)) * layer_0.right_0 + k_1 - layer_0.left_0]);
            }
            else
            {
                v_1 = v_0;
            }
            near_0[i_0] = v_1;
            i_0 = i_0 + u32(64);
        }
        workgroupBarrier();
        var part_0 : array<vec4<f32>, i32(8)>;
        var _S13 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
        part_0[u32(0)] = _S13;
        part_0[u32(1)] = _S13;
        part_0[u32(2)] = _S13;
        part_0[u32(3)] = _S13;
        part_0[u32(4)] = _S13;
        part_0[u32(5)] = _S13;
        part_0[u32(6)] = _S13;
        part_0[u32(7)] = _S13;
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
            m_0[u32(0)] = read_0(numbers_0[at_2]);
            m_0[u32(1)] = read_0(numbers_0[at_2 + u32(1)]);
            m_0[u32(2)] = read_0(numbers_0[at_2 + u32(2)]);
            m_0[u32(3)] = read_0(numbers_0[at_2 + u32(3)]);
            m_0[u32(4)] = read_0(numbers_0[at_2 + u32(4)]);
            m_0[u32(5)] = read_0(numbers_0[at_2 + u32(5)]);
            m_0[u32(6)] = read_0(numbers_0[at_2 + u32(6)]);
            m_0[u32(7)] = read_0(numbers_0[at_2 + u32(7)]);
            var _S14 : u32 = _S8 + row_0 * u32(18);
            var _S15 : vec4<f32> = vec4<f32>(near_0[_S14].x);
            var _S16 : vec4<f32> = vec4<f32>(near_0[_S14].y);
            var _S17 : vec4<f32> = vec4<f32>(near_0[_S14].z);
            var _S18 : vec4<f32> = vec4<f32>(near_0[_S14].w);
            var _S19 : vec4<f32> = part_0[u32(0)] + (m_0[i32(0)] * _S15 + m_0[i32(1)] * _S16 + m_0[i32(2)] * _S17 + m_0[i32(3)] * _S18);
            var _S20 : vec4<f32> = part_0[u32(1)] + (m_0[i32(4)] * _S15 + m_0[i32(5)] * _S16 + m_0[i32(6)] * _S17 + m_0[i32(7)] * _S18);
            var _S21 : u32 = _S14 + u32(1);
            var _S22 : vec4<f32> = vec4<f32>(near_0[_S21].x);
            var _S23 : vec4<f32> = vec4<f32>(near_0[_S21].y);
            var _S24 : vec4<f32> = vec4<f32>(near_0[_S21].z);
            var _S25 : vec4<f32> = vec4<f32>(near_0[_S21].w);
            var _S26 : vec4<f32> = part_0[u32(2)] + (m_0[i32(0)] * _S22 + m_0[i32(1)] * _S23 + m_0[i32(2)] * _S24 + m_0[i32(3)] * _S25);
            var _S27 : vec4<f32> = part_0[u32(3)] + (m_0[i32(4)] * _S22 + m_0[i32(5)] * _S23 + m_0[i32(6)] * _S24 + m_0[i32(7)] * _S25);
            var _S28 : u32 = row_0 + u32(1);
            var _S29 : u32 = _S8 + _S28 * u32(18);
            var _S30 : vec4<f32> = vec4<f32>(near_0[_S29].x);
            var _S31 : vec4<f32> = vec4<f32>(near_0[_S29].y);
            var _S32 : vec4<f32> = vec4<f32>(near_0[_S29].z);
            var _S33 : vec4<f32> = vec4<f32>(near_0[_S29].w);
            var _S34 : vec4<f32> = part_0[u32(4)] + (m_0[i32(0)] * _S30 + m_0[i32(1)] * _S31 + m_0[i32(2)] * _S32 + m_0[i32(3)] * _S33);
            var _S35 : vec4<f32> = part_0[u32(5)] + (m_0[i32(4)] * _S30 + m_0[i32(5)] * _S31 + m_0[i32(6)] * _S32 + m_0[i32(7)] * _S33);
            var _S36 : u32 = _S29 + u32(1);
            var _S37 : vec4<f32> = vec4<f32>(near_0[_S36].x);
            var _S38 : vec4<f32> = vec4<f32>(near_0[_S36].y);
            var _S39 : vec4<f32> = vec4<f32>(near_0[_S36].z);
            var _S40 : vec4<f32> = vec4<f32>(near_0[_S36].w);
            var _S41 : vec4<f32> = part_0[u32(6)] + (m_0[i32(0)] * _S37 + m_0[i32(1)] * _S38 + m_0[i32(2)] * _S39 + m_0[i32(3)] * _S40);
            var _S42 : vec4<f32> = part_0[u32(7)] + (m_0[i32(4)] * _S37 + m_0[i32(5)] * _S38 + m_0[i32(6)] * _S39 + m_0[i32(7)] * _S40);
            var m_1 : array<vec4<f32>, i32(8)>;
            var _S43 : u32 = at_2 + u32(8);
            m_1[u32(0)] = read_0(numbers_0[_S43]);
            m_1[u32(1)] = read_0(numbers_0[_S43 + u32(1)]);
            m_1[u32(2)] = read_0(numbers_0[_S43 + u32(2)]);
            m_1[u32(3)] = read_0(numbers_0[_S43 + u32(3)]);
            m_1[u32(4)] = read_0(numbers_0[_S43 + u32(4)]);
            m_1[u32(5)] = read_0(numbers_0[_S43 + u32(5)]);
            m_1[u32(6)] = read_0(numbers_0[_S43 + u32(6)]);
            m_1[u32(7)] = read_0(numbers_0[_S43 + u32(7)]);
            var _S44 : vec4<f32> = vec4<f32>(near_0[_S21].x);
            var _S45 : vec4<f32> = vec4<f32>(near_0[_S21].y);
            var _S46 : vec4<f32> = vec4<f32>(near_0[_S21].z);
            var _S47 : vec4<f32> = vec4<f32>(near_0[_S21].w);
            var _S48 : vec4<f32> = _S19 + (m_1[i32(0)] * _S44 + m_1[i32(1)] * _S45 + m_1[i32(2)] * _S46 + m_1[i32(3)] * _S47);
            var _S49 : vec4<f32> = _S20 + (m_1[i32(4)] * _S44 + m_1[i32(5)] * _S45 + m_1[i32(6)] * _S46 + m_1[i32(7)] * _S47);
            var _S50 : vec4<f32> = vec4<f32>(near_0[_S21 + u32(1)].x);
            var _S51 : vec4<f32> = vec4<f32>(near_0[_S21 + u32(1)].y);
            var _S52 : vec4<f32> = vec4<f32>(near_0[_S21 + u32(1)].z);
            var _S53 : vec4<f32> = vec4<f32>(near_0[_S21 + u32(1)].w);
            var _S54 : vec4<f32> = _S26 + (m_1[i32(0)] * _S50 + m_1[i32(1)] * _S51 + m_1[i32(2)] * _S52 + m_1[i32(3)] * _S53);
            var _S55 : vec4<f32> = _S27 + (m_1[i32(4)] * _S50 + m_1[i32(5)] * _S51 + m_1[i32(6)] * _S52 + m_1[i32(7)] * _S53);
            var _S56 : vec4<f32> = vec4<f32>(near_0[_S36].x);
            var _S57 : vec4<f32> = vec4<f32>(near_0[_S36].y);
            var _S58 : vec4<f32> = vec4<f32>(near_0[_S36].z);
            var _S59 : vec4<f32> = vec4<f32>(near_0[_S36].w);
            var _S60 : vec4<f32> = _S34 + (m_1[i32(0)] * _S56 + m_1[i32(1)] * _S57 + m_1[i32(2)] * _S58 + m_1[i32(3)] * _S59);
            var _S61 : vec4<f32> = _S35 + (m_1[i32(4)] * _S56 + m_1[i32(5)] * _S57 + m_1[i32(6)] * _S58 + m_1[i32(7)] * _S59);
            var _S62 : vec4<f32> = vec4<f32>(near_0[_S36 + u32(1)].x);
            var _S63 : vec4<f32> = vec4<f32>(near_0[_S36 + u32(1)].y);
            var _S64 : vec4<f32> = vec4<f32>(near_0[_S36 + u32(1)].z);
            var _S65 : vec4<f32> = vec4<f32>(near_0[_S36 + u32(1)].w);
            var _S66 : vec4<f32> = _S41 + (m_1[i32(0)] * _S62 + m_1[i32(1)] * _S63 + m_1[i32(2)] * _S64 + m_1[i32(3)] * _S65);
            var _S67 : vec4<f32> = _S42 + (m_1[i32(4)] * _S62 + m_1[i32(5)] * _S63 + m_1[i32(6)] * _S64 + m_1[i32(7)] * _S65);
            var m_2 : array<vec4<f32>, i32(8)>;
            var _S68 : u32 = at_2 + u32(16);
            m_2[u32(0)] = read_0(numbers_0[_S68]);
            m_2[u32(1)] = read_0(numbers_0[_S68 + u32(1)]);
            m_2[u32(2)] = read_0(numbers_0[_S68 + u32(2)]);
            m_2[u32(3)] = read_0(numbers_0[_S68 + u32(3)]);
            m_2[u32(4)] = read_0(numbers_0[_S68 + u32(4)]);
            m_2[u32(5)] = read_0(numbers_0[_S68 + u32(5)]);
            m_2[u32(6)] = read_0(numbers_0[_S68 + u32(6)]);
            m_2[u32(7)] = read_0(numbers_0[_S68 + u32(7)]);
            var _S69 : u32 = _S14 + u32(2);
            var _S70 : vec4<f32> = vec4<f32>(near_0[_S69].x);
            var _S71 : vec4<f32> = vec4<f32>(near_0[_S69].y);
            var _S72 : vec4<f32> = vec4<f32>(near_0[_S69].z);
            var _S73 : vec4<f32> = vec4<f32>(near_0[_S69].w);
            part_0[u32(0)] = _S48 + (m_2[i32(0)] * _S70 + m_2[i32(1)] * _S71 + m_2[i32(2)] * _S72 + m_2[i32(3)] * _S73);
            part_0[u32(1)] = _S49 + (m_2[i32(4)] * _S70 + m_2[i32(5)] * _S71 + m_2[i32(6)] * _S72 + m_2[i32(7)] * _S73);
            var _S74 : vec4<f32> = vec4<f32>(near_0[_S69 + u32(1)].x);
            var _S75 : vec4<f32> = vec4<f32>(near_0[_S69 + u32(1)].y);
            var _S76 : vec4<f32> = vec4<f32>(near_0[_S69 + u32(1)].z);
            var _S77 : vec4<f32> = vec4<f32>(near_0[_S69 + u32(1)].w);
            part_0[u32(2)] = _S54 + (m_2[i32(0)] * _S74 + m_2[i32(1)] * _S75 + m_2[i32(2)] * _S76 + m_2[i32(3)] * _S77);
            part_0[u32(3)] = _S55 + (m_2[i32(4)] * _S74 + m_2[i32(5)] * _S75 + m_2[i32(6)] * _S76 + m_2[i32(7)] * _S77);
            var _S78 : u32 = _S29 + u32(2);
            var _S79 : vec4<f32> = vec4<f32>(near_0[_S78].x);
            var _S80 : vec4<f32> = vec4<f32>(near_0[_S78].y);
            var _S81 : vec4<f32> = vec4<f32>(near_0[_S78].z);
            var _S82 : vec4<f32> = vec4<f32>(near_0[_S78].w);
            part_0[u32(4)] = _S60 + (m_2[i32(0)] * _S79 + m_2[i32(1)] * _S80 + m_2[i32(2)] * _S81 + m_2[i32(3)] * _S82);
            part_0[u32(5)] = _S61 + (m_2[i32(4)] * _S79 + m_2[i32(5)] * _S80 + m_2[i32(6)] * _S81 + m_2[i32(7)] * _S82);
            var _S83 : vec4<f32> = vec4<f32>(near_0[_S78 + u32(1)].x);
            var _S84 : vec4<f32> = vec4<f32>(near_0[_S78 + u32(1)].y);
            var _S85 : vec4<f32> = vec4<f32>(near_0[_S78 + u32(1)].z);
            var _S86 : vec4<f32> = vec4<f32>(near_0[_S78 + u32(1)].w);
            part_0[u32(6)] = _S66 + (m_2[i32(0)] * _S83 + m_2[i32(1)] * _S84 + m_2[i32(2)] * _S85 + m_2[i32(3)] * _S86);
            part_0[u32(7)] = _S67 + (m_2[i32(4)] * _S83 + m_2[i32(5)] * _S84 + m_2[i32(6)] * _S85 + m_2[i32(7)] * _S86);
            var at_3 : u32 = at_2 + u32(24);
            row_0 = _S28;
            at_2 = at_3;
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
        k_1 = k_1 + u32(1);
    }
    var _S87 : u32 = p_2.x;
    if((_S87 >= (layer_0.w_0)))
    {
        _S5 = true;
    }
    else
    {
        _S5 = ((p_2.y) >= (layer_0.h_0));
    }
    if(_S5)
    {
        return;
    }
    if((_S7 >= (layer_0.gives_0)))
    {
        return;
    }
    if((layer_0.last_0) == u32(0))
    {
        var _S88 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
        sum_0[u32(0)] = max(sum_0[u32(0)], _S88);
        sum_0[u32(2)] = max(sum_0[u32(2)], _S88);
        sum_0[u32(4)] = max(sum_0[u32(4)], _S88);
        sum_0[u32(6)] = max(sum_0[u32(6)], _S88);
    }
    if((layer_0.pool_0) != u32(0))
    {
        gives_1[((((p_2.y) >> (u32(1)))) * (((layer_0.w_0) >> (u32(1)))) + ((_S87 >> (u32(1))))) * layer_0.gives_0 + _S7] = keep4_0(max(max(sum_0[u32(0)], sum_0[u32(2)]), max(sum_0[u32(4)], sum_0[u32(6)])));
    }
    else
    {
        var _S89 : u32 = p_2.y;
        if((_S87 < (layer_0.w_0)))
        {
            _S5 = (_S89 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(_S89 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S7] = keep4_0(sum_0[u32(0)]);
        }
        var x_1 : u32 = _S87 + u32(1);
        if((x_1 < (layer_0.w_0)))
        {
            _S5 = (_S89 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(_S89 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S7] = keep4_0(sum_0[u32(2)]);
        }
        var y_1 : u32 = _S89 + u32(1);
        if((_S87 < (layer_0.w_0)))
        {
            _S5 = (y_1 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(y_1 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S7] = keep4_0(sum_0[u32(4)]);
        }
        if((x_1 < (layer_0.w_0)))
        {
            _S5 = (y_1 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(y_1 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S7] = keep4_0(sum_0[u32(6)]);
        }
    }
    if(((_S7 + u32(1)) >= (layer_0.gives_0)))
    {
        return;
    }
    if((layer_0.last_0) == u32(0))
    {
        var _S90 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
        sum_0[u32(1)] = max(sum_0[u32(1)], _S90);
        sum_0[u32(3)] = max(sum_0[u32(3)], _S90);
        sum_0[u32(5)] = max(sum_0[u32(5)], _S90);
        sum_0[u32(7)] = max(sum_0[u32(7)], _S90);
    }
    if((layer_0.pool_0) != u32(0))
    {
        gives_1[((((p_2.y) >> (u32(1)))) * (((layer_0.w_0) >> (u32(1)))) + ((_S87 >> (u32(1))))) * layer_0.gives_0 + _S7 + u32(1)] = keep4_0(max(max(sum_0[u32(1)], sum_0[u32(3)]), max(sum_0[u32(5)], sum_0[u32(7)])));
    }
    else
    {
        var _S91 : u32 = p_2.y;
        if((_S87 < (layer_0.w_0)))
        {
            _S5 = (_S91 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(_S91 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S7 + u32(1)] = keep4_0(sum_0[u32(1)]);
        }
        var x_2 : u32 = _S87 + u32(1);
        if((x_2 < (layer_0.w_0)))
        {
            _S5 = (_S91 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(_S91 * layer_0.w_0 + x_2) * layer_0.gives_0 + _S7 + u32(1)] = keep4_0(sum_0[u32(3)]);
        }
        var y_2 : u32 = _S91 + u32(1);
        if((_S87 < (layer_0.w_0)))
        {
            _S5 = (y_2 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(y_2 * layer_0.w_0 + _S87) * layer_0.gives_0 + _S7 + u32(1)] = keep4_0(sum_0[u32(5)]);
        }
        if((x_2 < (layer_0.w_0)))
        {
            _S5 = (y_2 < (layer_0.h_0));
        }
        else
        {
            _S5 = false;
        }
        if(_S5)
        {
            gives_1[(y_2 * layer_0.w_0 + x_2) * layer_0.gives_0 + _S7 + u32(1)] = keep4_0(sum_0[u32(7)]);
        }
    }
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
    @align(4) none_0 : u32,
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

fn inside_0( p_0 : vec2<i32>) -> bool
{
    var _S1 : i32 = p_0.x;
    var _S2 : bool;
    if((_S1 >= i32(0)))
    {
        _S2 = ((p_0.y) >= i32(0));
    }
    else
    {
        _S2 = false;
    }
    if(_S2)
    {
        _S2 = (_S1 < i32(layer_0.w_0));
    }
    else
    {
        _S2 = false;
    }
    if(_S2)
    {
        _S2 = ((p_0.y) < i32(layer_0.h_0));
    }
    else
    {
        _S2 = false;
    }
    return _S2;
}

var<workgroup> near_0 : array<vec4<f16>, i32(324)>;

fn keep4_0( f_0 : vec4<f16>) -> vec4<f16>
{
    return f_0;
}

@compute
@workgroup_size(8, 8, 1)
fn fold(@builtin(workgroup_id) g_0 : vec3<u32>, @builtin(local_invocation_id) l_1 : vec3<u32>, @builtin(local_invocation_index) me_0 : u32)
{
    var _S3 : bool;
    var corner_0 : vec2<i32> = vec2<i32>(g_0.xy) * vec2<i32>(i32(8), i32(8)) * vec2<i32>(i32(2));
    var p_1 : vec2<u32> = vec2<u32>(corner_0) + l_1.xy * vec2<u32>(u32(2));
    var _S4 : u32 = g_0.z;
    var _S5 : u32 = _S4 * u32(2);
    var all_0 : u32 = layer_0.left_0 + layer_0.right_0;
    var at_0 : u32 = layer_0.first_0 + _S4 * (all_0 * u32(72) + u32(2));
    var _S6 : u32 = l_1.y * u32(2) * u32(18) + l_1.x * u32(2);
    var sum_0 : array<vec4<f32>, i32(8)>;
    sum_0[u32(0)] = vec4<f32>(read_0(numbers_0[at_0]));
    var _S7 : u32 = at_0 + u32(1);
    sum_0[u32(1)] = vec4<f32>(read_0(numbers_0[_S7]));
    sum_0[u32(2)] = vec4<f32>(read_0(numbers_0[at_0]));
    sum_0[u32(3)] = vec4<f32>(read_0(numbers_0[_S7]));
    sum_0[u32(4)] = vec4<f32>(read_0(numbers_0[at_0]));
    sum_0[u32(5)] = vec4<f32>(read_0(numbers_0[_S7]));
    sum_0[u32(6)] = vec4<f32>(read_0(numbers_0[at_0]));
    sum_0[u32(7)] = vec4<f32>(read_0(numbers_0[_S7]));
    var at_1 : u32 = at_0 + u32(2);
    var k_1 : u32 = u32(0);
    var at_2 : u32 = at_1;
    loop
    {
        if((k_1 < all_0))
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
            var q_0 : vec2<i32> = corner_0 + vec2<i32>(i32(i_0 % u32(18)), i32(i_0 / u32(18))) - vec2<i32>(i32(1));
            var _S8 : vec4<f16> = vec4<f16>(vec4<i32>(i32(0)));
            var _S9 : bool = inside_0(q_0);
            if(_S9)
            {
                _S3 = (k_1 < (layer_0.left_0));
            }
            else
            {
                _S3 = false;
            }
            var v_0 : vec4<f16>;
            if(_S3)
            {
                v_0 = read_0(a_0[(u32(((q_0.y) >> ((layer_0.half_0)))) * (((layer_0.w_0) >> ((layer_0.half_0)))) + u32(((q_0.x) >> ((layer_0.half_0))))) * layer_0.left_0 + k_1]);
            }
            else
            {
                v_0 = _S8;
            }
            var _S10 : bool;
            if(_S9)
            {
                _S10 = (k_1 >= (layer_0.left_0));
            }
            else
            {
                _S10 = false;
            }
            var v_1 : vec4<f16>;
            if(_S10)
            {
                v_1 = read_0(b_1[(u32(q_0.y) * layer_0.w_0 + u32(q_0.x)) * layer_0.right_0 + k_1 - layer_0.left_0]);
            }
            else
            {
                v_1 = v_0;
            }
            near_0[i_0] = v_1;
            i_0 = i_0 + u32(64);
        }
        workgroupBarrier();
        var part_0 : array<vec4<f16>, i32(8)>;
        var _S11 : vec4<f16> = vec4<f16>(vec4<i32>(i32(0)));
        part_0[u32(0)] = _S11;
        part_0[u32(1)] = _S11;
        part_0[u32(2)] = _S11;
        part_0[u32(3)] = _S11;
        part_0[u32(4)] = _S11;
        part_0[u32(5)] = _S11;
        part_0[u32(6)] = _S11;
        part_0[u32(7)] = _S11;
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
            m_0[u32(0)] = read_0(numbers_0[at_2]);
            m_0[u32(1)] = read_0(numbers_0[at_2 + u32(1)]);
            m_0[u32(2)] = read_0(numbers_0[at_2 + u32(2)]);
            m_0[u32(3)] = read_0(numbers_0[at_2 + u32(3)]);
            m_0[u32(4)] = read_0(numbers_0[at_2 + u32(4)]);
            m_0[u32(5)] = read_0(numbers_0[at_2 + u32(5)]);
            m_0[u32(6)] = read_0(numbers_0[at_2 + u32(6)]);
            m_0[u32(7)] = read_0(numbers_0[at_2 + u32(7)]);
            var _S12 : u32 = _S6 + row_0 * u32(18);
            var _S13 : vec4<f16> = vec4<f16>(near_0[_S12].x);
            var _S14 : vec4<f16> = vec4<f16>(near_0[_S12].y);
            var _S15 : vec4<f16> = vec4<f16>(near_0[_S12].z);
            var _S16 : vec4<f16> = vec4<f16>(near_0[_S12].w);
            var _S17 : vec4<f16> = part_0[u32(0)] + (m_0[i32(0)] * _S13 + m_0[i32(1)] * _S14 + m_0[i32(2)] * _S15 + m_0[i32(3)] * _S16);
            var _S18 : vec4<f16> = part_0[u32(1)] + (m_0[i32(4)] * _S13 + m_0[i32(5)] * _S14 + m_0[i32(6)] * _S15 + m_0[i32(7)] * _S16);
            var _S19 : u32 = _S12 + u32(1);
            var _S20 : vec4<f16> = vec4<f16>(near_0[_S19].x);
            var _S21 : vec4<f16> = vec4<f16>(near_0[_S19].y);
            var _S22 : vec4<f16> = vec4<f16>(near_0[_S19].z);
            var _S23 : vec4<f16> = vec4<f16>(near_0[_S19].w);
            var _S24 : vec4<f16> = part_0[u32(2)] + (m_0[i32(0)] * _S20 + m_0[i32(1)] * _S21 + m_0[i32(2)] * _S22 + m_0[i32(3)] * _S23);
            var _S25 : vec4<f16> = part_0[u32(3)] + (m_0[i32(4)] * _S20 + m_0[i32(5)] * _S21 + m_0[i32(6)] * _S22 + m_0[i32(7)] * _S23);
            var _S26 : u32 = row_0 + u32(1);
            var _S27 : u32 = _S6 + _S26 * u32(18);
            var _S28 : vec4<f16> = vec4<f16>(near_0[_S27].x);
            var _S29 : vec4<f16> = vec4<f16>(near_0[_S27].y);
            var _S30 : vec4<f16> = vec4<f16>(near_0[_S27].z);
            var _S31 : vec4<f16> = vec4<f16>(near_0[_S27].w);
            var _S32 : vec4<f16> = part_0[u32(4)] + (m_0[i32(0)] * _S28 + m_0[i32(1)] * _S29 + m_0[i32(2)] * _S30 + m_0[i32(3)] * _S31);
            var _S33 : vec4<f16> = part_0[u32(5)] + (m_0[i32(4)] * _S28 + m_0[i32(5)] * _S29 + m_0[i32(6)] * _S30 + m_0[i32(7)] * _S31);
            var _S34 : u32 = _S27 + u32(1);
            var _S35 : vec4<f16> = vec4<f16>(near_0[_S34].x);
            var _S36 : vec4<f16> = vec4<f16>(near_0[_S34].y);
            var _S37 : vec4<f16> = vec4<f16>(near_0[_S34].z);
            var _S38 : vec4<f16> = vec4<f16>(near_0[_S34].w);
            var _S39 : vec4<f16> = part_0[u32(6)] + (m_0[i32(0)] * _S35 + m_0[i32(1)] * _S36 + m_0[i32(2)] * _S37 + m_0[i32(3)] * _S38);
            var _S40 : vec4<f16> = part_0[u32(7)] + (m_0[i32(4)] * _S35 + m_0[i32(5)] * _S36 + m_0[i32(6)] * _S37 + m_0[i32(7)] * _S38);
            var m_1 : array<vec4<f16>, i32(8)>;
            var _S41 : u32 = at_2 + u32(8);
            m_1[u32(0)] = read_0(numbers_0[_S41]);
            m_1[u32(1)] = read_0(numbers_0[_S41 + u32(1)]);
            m_1[u32(2)] = read_0(numbers_0[_S41 + u32(2)]);
            m_1[u32(3)] = read_0(numbers_0[_S41 + u32(3)]);
            m_1[u32(4)] = read_0(numbers_0[_S41 + u32(4)]);
            m_1[u32(5)] = read_0(numbers_0[_S41 + u32(5)]);
            m_1[u32(6)] = read_0(numbers_0[_S41 + u32(6)]);
            m_1[u32(7)] = read_0(numbers_0[_S41 + u32(7)]);
            var _S42 : vec4<f16> = vec4<f16>(near_0[_S19].x);
            var _S43 : vec4<f16> = vec4<f16>(near_0[_S19].y);
            var _S44 : vec4<f16> = vec4<f16>(near_0[_S19].z);
            var _S45 : vec4<f16> = vec4<f16>(near_0[_S19].w);
            var _S46 : vec4<f16> = _S17 + (m_1[i32(0)] * _S42 + m_1[i32(1)] * _S43 + m_1[i32(2)] * _S44 + m_1[i32(3)] * _S45);
            var _S47 : vec4<f16> = _S18 + (m_1[i32(4)] * _S42 + m_1[i32(5)] * _S43 + m_1[i32(6)] * _S44 + m_1[i32(7)] * _S45);
            var _S48 : vec4<f16> = vec4<f16>(near_0[_S19 + u32(1)].x);
            var _S49 : vec4<f16> = vec4<f16>(near_0[_S19 + u32(1)].y);
            var _S50 : vec4<f16> = vec4<f16>(near_0[_S19 + u32(1)].z);
            var _S51 : vec4<f16> = vec4<f16>(near_0[_S19 + u32(1)].w);
            var _S52 : vec4<f16> = _S24 + (m_1[i32(0)] * _S48 + m_1[i32(1)] * _S49 + m_1[i32(2)] * _S50 + m_1[i32(3)] * _S51);
            var _S53 : vec4<f16> = _S25 + (m_1[i32(4)] * _S48 + m_1[i32(5)] * _S49 + m_1[i32(6)] * _S50 + m_1[i32(7)] * _S51);
            var _S54 : vec4<f16> = vec4<f16>(near_0[_S34].x);
            var _S55 : vec4<f16> = vec4<f16>(near_0[_S34].y);
            var _S56 : vec4<f16> = vec4<f16>(near_0[_S34].z);
            var _S57 : vec4<f16> = vec4<f16>(near_0[_S34].w);
            var _S58 : vec4<f16> = _S32 + (m_1[i32(0)] * _S54 + m_1[i32(1)] * _S55 + m_1[i32(2)] * _S56 + m_1[i32(3)] * _S57);
            var _S59 : vec4<f16> = _S33 + (m_1[i32(4)] * _S54 + m_1[i32(5)] * _S55 + m_1[i32(6)] * _S56 + m_1[i32(7)] * _S57);
            var _S60 : vec4<f16> = vec4<f16>(near_0[_S34 + u32(1)].x);
            var _S61 : vec4<f16> = vec4<f16>(near_0[_S34 + u32(1)].y);
            var _S62 : vec4<f16> = vec4<f16>(near_0[_S34 + u32(1)].z);
            var _S63 : vec4<f16> = vec4<f16>(near_0[_S34 + u32(1)].w);
            var _S64 : vec4<f16> = _S39 + (m_1[i32(0)] * _S60 + m_1[i32(1)] * _S61 + m_1[i32(2)] * _S62 + m_1[i32(3)] * _S63);
            var _S65 : vec4<f16> = _S40 + (m_1[i32(4)] * _S60 + m_1[i32(5)] * _S61 + m_1[i32(6)] * _S62 + m_1[i32(7)] * _S63);
            var m_2 : array<vec4<f16>, i32(8)>;
            var _S66 : u32 = at_2 + u32(16);
            m_2[u32(0)] = read_0(numbers_0[_S66]);
            m_2[u32(1)] = read_0(numbers_0[_S66 + u32(1)]);
            m_2[u32(2)] = read_0(numbers_0[_S66 + u32(2)]);
            m_2[u32(3)] = read_0(numbers_0[_S66 + u32(3)]);
            m_2[u32(4)] = read_0(numbers_0[_S66 + u32(4)]);
            m_2[u32(5)] = read_0(numbers_0[_S66 + u32(5)]);
            m_2[u32(6)] = read_0(numbers_0[_S66 + u32(6)]);
            m_2[u32(7)] = read_0(numbers_0[_S66 + u32(7)]);
            var _S67 : u32 = _S12 + u32(2);
            var _S68 : vec4<f16> = vec4<f16>(near_0[_S67].x);
            var _S69 : vec4<f16> = vec4<f16>(near_0[_S67].y);
            var _S70 : vec4<f16> = vec4<f16>(near_0[_S67].z);
            var _S71 : vec4<f16> = vec4<f16>(near_0[_S67].w);
            part_0[u32(0)] = _S46 + (m_2[i32(0)] * _S68 + m_2[i32(1)] * _S69 + m_2[i32(2)] * _S70 + m_2[i32(3)] * _S71);
            part_0[u32(1)] = _S47 + (m_2[i32(4)] * _S68 + m_2[i32(5)] * _S69 + m_2[i32(6)] * _S70 + m_2[i32(7)] * _S71);
            var _S72 : vec4<f16> = vec4<f16>(near_0[_S67 + u32(1)].x);
            var _S73 : vec4<f16> = vec4<f16>(near_0[_S67 + u32(1)].y);
            var _S74 : vec4<f16> = vec4<f16>(near_0[_S67 + u32(1)].z);
            var _S75 : vec4<f16> = vec4<f16>(near_0[_S67 + u32(1)].w);
            part_0[u32(2)] = _S52 + (m_2[i32(0)] * _S72 + m_2[i32(1)] * _S73 + m_2[i32(2)] * _S74 + m_2[i32(3)] * _S75);
            part_0[u32(3)] = _S53 + (m_2[i32(4)] * _S72 + m_2[i32(5)] * _S73 + m_2[i32(6)] * _S74 + m_2[i32(7)] * _S75);
            var _S76 : u32 = _S27 + u32(2);
            var _S77 : vec4<f16> = vec4<f16>(near_0[_S76].x);
            var _S78 : vec4<f16> = vec4<f16>(near_0[_S76].y);
            var _S79 : vec4<f16> = vec4<f16>(near_0[_S76].z);
            var _S80 : vec4<f16> = vec4<f16>(near_0[_S76].w);
            part_0[u32(4)] = _S58 + (m_2[i32(0)] * _S77 + m_2[i32(1)] * _S78 + m_2[i32(2)] * _S79 + m_2[i32(3)] * _S80);
            part_0[u32(5)] = _S59 + (m_2[i32(4)] * _S77 + m_2[i32(5)] * _S78 + m_2[i32(6)] * _S79 + m_2[i32(7)] * _S80);
            var _S81 : vec4<f16> = vec4<f16>(near_0[_S76 + u32(1)].x);
            var _S82 : vec4<f16> = vec4<f16>(near_0[_S76 + u32(1)].y);
            var _S83 : vec4<f16> = vec4<f16>(near_0[_S76 + u32(1)].z);
            var _S84 : vec4<f16> = vec4<f16>(near_0[_S76 + u32(1)].w);
            part_0[u32(6)] = _S64 + (m_2[i32(0)] * _S81 + m_2[i32(1)] * _S82 + m_2[i32(2)] * _S83 + m_2[i32(3)] * _S84);
            part_0[u32(7)] = _S65 + (m_2[i32(4)] * _S81 + m_2[i32(5)] * _S82 + m_2[i32(6)] * _S83 + m_2[i32(7)] * _S84);
            var at_3 : u32 = at_2 + u32(24);
            row_0 = _S26;
            at_2 = at_3;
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
        k_1 = k_1 + u32(1);
    }
    var _S85 : u32 = p_1.x;
    if((_S85 >= (layer_0.w_0)))
    {
        _S3 = true;
    }
    else
    {
        _S3 = ((p_1.y) >= (layer_0.h_0));
    }
    if(_S3)
    {
        return;
    }
    if((_S5 >= (layer_0.gives_0)))
    {
        return;
    }
    if((layer_0.last_0) == u32(0))
    {
        var _S86 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
        sum_0[u32(0)] = max(sum_0[u32(0)], _S86);
        sum_0[u32(2)] = max(sum_0[u32(2)], _S86);
        sum_0[u32(4)] = max(sum_0[u32(4)], _S86);
        sum_0[u32(6)] = max(sum_0[u32(6)], _S86);
    }
    if((layer_0.pool_0) != u32(0))
    {
        gives_1[((((p_1.y) >> (u32(1)))) * (((layer_0.w_0) >> (u32(1)))) + ((_S85 >> (u32(1))))) * layer_0.gives_0 + _S5] = keep4_0(vec4<f16>(max(max(sum_0[u32(0)], sum_0[u32(2)]), max(sum_0[u32(4)], sum_0[u32(6)]))));
    }
    else
    {
        var _S87 : u32 = p_1.y;
        if((_S85 < (layer_0.w_0)))
        {
            _S3 = (_S87 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(_S87 * layer_0.w_0 + _S85) * layer_0.gives_0 + _S5] = keep4_0(vec4<f16>(sum_0[u32(0)]));
        }
        var x_1 : u32 = _S85 + u32(1);
        if((x_1 < (layer_0.w_0)))
        {
            _S3 = (_S87 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(_S87 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S5] = keep4_0(vec4<f16>(sum_0[u32(2)]));
        }
        var y_1 : u32 = _S87 + u32(1);
        if((_S85 < (layer_0.w_0)))
        {
            _S3 = (y_1 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(y_1 * layer_0.w_0 + _S85) * layer_0.gives_0 + _S5] = keep4_0(vec4<f16>(sum_0[u32(4)]));
        }
        if((x_1 < (layer_0.w_0)))
        {
            _S3 = (y_1 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(y_1 * layer_0.w_0 + x_1) * layer_0.gives_0 + _S5] = keep4_0(vec4<f16>(sum_0[u32(6)]));
        }
    }
    if(((_S5 + u32(1)) >= (layer_0.gives_0)))
    {
        return;
    }
    if((layer_0.last_0) == u32(0))
    {
        var _S88 : vec4<f32> = vec4<f32>(vec4<i32>(i32(0)));
        sum_0[u32(1)] = max(sum_0[u32(1)], _S88);
        sum_0[u32(3)] = max(sum_0[u32(3)], _S88);
        sum_0[u32(5)] = max(sum_0[u32(5)], _S88);
        sum_0[u32(7)] = max(sum_0[u32(7)], _S88);
    }
    if((layer_0.pool_0) != u32(0))
    {
        gives_1[((((p_1.y) >> (u32(1)))) * (((layer_0.w_0) >> (u32(1)))) + ((_S85 >> (u32(1))))) * layer_0.gives_0 + _S5 + u32(1)] = keep4_0(vec4<f16>(max(max(sum_0[u32(1)], sum_0[u32(3)]), max(sum_0[u32(5)], sum_0[u32(7)]))));
    }
    else
    {
        var _S89 : u32 = p_1.y;
        if((_S85 < (layer_0.w_0)))
        {
            _S3 = (_S89 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(_S89 * layer_0.w_0 + _S85) * layer_0.gives_0 + _S5 + u32(1)] = keep4_0(vec4<f16>(sum_0[u32(1)]));
        }
        var x_2 : u32 = _S85 + u32(1);
        if((x_2 < (layer_0.w_0)))
        {
            _S3 = (_S89 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(_S89 * layer_0.w_0 + x_2) * layer_0.gives_0 + _S5 + u32(1)] = keep4_0(vec4<f16>(sum_0[u32(3)]));
        }
        var y_2 : u32 = _S89 + u32(1);
        if((_S85 < (layer_0.w_0)))
        {
            _S3 = (y_2 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(y_2 * layer_0.w_0 + _S85) * layer_0.gives_0 + _S5 + u32(1)] = keep4_0(vec4<f16>(sum_0[u32(5)]));
        }
        if((x_2 < (layer_0.w_0)))
        {
            _S3 = (y_2 < (layer_0.h_0));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            gives_1[(y_2 * layer_0.w_0 + x_2) * layer_0.gives_0 + _S5 + u32(1)] = keep4_0(vec4<f16>(sum_0[u32(7)]));
        }
    }
    return;
}

