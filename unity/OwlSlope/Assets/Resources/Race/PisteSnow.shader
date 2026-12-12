Shader "Owl/Groomed snow and powder" {
    Properties {
        [MainTexture] _BaseMap("Snow",2D)="white"{}
        [MainColor] _BaseColor("Tint",Color)=(1,1,1,1)
        _PowderMap("Soft snow",2D)="white"{}
        _Groomed("Corduroy",Float)=0
        [HideInInspector] _Cutoff("Cutoff",Float)=.5
        [HideInInspector] _Cull("Cull",Float)=2
    }
    SubShader {
        Tags {"RenderPipeline"="UniversalPipeline" "RenderType"="Opaque"}
        Pass {
            Tags {"LightMode"="UniversalForward"}
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_fog
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile _ _ADDITIONAL_LIGHTS_VERTEX _ADDITIONAL_LIGHTS
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            TEXTURE2D(_PowderMap); SAMPLER(sampler_PowderMap);
            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half _Groomed;
            CBUFFER_END
            half _OwlNight;
            float4 _OwlSnowContact;
            struct Varyings {
                float4 clip:SV_POSITION;
                float2 uv:TEXCOORD0;
                float3 world:TEXCOORD1;
                half3 normal:TEXCOORD2;
                float fog:TEXCOORD3;
                #if defined(_ADDITIONAL_LIGHTS_VERTEX)
                half3 lamps:TEXCOORD4;
                #endif
            };
            Varyings vert(float3 p:POSITION,float3 n:NORMAL,float2 uv:TEXCOORD0){
                Varyings o;
                o.world=TransformObjectToWorld(p);
                o.clip=TransformWorldToHClip(o.world);
                o.normal=TransformObjectToWorldNormal(n);
                o.fog=ComputeFogFactor(o.clip.z);
                o.uv=uv;
                #if defined(_ADDITIONAL_LIGHTS_VERTEX)
                o.lamps=VertexLighting(o.world,o.normal);
                #endif
                return o;
            }
            half4 frag(Varyings i):SV_Target{
                half3 n=normalize(i.normal);
                half3 surface=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,i.uv).rgb;
                // Angle the grain across the piste. Reduce parallel lines where they become subpixel.
                float2 drift=float2(i.uv.x*.61+i.uv.y*.27,i.uv.y*.85-i.uv.x*.19);
                half3 powder=SAMPLE_TEXTURE2D(_PowderMap,sampler_PowderMap,drift).rgb;
                half comb=_Groomed*(.50h-.32h*smoothstep(12.,42.,distance(_WorldSpaceCameraPos,i.world)));
                half3 albedo=_BaseColor.rgb*lerp(lerp(surface,powder,.34h),lerp(powder,surface,comb),_Groomed);
                Light sun=GetMainLight(TransformWorldToShadowCoord(i.world),i.world,half4(1,1,1,1));
                half key=saturate(dot(n,sun.direction));
                // Keep detail on sun-facing ridges. Shaded sides pick up more blue from the sky.
                half3 light=SampleSH(n)*half3(.90,.93,.97);
                light+=sun.color*sun.shadowAttenuation*(.07h+key*.55h);
                light+=half3(.02,.055,.12)*_OwlNight;
                half3 lamps=0;
                #if defined(_ADDITIONAL_LIGHTS)
                uint count=GetAdditionalLightsCount();
                for(uint index=0u;index<count;++index){
                    Light lamp=GetAdditionalLight(index,i.world);
                    lamps+=lamp.color*(lamp.distanceAttenuation*saturate(dot(n,lamp.direction)));
                }
                #elif defined(_ADDITIONAL_LIGHTS_VERTEX)
                lamps=i.lamps;
                #endif
                half3 snow=albedo*(light+lamps*.4h);
                half3 excess=max(snow-.88h,0);
                snow-=excess*(excess/(excess+.14h));
                float3 offset=i.world-_OwlSnowContact.xyz;
                half contact=saturate(1-dot(offset,offset)*1.45);
                snow*=1-_OwlSnowContact.w*contact*contact;
                return half4(MixFog(snow,i.fog),1);
            }
            ENDHLSL
        }
        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
    }
}
