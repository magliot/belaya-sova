using System;
using System.Collections.Generic;
using UnityEngine;

public sealed class RaceItem {
    public string kind,variant,character;
    public float distance,lane,width,height,length,lift,span;
    public bool consumed,judged,ridden,park,needsTrick,prizeLine,trickLine,air,stoneGate;
    public bool sb,kid,stand,sit,instr,walker;
    public int points;
    internal int crateSlot=-1,units=1;
    internal float originD,originX,scale=1,side,phase,age,pace,amp,yaw,lean,velocity,offset,windup,cooldown,stride;
    internal float release,from,to,vStart,vCruise,tau,pathSpan,airStart,airSpan,airLift,airBase;
    internal float landedAt=-10,travelled;
    internal float readyPose,throwPose;
    internal float turnRate,glidePace,sprayDistance=float.NaN;
    internal float mergeGateMetre,mergeGateLane;
    internal int knockedConeSide;
    internal float coneHitAt;
    internal int route;
    internal float fountainHitAt=-1;
    public bool ScoringPlane=>stoneGate||variant=="fountainGate";
    public bool PursuesRider=>kind=="snowBoulder"&&route==1;
    internal bool leap,small,decor;
    internal bool movingPoseReady;
    internal bool threwSnowball,honked;
    internal bool positioned,touchingPlayer,patrolPatient;
    internal int fisApproachSide;
    internal float fisClearance=float.PositiveInfinity;
    internal float previousLane,previousDistance,previousOffset;
    internal Vector2 throwEnd;
    internal float throwDuration,throwEndHeight,throwStartHeight,throwAimOffset,previousBallHeight;
    internal GameObject obj;
    internal GameObject prints;
    internal Mesh printMesh;
    internal int printCount=-1;
    public Renderer Visual=>obj?(variant=="trainingCones"?obj.GetComponentInChildren<Renderer>():obj.GetComponent<Renderer>()):null;
    internal SkinnedMeshRenderer skin;
    internal RaceWorld.PoseSlots poses;
    internal int anchorChunk=int.MinValue;
    internal Vector3 snowAnchor;
    internal float anchorHeading;
    internal ParticleSystem spray;
    // At 144 km one float step is 1.56 cm. Adding each physics tick to the
    // absolute metre snaps slow traffic to the device's frame rate.
    internal void AdvanceDownhill(float step){
        travelled+=step;
        distance=originD+travelled;
    }
    public void Consume(){consumed=true;if(obj)obj.SetActive(false);}
}

