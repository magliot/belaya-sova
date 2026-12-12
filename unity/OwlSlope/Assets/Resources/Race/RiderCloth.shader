Shader "Owl/Rider cloth" {
    Properties {
        [MainTexture] _BaseMap("Painted costume",2D)="white"{}
        [MainColor] _BaseColor("Tint",Color)=(1,1,1,1)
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
            CBUFFER_END
            half _OwlNight;
            half _OwlPortrait;
            struct Varyings { float4 clip:SV_POSITION; float2 uv:TEXCOORD0; half3 normal:TEXCOORD1; half3 eye:TEXCOORD2; };
            Varyings vert(float3 p:POSITION,float3 n:NORMAL,float2 uv:TEXCOORD0){
                Varyings o;
                float3 world=TransformObjectToWorld(p);
                o.clip=TransformWorldToHClip(world);
                o.normal=TransformObjectToWorldNormal(n);
                o.eye=GetWorldSpaceNormalizeViewDir(world);
                o.uv=uv;
                return o;
            }
            half4 frag(Varyings i):SV_Target{
                half3 paint=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,i.uv).rgb*_BaseColor.rgb;
                half3 n=normalize(i.normal);
                half face=saturate(dot(n,normalize(i.eye)));
                Light sun=GetMainLight();
                half wrap=saturate(dot(n,sun.direction)*.72h+.28h);
                // Sky and snow bounce keep the feather tips and eyes readable against the sun.
                half3 bounce=lerp(half3(.52,.61,.72),half3(.79,.84,.93),n.y*.5h+.5h);
                half3 day=bounce+sun.color*(wrap*.45h)+face*(.09h+_OwlPortrait*.12h);
                half3 moon=half3(.43,.58,.82)*(.73h+.27h*face+.22h*n.y);
                half edge=(1-face)*(1-face);
                half3 outline=lerp(half3(.16,.18,.21),half3(.20,.42,.71),_OwlNight);
                half3 lit=paint*lerp(day,moon,_OwlNight)+outline*edge*(.5h+.5h*saturate(n.y));
                return half4(lit,1);
            }
            ENDHLSL
        }
        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
    }
}
