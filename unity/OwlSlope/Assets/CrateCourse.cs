using System;
using UnityEngine;

// A slot is stage*1000 + ordinal (900 and above are feathers). Its owner is the lap it came from.
public sealed class CrateCourse {
    public const int Seed=1911, Patterns=5, Stages=9, Feather=900;
    public static int Pattern(int lap)=>Math.Min(lap,Patterns)-1;
    public static float Pace(int lap)=>lap<=1?1:lap==2?1.08f:lap==3?1.12f:lap==4?1.15f:1.16f;
    public struct Spot { public float d,x,y; }
    static Spot[][] catalog;
    readonly byte[][] marks;
    public readonly int lap,origin;
    public CrateCourse(int lap,string[] saved){
        this.lap=Math.Max(1,lap); origin=Pattern(this.lap)*RaceWorld.LapLength;
        if(catalog==null){
            string[] rows=Resources.Load<TextAsset>("Race/crate-course").text.Replace("\r","").Split('\n');
            catalog=new Spot[Patterns*Stages*2][];
            for(int r=0;r<catalog.Length;r++){
                byte[] bytes=Convert.FromBase64String(rows[r]);
                var spots=new Spot[bytes.Length/6];
                for(int i=0;i<spots.Length;i++){
                    int p=i*6;
                    spots[i]=new Spot{d=(bytes[p]+256*bytes[p+1])*.1f,x=(short)(bytes[p+2]+256*bytes[p+3])*.01f,
                        y=(short)(bytes[p+4]+256*bytes[p+5])*.01f};
                }
                catalog[r]=spots;
            }
        }
        marks=new byte[this.lap][];
        for(int i=0;i<marks.Length;i++){
            string hex=saved!=null&&i<saved.Length?saved[i]:null;
            marks[i]=new byte[2250];
            if(hex==null)continue;
            for(int n=0;n<Math.Min(hex.Length,2250);n++){
                char c=hex[n]; marks[i][n]=(byte)(c>='a'&&c<='f'?c-'a'+10:c>='0'&&c<='9'?c-'0':0);
            }
        }
    }
#if UNITY_EDITOR
    public string[] Saved(){
        return Array.ConvertAll(marks,row=>string.Concat(Array.ConvertAll(row,n=>n.ToString("x"))).TrimEnd('0'));
    }
#endif
    public static Spot[] Spots(int lap,int stage,bool feather)=>catalog[(Pattern(lap)*Stages+stage)*2+(feather?1:0)];
    // Map each original fruit to exactly one visible slot of the same stage on a later lap.
    public int Bundle(int slot,bool take){
        int stage=slot/1000,index=slot%1000;
        bool feather=index>=Feather;
        int target=Spots(lap,stage,feather).Length,count=0;
        for(int source=feather?lap:1;source<=lap;source++){
            int length=Spots(source,stage,feather).Length;
            int first=feather?index:(index*length+target-1)/target;
            int end=feather?index+1:((index+1)*length+target-1)/target;
            for(int n=first;n<end;n++){
                int id=stage*1000+n,bit=1<<(id%4);
                byte[] mask=marks[source-1];
                if((mask[id/4]&bit)!=0)continue;
                count++;if(take)mask[id/4]|=(byte)bit;
            }
        }
        return count;
    }
    public static int LowerBound(Spot[] spots,float distance){
        int lo=0,hi=spots.Length;
        while(lo<hi){int mid=(lo+hi)/2;if(spots[mid].d<distance)lo=mid+1;else hi=mid;}
        return lo;
    }
}
