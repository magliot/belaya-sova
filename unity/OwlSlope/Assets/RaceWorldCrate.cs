using System.Collections.Generic;
using UnityEngine;

public partial class RaceWorld {
    internal CrateCourse crate;
    void InstallCrateRow(int first,int seg){
        for(int i=Items.Count-1;i>=first;i--)
            if(Items[i].kind=="coin"||Items[i].kind=="feather")Items.RemoveAt(i);
        int stage=seg/1000-crate.origin/StageLength;
        if(stage<0||stage>=StageCount)return;
        float length=RowLength(seg/1000,"normal"),lo=seg%1000*length,hi=Mathf.Min(StageLength,lo+length);
        float start=crate.origin+stage*StageLength;
        for(int k=0;k<2;k++){
            bool feather=k==1;var spots=CrateCourse.Spots(crate.lap,stage,feather);
            for(int i=CrateCourse.LowerBound(spots,lo);i<spots.Length&&spots[i].d<hi;i++){
                int slot=stage*1000+i+(feather?CrateCourse.Feather:0);
                int units=crate.Bundle(slot,false);if(units==0)continue;
                var p=spots[i];var o=Add(feather?"feather":"coin",start+p.d,p.x,1.1f,Mathf.Max(0,p.y));
                o.air=p.y>=0;o.crateSlot=slot;o.units=units;
            }
        }
        // Keep the main passage open. Higher laps add a moving rider or a visible off-line hazard in a free shoulder.
        int tier=Mathf.Min(4,crate.lap-1);
        if(tier==0)return;
        for(int i=first;i<Items.Count;i++)if(Items[i].kind=="npc"&&!Items[i].stand&&!Items[i].sit)
            Items[i].pace*=1+.04f*tier;
        if(seg%1000==0||Roll(seed,seg,1851)>=.04f*tier||hi-lo<32)return;
        float d=start+lo+.52f*(hi-lo);
        float side=Roll(seed,seg,1852)<.5f?-1:1;
        float x=side*(WidthAt(d)*.5f-1.6f);
        foreach(var o in Items){
            if(Mathf.Abs(o.originD-d)<18+o.length*.5f&&Mathf.Abs(o.originX-x)<3+o.width*.5f)return;
        }
        if(AlpineAt(d)&&TryFreeRideGap(d,out _))return;
        if(seg%3==0)Rock(200+20*x,d*20,false,14);
        else Person(200+20*x,d*20,48+tier*4,seg%2==0?"skier":"snowboarder",8,seg%7);
    }

    void MarkBundle(RaceItem item){
        if(item.kind!="coin"||!item.obj)return;
        var child=item.obj.transform.Find("Bundle count");
        if(item.units<=1){if(child)child.gameObject.SetActive(false);return;}
        if(!child){
            child=new GameObject("Bundle count").transform;child.SetParent(item.obj.transform,false);
            var mesh=child.gameObject.AddComponent<TextMesh>();
            mesh.fontSize=56;mesh.characterSize=.077f;mesh.anchor=TextAnchor.MiddleCenter;
            mesh.fontStyle=FontStyle.Bold;mesh.color=new Color(1,.92f,.38f);
        }
        child.gameObject.SetActive(true);child.localPosition=Vector3.up*.90f;
        child.GetComponent<TextMesh>().text="×"+item.units;
        if(Camera.main)child.rotation=Camera.main.transform.rotation;
    }
#if UNITY_EDITOR
    public List<RaceItem> SurveyCrateLap(int visit){
        seed=1911;mode="normal";BuildTurns();
        Items.Clear();
        var result=new List<RaceItem>();
        int start=visit*StageCount*1000,end=start+StageCount*1000;
        for(int seg=start;seg<end;seg=Following(seg)){
            int first=Items.Count;
            BuildRow(seg);
            for(int i=first;i<Items.Count;i++)
                if(Items[i].kind=="coin"||Items[i].kind=="feather")result.Add(Items[i]);
            float cursor=(seg/1000)*StageLength+(seg%1000)*RowLength(seg/1000,mode);
            Items.RemoveAll(o=>o.originD<cursor-190);
        }
        Items.Clear();return result;
    }
#endif
}
