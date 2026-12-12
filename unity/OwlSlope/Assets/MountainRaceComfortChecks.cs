#if UNITY_EDITOR
using UnityEngine;

public partial class MountainRace {
    public void VerifySteeringComfort(){
        float aspect=View.aspect;
        try{
            View.aspect=384f/832;
            foreach(string who in new[]{"bear","owl"}){
                Menu();ChooseHero(who);
                foreach(int hz in new[]{30,60,90,120}){
                    StartRace("{\"mode\":\"normal\",\"seed\":1911,\"sensitivity\":4}");
                    float minX=1,maxX=0;
                    void Run(int frames){
                        for(int i=0;i<frames;i++){
                            Advance(1f/hz);
                            float x=View.WorldToViewportPoint(actorRoot.position+Vector3.up*.8f).x;
                            minX=Mathf.Min(x,minX);maxX=Mathf.Max(x,maxX);
                        }
                    }
                    // Release during the first turn and re-grip 100 ms later in the opposite direction.
                    BeginSteer();DragSteer(.34f);Run(hz/5);
                    float release=lane;ReleaseSteer();Run(hz/10);
                    float grip=lane;BeginSteer();DragSteer(-.42f);
                    int ticks=0;
                    do{Run(1);ticks++;}while(lane>=grip&&ticks<hz);
                    float reverse=ticks*1000f/hz;
                    Run(hz-ticks);
                    float exit=lane;
                    Debug.Log($"REGRIP {who} {hz}Hz, release {release:F3}, grip {grip:F3}, reverse {reverse:F1} ms, after 1s {exit:F3}, frame {minX:F3}..{maxX:F3}");
                    Check(minX>=.23f&&maxX<=.77f&&reverse<=135,"re-grip "+who+" "+hz+"Hz");
                    // Start clear of the skier entering the line about 20 m downhill.
                    RestartRide();minX=1;maxX=0;
                    float side=hz==30||hz==90?-1:1;
                    Checkpoint(0,-8.32f*side);RenderRace(0,true);
                    float startX=lane;
                    DragSteer(.60f*side);int cross=0;
                    do{Run(1);cross++;}while(lane*side<7.8f&&cross<hz*2);
                    Debug.Log($"SWEEP {who} {hz}Hz, lane {startX:F3}..{lane:F3}, time {cross*1000f/hz:F1} ms, frame {minX:F3}..{maxX:F3}");
                    Check(minX>=.23f&&maxX<=.77f&&lane*side>=7.8f&&cross<=hz*1.1f,"crossing "+who+" "+hz+"Hz");
                    // Drag past the physical limit and correct by 2% of screen width.
                    BeginSteer();DragSteer(.38f*side);float edge=dragTarget;
                    DragSteer(.36f*side);
                    Check((edge-dragTarget)*side>.35f,"drag stuck on bank");
                    RecenterGrip();float origin=lane;DragSteer(.34f*side);
                    Check((origin-dragTarget)*side>.35f,"stale swipe after recovery");
                    float late=RaceWorld.LapLength*4,at=late;double exact=late;
                    for(int j=0;j<hz*2;j++)at=Integrate(ref exact,at,23f/hz);
                    Check(Mathf.Abs(at-late-46)<.02f,"late lap integration "+hz+"Hz");
                }
            }
            for(int i=1;i<=RaceWorld.StageCount;i++){
                StartRace("{\"mode\":\"normal\",\"seed\":1911,\"helmets\":1}");
                float at=i*RaceWorld.StageLength;
                Checkpoint(at-6,0);speed=26;RenderRace(0,true);
                float diff=0,pitch=0,rise=0;
                for(int j=0;j<90&&Status.metres<at+6;j++){
                    var view=View.transform.rotation;var before=speed;
                    float oldHeight=actorRoot.position.y;
                    Advance(1f/60);
                    pitch=Mathf.Max(pitch,Quaternion.Angle(view,View.transform.rotation));
                    diff=Mathf.Max(diff,Mathf.Abs(speed-before));
                    rise=Mathf.Max(rise,Mathf.Abs(actorRoot.position.y-oldHeight));
                }
                Debug.Log($"SEAM {at} -> {Status.metres:F2} m stage {Status.stage}, max delta v {diff:F3}, camera {pitch:F3} deg, vertical {rise:F3}");
                Check(Status.phase=="play"&&Status.stage==i%RaceWorld.StageCount&&Status.metres>=at+6&&
                    diff<.34f&&pitch<1&&rise<.35f,"stage transition "+at);
                Check(Mathf.Abs(LaneLimit(at-.01f)-LaneLimit(at+.01f))<.01f,"bank discontinuity "+at);
            }
            Debug.Log("STEERING COMFORT PASS 384x832, both riders, 30/60/90/120 Hz, nine transitions");
        }finally{View.aspect=aspect;Menu();}
    }
}
#endif