public partial class RaceWorld : MonoBehaviour {
    public readonly List<RaceItem> Items=new List<RaceItem>();
    readonly List<RaceItem> scenery=new List<RaceItem>();
    readonly Dictionary<string,Stack<GameObject>> pool=new Dictionary<string,Stack<GameObject>>();
    const float Ahead=115,Behind=30;
    int seed,chunk=int.MinValue,firstSegment=int.MaxValue,lastSegment=int.MinValue;
    float lastDistance,lastTime,letterDistance=float.PositiveInfinity;
    string mode,letter;
    bool letterAdded;
    public string Mode=>mode;
    internal float LetterDistance=>letterDistance;
    internal bool HelmetLimitReached {get;set;}
    public const int StageLength=4000, AlpineStage=8, StageCount=9, LapLength=StageLength*StageCount;
    public bool AlpineAt(float d)=>mode=="normal"&&d>=0&&StageAt(d)==AlpineStage;
    public static int StageAt(float d)=>Mathf.FloorToInt(Mathf.Max(0,d)/StageLength)%StageCount;
    public static float Roll(int seed,int row,int stream){
        unchecked{
            uint n=(uint)seed ^ ((uint)(row+1)*0x9e3779b1u) ^ ((uint)(stream+1)*0x85ebca6bu);
            n=(n^(n>>16))*0x21f0aaadu;n=(n^(n>>15))*0x735a2d97u;
            return (float)((n^(n>>15))/4294967296.0);
        }
    }
    public void Configure(int seed,string mode,CrateCourse course=null){
        crate=course;
        HelmetLimitReached=false;
        ClearObjects();this.seed=seed;this.mode=mode=="sled"||mode=="tubing"?mode:"normal";lastDistance=lastTime=0;snowVertices=null;
        firstSegment=int.MaxValue;lastSegment=int.MinValue;chunk=int.MinValue;
        letter=null;letterAdded=false;letterDistance=float.PositiveInfinity;
        firstTower=int.MinValue;BuildTurns();Refresh(crate?.origin??0,0);
    }
    public void SetLetter(float metres,string character){
        if(letterDistance==metres&&letter==character)return;
        for(int i=Items.Count-1;i>=0;i--)if(Items[i].kind=="letter"){Release(Items[i]);Items.RemoveAt(i);}
        letter=character;letterDistance=metres;letterAdded=false;
    }
    void ClearObjects(){foreach(var i in Items)Release(i);Items.Clear();foreach(var i in scenery)Release(i);scenery.Clear();ClearLandscape();summitTurns.Clear();plannedSummit=null;}
    static void DisposeOwned(UnityEngine.Object value){
        if(Application.isPlaying)Destroy(value);else DestroyImmediate(value);
    }
    void Release(RaceItem item){
        if(item.prints){DisposeOwned(item.printMesh);DisposeOwned(item.prints);}
        if(!item.obj)return;
        if(!pool.TryGetValue(item.variant,out var stack))pool[item.variant]=stack=new Stack<GameObject>();
        item.obj.SetActive(false);stack.Push(item.obj);
    }
    static float RowLength(int stage,string mode){
        if(mode=="normal"&&stage%StageCount==AlpineStage)return FreeRideSectionLength;
        if(mode=="tubing")return 33;if(mode=="sled")return 31;
        if(stage>=StageCount&&stage%StageCount==6)return 50;
        switch(stage%StageCount){case 0:return 62.5f;case 1:return 50;case 2:return 117;case 3:return 75;case 5:case 6:return 90;default:return 50;}
    }
    int Segment(float d){
        d=Mathf.Max(0,d);
        if(mode=="tubing"||mode=="sled")return Mathf.FloorToInt(d/RowLength(0,mode));
        int stage=Mathf.FloorToInt(d/StageLength);
        return stage*1000+Mathf.FloorToInt((d-stage*StageLength)/RowLength(stage,mode));
    }
    int Following(int seg){
        if(mode=="tubing"||mode=="sled")return seg+1;
        int stage=seg/1000,index=seg%1000;
        return (index+1)*RowLength(stage,mode)>=StageLength?(stage+1)*1000:seg+1;
    }
    public void Refresh(float distance,float elapsed)=>Refresh(distance,elapsed,0);
    public void Refresh(float distance,float elapsed,float riderLane,bool draw=true){
        distance=Mathf.Max(0,distance);float dt=Mathf.Clamp(elapsed-lastTime,0,.15f);
        bool seek=distance<lastDistance-.001f||distance>lastDistance+Ahead;
        if(seek){ClearObjects();firstSegment=int.MaxValue;lastSegment=int.MinValue;letterAdded=false;lastDistance=distance;chunk=int.MinValue;dt=0;}
        int first=Segment(distance-Behind),last=Segment(distance+Ahead);
        if(firstSegment==int.MaxValue)firstSegment=first;
        for(int s=lastSegment==int.MinValue?first:Following(lastSegment);s<=last;s=Following(s)){
            int start=Items.Count;BuildRow(s);if(crate!=null)InstallCrateRow(start,s);IdentifyPatrolPatients(start);lastSegment=s;
        }
        if(!letterAdded&&!string.IsNullOrEmpty(letter)&&letterDistance<=distance+Ahead&&letterDistance>=distance-Behind){
            var o=Add("letter",letterDistance,0,1.3f,1.3f,"letter"+(int)letter[0]);o.character=letter;letterAdded=true;
        }
        int next=Mathf.FloorToInt(distance/14);
        if(next!=chunk){chunk=next;UpdateTerrain(next*14);UpdateScenery(distance);UpdateLandscape(distance);}
        if(draw)RefreshLift(distance,elapsed);
        for(int i=Items.Count-1;i>=0;i--){
            var o=Items[i];if(o.consumed||(HelmetLimitReached&&o.kind=="helmet")||Mathf.Max(o.distance,o.originD)+o.length*.5f+o.span<distance-Behind){
                Release(o);Items.RemoveAt(i);continue;
            }
            o.previousLane=o.lane;o.previousDistance=o.distance;o.previousOffset=o.offset;
            MoveItem(o,distance,riderLane,elapsed,dt);
            if(!o.positioned){
                o.previousLane=o.lane;o.previousDistance=o.distance;o.previousOffset=o.offset;o.positioned=true;
            }
            if(draw||!o.obj)Place(o);
            if(draw&&o.knockedConeSide!=0)PoseKnockedCone(o,elapsed);
            if(draw&&o.fountainHitAt>=0)PoseTippedFountain(o,elapsed);
        }
        lastDistance=distance;lastTime=elapsed;
    }
    internal RaceItem Add(string kind,float d,float x,float width,float height,string visual=null){
        if(kind=="gate"&&mode=="normal"&&StageAt(d)==0&&visual!="stoneGate")visual="trainingCones";
        var o=new RaceItem{kind=kind,variant=visual??kind,distance=d,originD=d,lane=x,originX=x,width=width,height=height};Items.Add(o);return o;
    }
    GameObject GetVisual(RaceItem o){
        var reuse=pool.TryGetValue(o.variant,out var stack)&&stack.Count>0?stack.Pop():null;
        if(o.kind=="ramp"||o.kind=="rail")return Ramp(o,reuse);
        if(reuse){reuse.SetActive(true);return reuse;}
        if(o.variant=="trainingCones")return CreateConePair();
        if(o.kind=="snowBoulder")return MakeSnowBoulder();
        return o.variant.StartsWith("forestCard")?ForestCard(o.variant):CreateVisual(o.variant,transform);
    }
    void Place(RaceItem o){
        if(o.ScoringPlane)return; // The two physical posts are individually grounded.
        if(o.obj&&!Moves(o.kind))return;
        bool entering=!o.obj;
        if(entering){
            o.obj=GetVisual(o);o.skin=o.obj.GetComponent<SkinnedMeshRenderer>();o.obj.name=o.kind+" · "+o.variant;
            if(o.skin)o.poses=MeshPoses(o.skin.sharedMesh);
            MarkBundle(o);
            if(o.variant=="trainingCones"){StandCones(o);return;}
            if(o.kind=="festivalFountain")StartFountain(o);
            if(o.kind=="fence")SetDetourArrow(o);
            if(o.kind=="coin"||o.kind=="airRing")SetNightGlow(o);
            if(o.kind=="cannon"){
                o.spray=o.obj.GetComponentInChildren<ParticleSystem>();
                if(!o.spray)AddCannonSpray(o);
                o.spray.Simulate(1.05f,false,true,false);
                o.spray.Play(false);
            }
        }
        bool onRunners=o.kind=="tube"||o.kind=="npc"||o.kind=="cat"||o.kind=="snowmobile"||o.kind=="dog";
        // Pickups bob and spin in place. Resample on a mesh change or when the
        // magnet pulls the fruit, including during frames with multiple physics ticks.
        bool fixedAnchor=!onRunners&&o.kind!="snowBoulder"&&o.distance==o.originD&&o.lane==o.originX;
        if(!fixedAnchor||o.anchorChunk!=chunk){
            o.anchorChunk=fixedAnchor?chunk:int.MinValue;
            o.snowAnchor=SnowSurface(o.distance,o.lane);
            if(!onRunners&&o.kind!="snowBoulder")o.anchorHeading=HeadingAt(o.distance)*Mathf.Rad2Deg;
        }
        Quaternion attitude;
        if(o.kind=="ramp"||o.kind=="rail")attitude=Quaternion.identity; // Mesh already follows the snow.
        else if(onRunners){
            // Yaw about the snow normal. Turning a downhill-facing mesh around must never reverse its bank or grade.
            float roll=o.kind=="tube"?o.lean*.15f:o.kind=="npc"&&!o.stand&&!o.sit?o.lean*.22f:o.lean;
            attitude=SnowFrame(o.distance,o.lane)*Quaternion.Euler(0,o.yaw,roll);
        }else attitude=Quaternion.Euler(0,o.anchorHeading+o.yaw,o.lean);
        float y=o.offset;
        if(o.kind=="snowBoulder"){
            attitude=SnowFrame(o.distance,o.lane)*Quaternion.Euler(o.stride,0,0);
            y+=o.scale*.93f;
        }
        if(o.air||o.kind=="ball"||o.kind=="letter")y+=o.height;
        else if(o.kind=="coin")y+=.6f;else if(o.kind=="thermos"||o.kind=="helmet"||o.kind=="magnet"||o.kind=="aid"||o.kind=="gift")y+=.84f;
        o.obj.transform.SetPositionAndRotation(o.snowAnchor+Vector3.up*y,attitude);
        if(entering){
            float sx=o.scale;
            if(o.kind=="gate")sx=o.width/(o.stoneGate?3.9f:5);
            if(o.kind=="fence")sx=o.width/5;
            o.obj.transform.localScale=new Vector3(sx,o.scale,o.scale);
        }
        if(o.skin){
            if(o.kind=="tube"){
                float ripple=.5f+.5f*Mathf.Sin(o.distance*.94f+o.phase);
                float turn=o.lean/16;
                // The rider braces into the next edge and compresses over the snow. The ring stays planted.
                PoseTubeRider(o.skin,turn+.16f*Mathf.Sin(o.age*1.85f+o.phase),
                    .10f+.50f*ripple*ripple+.42f*Mathf.Abs(turn));
                return;
            }
            if(o.kind=="npc"&&!o.stand&&!o.sit&&!o.walker){PoseMovingRider(o);return;}
            var names=o.poses.names;
            for(int i=0;i<names.Length;i++){
                var k=names[i];float v=k=="Carve"||k=="1"?o.lean/16:
                    k=="Absorb"||k=="0"?.18f+Mathf.Abs(o.lean)/29:0;
                if(o.kind=="dog"&&k.StartsWith("Run",StringComparison.Ordinal)){
                    float delta=Mathf.Abs(Mathf.Repeat(o.age*5.1f-(k[k.Length-1]-'0')+2,4)-2);
                    v=Mathf.Max(0,1-delta);
                }else if(o.kind=="mogulYeti"&&(k=="StrideL"||k=="StrideR"))v=Mathf.Max(0,o.stride*(k=="StrideL"?1:-1));
                else if(o.kind=="yeti"&&k==(o.lane<0?"Wave0":"Wave1"))v=.85f+.14f*Mathf.Sin(o.age*8);
                else if(o.kind=="snowman"){
                    bool hand=k.EndsWith(o.lane<0?"0":"1",StringComparison.Ordinal);
                    if(hand&&k.StartsWith("Ready",StringComparison.Ordinal))v=o.readyPose;
                    if(hand&&k.StartsWith("Throw",StringComparison.Ordinal))v=o.throwPose;
                }
                o.skin.SetBlendShapeWeight(i,Mathf.Clamp(v,-1,1)*100);
            }
        }
    }
    public static void PoseTubeRider(SkinnedMeshRenderer skin,float lean,float compression){
        var poses=MeshPoses(skin.sharedMesh);
        int carve=poses.carve,absorb=poses.absorb;
        if(carve>=0)skin.SetBlendShapeWeight(carve,Mathf.Clamp(lean,-1,1)*100);
        if(absorb>=0)skin.SetBlendShapeWeight(absorb,Mathf.Clamp01(compression)*100);
    }
    static bool Moves(string kind){
        switch(kind){
            case "snowBoulder":case "npc":case "tube":case "cat":case "snowmobile":case "mogulYeti":case "yeti":case "dog":case "ball":case "snowman":
            case "airRing":case "coin":case "feather":case "gift":case "thermos":case "aid":case "helmet":case "magnet":return true;
            default:return false;
        }
    }
}
