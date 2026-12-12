#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using UnityEngine;

public partial class MountainRace {
    static void Check(bool valid,string description){
        if(!valid)throw new InvalidOperationException("MOUNTAIN MECHANICS: "+description);
    }
    // Fast-forward to a reproducible checkpoint. The subsequent frames use the same
    // generator, collision shapes, input commands and simulation as a Web player.
    void Checkpoint(float metres,float x){
        Status.metres=metres;Status.elapsed=metres/18;
        lane=x;dragging=false;velocity=slip=0;travelYaw=World.HeadingAt(metres);
        if(CourseMode=="normal"&&RaceWorld.StageAt(metres)==3)speed=ParkPace(metres);
        World.Refresh(metres,Status.elapsed);BeginSteer();
    }
    public string[] EditorCrateMarks()=>World.crate?.Saved();
    public void VerifyCrateRace(){
        foreach(string hero in new[]{"bear","owl"}){
            Menu();ChooseHero(hero);StartRace("{\"mode\":\"crate\",\"crateLap\":1}");
            int count=0;var caught=new List<RaceItem>();
            foreach(float at in new float[]{0,4002}){
                World.Refresh(at,Status.elapsed);
                var fruit=World.Items.Find(o=>o.crateSlot>=0&&o.kind=="coin"&&!o.air&&o.originD>=at+4);
                Check(fruit!=null,"missing training/forest crate fruit");
                Checkpoint(fruit.originD-.5f,fruit.originX);Advance(.05f);
                Check(fruit.consumed&&Status.crateFruit>count,"physical crate pickup "+at);
                count=Status.crateFruit;caught.Add(fruit);
            }
            var saved=World.crate.Saved();Hit("rock");for(int i=0;i<32;i++)Advance(.06f);
            Check(Status.phase=="over","forest fall");
            Menu();StartRace(JsonUtility.ToJson(new Settings{mode="crate",crateLap=1,crateMarks=saved}));
            Check(Status.metres==0,"retry starts at training");
            foreach(var o in caught){World.Refresh(o.originD,0);
                Check(!World.Items.Exists(v=>v.crateSlot==o.crateSlot),"collected fruit returned");}
            Checkpoint(RaceWorld.LapLength-1,0);Hit("rock");for(int i=0;i<32;i++)Advance(.06f);
            Check(Status.phase=="over","fall unlocked next circle");
            RestartRide();Checkpoint(RaceWorld.LapLength-1,0);Advance(.15f);
            Check(Status.phase=="finish"&&Status.metres==RaceWorld.LapLength,"last crossing");
            foreach(int lap in new[]{2,5}){
                Menu();ChooseHero(hero);StartRace(JsonUtility.ToJson(new Settings{mode="crate",crateLap=lap,crateMarks=saved}));
                float origin=World.crate.origin;
                Check(Status.metres==origin,"wrong selected lap");
                if(lap==2){
                    Checkpoint(origin+29.875f,0);PauseRide();
                    Check(Status.scoreDistance==29,"second lap pause counted the course origin");
                    EndRide();Check(IsMenu,"short second lap should return to menu");
                    RestartRide();Checkpoint(origin+30,0);PauseRide();EndRide();
                    Check(Status.phase=="over"&&Status.scoreDistance==30,"second lap 30 m exit threshold");
                    RestartRide();
                }
                World.Refresh(origin+32080,0);
                Check(World.TryFreeRideGap(origin+32080,out var gap),"missing Free Ride cut");
                Checkpoint(gap.lipD-2,gap.lane);speed=World.FreeRidePace(gap.lipD)*CrateCourse.Pace(lap);
                bool trick=false,flown=false;
                for(int i=0;i<260&&Status.phase=="play"&&Status.metres<gap.endD+6;i++){
                    if(airborne){flown=true;if(!trick&&airTime>.14f){AirTrick("tap");trick=trickProgress>=0;}}
                    Advance(1f/60);
                }
                Check(flown&&trick&&Status.metres>=gap.endD&&!freeRideFalling&&Status.phase=="play","fast Free Ride landing "+hero+" lap "+lap);
            }
            Debug.Log("CRATE RIDE PASS "+hero+" seed 1911, training and forest "+count+" unique, replay empty, finish/fall, Free Ride +8% and +16%");
        }
        Menu();
    }
    string VerifyAirTapTiming(){
        foreach(string hero in new[]{"bear","owl"}){
            Menu();ChooseHero(hero);StartRace("{\"mode\":\"normal\",\"seed\":1911}");
            foreach(int hz in new[]{60,90,120}){
                // A 4 ms margin for two turns. Rounding the hand-off up to the
                // next simulation tick used to drop the queued turn at 90 Hz.
                speed=25;Status.stage=3;Status.metres=12150;lastJump=0;
                var ramp=new RaceItem{park=true,distance=Status.metres,lift=2,span=speed*(2*TurnSeconds+.004f)};
                int before=Status.tricks;BeginFlight(ramp);
                BeginTap(0);EndTap(0);
                while(airborne&&airTime<.59f)TickAir(1f/hz,Status.metres,lane);
                BeginTap(1);EndTap(1);
                Check(parkTapQueued,"valid second tap not queued at "+hz+" Hz");
                for(int i=0;i<2*hz&&airborne;i++)TickAir(1f/hz,Status.metres,lane);
                Check(!airborne&&Status.tricks==before+2,"queued turn lost at "+hz+" Hz for "+hero);

                // Press while the first turn is still visible, lift just after
                // its last frame. A short kicker cannot fit another full turn.
                ramp.span=speed*1.2f;lastJump=0;BeginFlight(ramp);
                while(airborne&&airTime<TurnSeconds-.04f)TickAir(1f/hz,Status.metres,lane);
                BeginTap(0);
                while(airborne&&airTime<TurnSeconds+.01f)TickAir(1f/hz,Status.metres,lane);
                Check(Status.tricks==before+2,"unconfirmed touch counted as a turn");
                EndTap(0);EndTap(0);
                Check(Status.tricks==before+3,"park tap lost or doubled at "+hz+" Hz for "+hero);
                while(airborne&&airTime<2)TickAir(1f/hz,Status.metres,lane);
            }
            foreach(int hz in new[]{30,60,90,120})VerifyCorniceTap(hero,hz);
        }
        return "both heroes, Free Ride lip and deadline taps at 30/60/90/120 Hz, park hand-off and late release";
    }
    void VerifyCorniceTap(string hero,int hz){
        RestartRide();Checkpoint(32080,0);
        Check(World.TryFreeRideGap(Status.metres,out var gap),"missing tap test gap");
        float frame=1f/hz,pace=World.FreeRidePace(gap.lipD);
        Checkpoint(gap.lipD-.038f*pace,gap.lane);speed=pace;
        BeginTap(0);
        for(int i=0;i<12&&!airborne;i++)Advance(frame);
        Check(airborne&&freeRideAwaitingTrick,"touch must not trigger automatic trick "+hero+"/"+hz);
        EndTap(0);EndTap(0);
        for(int i=0;i<3*hz&&airborne;i++)Advance(frame);
        Check(!airborne&&Status.tricks==1&&Status.crevasseCoins==10,"lip tap missed "+hero+"/"+hz);

        // Follow the same centred path to the last legal tick. The second
        // finger goes down before the deadline. A later finger must not qualify.
        void ApproachDeadline(){
            RestartRide();Checkpoint(gap.lipD-.25f*pace,gap.lane);speed=pace;
            BeginTap(0);
            for(int i=0;i<hz&&!airborne;i++)Advance(frame);
            HoldAirTap(0);EndTap(0);
            Check(airborne&&freeRideAwaitingTrick,"long approach hold earned a trick");
            float tick=Mathf.Min(frame,1f/60);
            for(int i=0;i<2*hz&&airTime+2*tick<freeRideTrickUntil&&
                gap.OverOpening(Status.metres+speed*(2*tick+.055f),lane);i++)Advance(tick);
            BeginTap(1);
            for(int i=0;i<5&&airborne&&airTime<freeRideTrickUntil;i++)Advance(tick);
            Check(airborne&&freeRideAwaitingTrick&&airTime>=freeRideTrickUntil,"missed deadline test "+hero+"/"+hz);
        }
        ApproachDeadline();
        BeginTap(0);EndTap(0);
        Check(freeRideAwaitingTrick,"an entirely late tap started a turn");
        EndTap(1);
        for(int i=0;i<3*hz&&airborne;i++)Advance(frame);
        Check(!airborne&&Status.tricks==1&&Status.crevasseCoins==10,"deadline tap missed "+hero+"/"+hz);
        if(hz==60){
            ApproachDeadline();
            Advance(.10f); // Swiping cancels the hold and sends no EndTap.
            Check(freeRideFalling&&Status.tricks==0&&Status.crevasseCoins==0,"swipe saved a missed jump");
        }
    }
    void VerifyParkTempo(){
        foreach(string hero in new[]{"owl","bear"})foreach(int lap in new[]{0,1})foreach(int row in new[]{0,1,2})
        foreach(float tapAt in row==2?new[]{.12f,.50f}:new[]{.12f}){
            Menu();ChooseHero(hero);StartRace("{\"mode\":\"normal\",\"seed\":1911}");
            float start=12000+lap*RaceWorld.LapLength+row*75;
            Checkpoint(start,0);
            var ramp=World.Items.Find(o=>o.kind=="ramp"&&o.park&&o.distance>=start&&o.distance<start+60);
            Check(ramp!=null,"missing test kicker at "+start);
            Checkpoint(ramp.distance,ramp.lane);
            if(lap==1){boost=.6f;speed=37;}
            float low=10,high=0;bool requested=false;
            for(int n=0;n<250&&Status.phase=="play";n++){
                if(airborne&&!requested&&airTime>tapAt){
                    float from=PoseTime;AirTrick("tap");requested=trickProgress>=0;
                    if(requested)Check(Mathf.Abs(PoseTime-from)<.001f,"tap jumped to a different pose at "+start);
                }
                float phase=PoseTime;
                bool measuring=airborne&&trickProgress>=0;
                Advance(1f/60);
                float change=PoseTime-phase;
                if(measuring&&airborne&&trickProgress>=0&&change>.001f){
                    float seconds=(1f/60)/change;
                    low=Mathf.Min(low,seconds);high=Mathf.Max(high,seconds);
                }
                if(requested&&!airborne)break;
            }
            Check(requested&&Status.tricks==1&&high>0,"no scored park rotation at "+start);
            Check(Mathf.Abs(low-TurnSeconds)<.012f&&Mathf.Abs(high-TurnSeconds)<.012f,
                "park motion changed speed at "+start+" seconds per turn "+low+".."+high);
            Debug.Log("PARK TEMPO "+hero+" lip "+(ramp.distance+ramp.length*.5f).ToString("F1")+" flight "+airMax.ToString("F2")+
                " tap "+tapAt.ToString("F2")+" seconds per full motion "+low.ToString("F3")+".."+high.ToString("F3"));
        }
    }
    public void VerifyVisibleTurns(Action<Camera,string,int> capture=null){
        // Measure the rendered ski / board in the course frame. A linear clock
        // alone misses a flip concentrated into a few frames of its Blender clip.
        (float middle,float peak) Ride(string hero,int pose,bool cornice){
            Menu();ChooseHero(hero);StartRace("{\"mode\":\"normal\",\"seed\":1911}");
            lastJump=1-pose;
            float start=cornice?32070:12150;
            Checkpoint(start,0);
            if(cornice){
                Check(World.TryFreeRideGap(start,out var gap),"tempo checkpoint outside Free Ride");
                Checkpoint(gap.lipD-1,gap.lane);speed=World.FreeRidePace(gap.lipD);
            }else{
                var ramp=World.Items.Find(o=>o.prizeLine&&o.kind=="ramp");
                Checkpoint(ramp.distance+ramp.length*.5f-1,ramp.lane);
            }
            string name=hero=="bear"?"Left_Ski":"Snowboard";
            var deck=Array.Find(rideModel.GetComponentsInChildren<Transform>(),t=>t.name==name);
            Quaternion DeckRotation()=>Quaternion.Inverse(World.SnowFrame(Status.metres,lane))*deck.rotation;
            RenderRace(0,true);
            bool filming=capture!=null&&pose==1;
            string clipName=hero+(cornice?"-freeride":"-park");
            float travelled=0,peak=0,first=-1,last=-1;
            bool tapped=false;int ticks=0;
            for(int i=0;i<270&&Status.phase=="play";i++){
                if(!tapped&&airborne&&(!cornice||airTime>=.22f)){
                    BeginTap(0);EndTap(0);tapped=true;
                    Check(trickProgress>=0&&airPose==pose,"wrong action after tap "+hero+"/"+pose+"/"+cornice);
                    if(filming)capture(View,clipName,0);
                }
                Quaternion before=DeckRotation();
                Advance(1f/60);
                if(!tapped)continue;
                ticks++;
                if(filming&&ticks%2==0)capture(View,clipName,ticks/2);
                float delta=Quaternion.Angle(before,DeckRotation());
                travelled+=delta;peak=Mathf.Max(peak,delta*60);
                if(first<0&&travelled>=55)first=ticks/60f;
                if(last<0&&travelled>=300)last=ticks/60f;
                if(!airborne||Status.tricks>0)break;
            }
            string detail=hero+" "+(pose==1?"flip":"spin")+" "+(cornice?"Free Ride":"Snow Park")+
                " 55..300 deg "+(last-first).ToString("F3")+" s, peak "+peak.ToString("F0")+" deg/s, travelled "+travelled.ToString("F0");
            Debug.Log("VISIBLE TRICK "+detail);
            Check(tapped&&Status.tricks==1&&first>=0&&last>first&&peak<900&&last-first>.32f,detail);
            if(filming)while(ticks<150){
                Advance(1f/60);ticks++;if(ticks%2==0)capture(View,clipName,ticks/2);
            }
            return(last-first,peak);
        }
        foreach(string hero in new[]{"bear","owl"})foreach(int pose in new[]{0,1}){
            var park=Ride(hero,pose,false);var gap=Ride(hero,pose,true);
            Check(Mathf.Abs(park.middle-gap.middle)<.065f&&Mathf.Abs(park.peak-gap.peak)<95,
                "visible rotation differs between slopes for "+hero+" pose "+pose);
        }
    }
    string VerifyPrize(string hero,int taps,int lap=0,bool coffee=false){
        Menu();ChooseHero(hero);StartRace("{\"mode\":\"normal\",\"seed\":1911,\"sensitivity\":4}");
        Checkpoint(12120+lap*RaceWorld.LapLength,0);
        var ramp=World.Items.Find(o=>o.kind=="ramp"&&o.prizeLine);
        var feather=World.Items.Find(o=>o.kind=="feather");
        Check(ramp!=null&&feather!=null,"prize row missing from seed 1911");
        float target=feather.distance;
        Checkpoint(ramp.distance-ramp.length*.5f-1,ramp.lane);
        if(coffee){boost=.54f;speed=37;}
        int gestures=0;
        float takeoffSpeed=0,crestSpeed=0,flightDuration=0,nextTap=.10f;
        bool wasTurning=false,landed=false;float exitDistance=ramp.distance+ramp.length*.5f+ramp.span+2;
        for(int frame=0;frame<900&&Status.metres<exitDistance&&Status.phase=="play";frame++){
            if(airborne){
                if(takeoffSpeed==0){takeoffSpeed=speed;flightDuration=airMax;}
                if(Mathf.Abs(airTime/airMax-.5f)<.015f)crestSpeed=speed;
                Check(Mathf.Approximately(airMax,flightDuration),"airtime changed after takeoff");
                Check(Mathf.Abs(speed-takeoffSpeed)<.05f,"horizontal momentum changed in midair");
                if(wasTurning&&trickProgress<0)nextTap=airTime+.12f;
            }
            if(airborne&&airTime>=nextTap&&trickProgress<0&&gestures<taps){AirTrick("tap");if(trickProgress>=0)gestures++;}
            wasTurning=trickProgress>=0;
            bool flying=airborne;float metres=Status.metres,oldSpeed=speed;
            Advance(1f/60);
            if(flying&&!airborne){
                landed=true;
                Check(Mathf.Abs(speed-oldSpeed)<.05f&&Mathf.Abs(Status.metres-metres-oldSpeed/60)<.012f,
                    "landing jumped in distance or speed");
            }else if(landed)Check(Mathf.Abs(speed-oldSpeed)<.17f,"ground speed snapped on the frame after landing");
        }
        Publish();
        string result=hero+" @"+target.ToString("F1")+"m, "+Status.tricks+" tricks, "+Status.rings+" rings, feather "+Status.feather+
            ", takeoff/crest "+takeoffSpeed.ToString("F1")+"/"+crestSpeed.ToString("F1")+" m/s, flight "+flightDuration.ToString("F2")+" s";
        Check(Status.phase=="play"&&landed&&Status.metres>=exitDistance,result+" failed to land: "+Status.message);
        Check(flightDuration>1.35f&&flightDuration<2.36f&&Mathf.Abs(crestSpeed-takeoffSpeed)<.05f,result+" park flight");
        if(coffee)Check(takeoffSpeed>34&&boost==0,result+" airborne coffee expiry");
        Check(Status.tricks==taps,result+" gesture count");
        Check(Status.feather==(taps==2)&&Status.feathers==(taps==2?1:0),result+" feather gate");
        Check(Status.rings==(taps==0?0:1),result+" upper ring");
        return result;
    }
    string VerifyParkJumps(int lap){
        Menu();ChooseHero("bear");StartRace("{\"mode\":\"normal\",\"seed\":1911,\"sensitivity\":4}");
        float start=3*RaceWorld.StageLength+lap*RaceWorld.LapLength,end=start+RaceWorld.StageLength;
        Checkpoint(start,0);
        var features=new HashSet<RaceItem>();
        for(int frame=0;frame<RaceWorld.StageLength*2&&Status.phase=="play"&&Status.metres<end;frame++){
            foreach(var item in World.Items){
                if(item.distance<start||item.distance>=end)continue;
                if(item.kind=="ramp"||item.kind=="gift"||item.kind=="aid"||item.air&&item.kind=="coin")features.Add(item);
            }
            // Follow the jump faces and their airborne targets, leaving scattered ground fruit optional.
            float look=Status.metres+speed*.16f;
            RaceItem previous=null,next=null;
            foreach(var item in features){
                if(item.distance<=look&&(previous==null||item.distance>previous.distance))previous=item;
                else if(item.distance>look&&(next==null||item.distance<next.distance))next=item;
            }
            if(next!=null){
                float x=previous==null?next.lane:Mathf.Lerp(previous.lane,next.lane,Mathf.InverseLerp(previous.distance,next.distance,look));
                DragSteer((x-dragStart)/(27*sensitivity));
            }
            Advance(1f/30);
        }
        Check(Status.metres>=end&&Status.phase=="play","failed to ride park jumps at "+Status.metres+" "+Status.message);
        int targets=0,collected=0;bool hasKit=false;
        foreach(var item in features){
            if(item.air&&item.kind=="coin"){targets++;if(item.consumed)collected++;}
            if(item.kind=="aid"&&item.consumed)hasKit=true;
        }
        Check(targets>=50&&collected>=targets*.85f&&Status.gifts>0&&hasKit,
            "park jump targets "+collected+"/"+targets+", gifts "+Status.gifts+", aid "+hasKit);
        return "park lap "+(lap+1)+": "+collected+"/"+targets+" airborne fruit, rescue and gifts";
    }
    public string VerifySnowmen(){
        const int samples=100;
        int directShots=0,directHits=0,dodges=0,dodgeShots=0,wide=0;
        for(int sample=0;sample<samples;sample++){
            Menu();ChooseHero(sample%2==0?"bear":"owl");
            StartRace("{\"mode\":\"normal\",\"seed\":"+(1911+sample)+"}");
            Checkpoint(106,0);
            var sender=World.Items.Find(o=>o.kind=="snowman"&&o.distance>135&&o.distance<182);
            Check(sender!=null,"first training snowman missing");
            Checkpoint(sender.distance-30,0);
            RaceItem shot=null;
            Vector2 releaseAim=default;
            float releaseHeight=0;
            // Each hero rides straight in one group and swerves after release in the other.
            bool evade=sample%4>=2;
            if(sample%8==1||sample%8==6)boost=2.5f;
            for(int tick=0;tick<300&&Status.metres<sender.distance+3&&Status.phase=="play";tick++){
                float aim=evade&&shot!=null?(sample%2==0?6:-6):0;
                DragSteer(aim/(27*sensitivity));
                Advance(1f/60);
                if(shot==null){
                    shot=World.Items.Find(o=>o.kind=="ball"&&Mathf.Abs(o.originD-sender.originD)<.01f);
                    if(shot!=null){releaseAim=shot.throwEnd;releaseHeight=shot.throwEndHeight;}
                }else Check(shot.throwEnd.Equals(releaseAim)&&shot.throwEndHeight==releaseHeight,"snowball changed its aim in flight");
                if(shot!=null&&shot.consumed)break;
            }
            Check(sender.threwSnowball&&shot!=null,"snowman did not throw for seed "+(1911+sample));
            if(Mathf.Abs(shot.throwAimOffset)>1)wide++;
            else if(evade){dodgeShots++;if(!shot.judged)dodges++;}
            else{directShots++;if(shot.judged)directHits++;}
            if(shot.judged){
                Check(snowPuffs&&snowPuffs.particleCount>0&&Status.helmets==0&&crashTimer==0&&fall==0&&wobble==0&&slow==0,"snowball did more than shower the rider");
            }
        }
        Check(directShots>0&&directHits>=directShots*.9f,"straight riders: "+directHits+"/"+directShots+" hits");
        Check(dodgeShots>0&&dodges>=dodgeShots*.8f&&wide>0,"deliberate turns: "+dodges+"/"+dodgeShots+" dodges");
        foreach(string mode in new[]{"sled","tubing"}){
            StartRace("{\"mode\":\""+mode+"\",\"seed\":1911}");
            SnowmanPiece first=null;
            for(int retry=0;retry<2;retry++){
                Check(System.Array.TrueForAll(snowmanPieces,p=>p==null||!p.pivot.gameObject.activeSelf),"debris survived restart");
                Checkpoint(mode=="sled"?1:75,0);
                var target=World.Items.Find(o=>o.kind=="snowman"&&o.distance>Status.metres);
                Check(target!=null,mode+" target missing");Checkpoint(target.distance,target.lane);
                Advance(1f/60);
                Check(target.consumed&&Status.snowmen==1&&bonusPoints>=90,mode+" snowman paid incorrectly");
                Check(System.Array.FindAll(snowmanPieces,p=>p!=null&&p.pivot.gameObject.activeSelf).Length==3,"expected three mesh pieces");
                for(int i=0;i<3;i++){
                    var piece=snowmanPieces[i].pivot.GetChild(0);
                    Check(piece.name==snowmanParts[i]&&piece.GetComponent<MeshFilter>().sharedMesh.subMeshCount==2,"snowman lost skin or cap");
                }
                if(first!=null)Check(first==snowmanPieces[0],"unnecessary new fragments on restart");
                first=snowmanPieces[0];
                StepSnowmanPieces(.27f);
                Check((snowmanPieces[0].pivot.position-snowmanPieces[1].pivot.position).magnitude>1.6f,"snowman still in one silhouette");
                for(int i=0;i<95;i++)StepSnowmanPieces(1f/60);
                Check(!first.pivot.gameObject.activeSelf,"fragments did not retire");RestartRide();
            }
        }
        return "snowmen: "+directHits+"/"+directShots+" straight hits, "+dodges+"/"+dodgeShots+" dodges, "+wide+" deliberate misses; sled and tubing three textured pieces on impact and retry";
    }
    string VerifyBodyContacts(){
        foreach(string hero in new[]{"bear","owl"}){
            Menu();ChooseHero(hero);
            foreach(var sample in new[]{("npc","snowboarder",.88f,true),("npc","skier",1.55f,false),
                ("yeti","yeti",1.76f,true),("yeti","yeti",2.65f,false),("tube","tube60B",1.05f,true)}){
                StartRace("{\"mode\":\"normal\",\"seed\":1911,\"helmets\":1}");
                // The first unobstructed metres isolate the mesh and the coffee contact, using normal Step and CheckItems.
                var actor=World.Add(sample.Item1,6,0,2,2,sample.Item2);
                actor.stand=true;
                if(actor.kind=="tube"){actor.tau=2;actor.vCruise=2;actor.vStart=1.5f;actor.pathSpan=12;actor.release=6;actor.side=1;}
                World.Add("thermos",2,sample.Item3,1,.85f);
                Checkpoint(.1f,sample.Item3);Status.helmets=2;
                for(int tick=0;tick<14;tick++)Advance(1f/30);
                Check(boost>0,"coffee not active at contact");
                Check(Status.helmets==(sample.Item4?1:2),hero+" "+sample.Item2+" lateral offset "+sample.Item3+" helmets "+Status.helmets);
                if(sample.Item4)Check(!actor.consumed,"contact deleted the actor");
            }
        }
        // A moving arm can cross between the start and end of the tick. A clear jump must pass above it.
        var crossing=new RaceItem{kind="mogulYeti",lane=3,previousLane=-3,distance=10,previousDistance=10};
        lane=0;Status.metres=10;Status.helmets=2;fall=0;airborne=false;rampHeight=previousAltitude=0;
        Check(HandleSolid(crossing,10,0,1.7f,.96f,3.2f,0,true)&&Status.helmets==1,"crossing yeti tunnelled");
        fall=0;
        Check(HandleSolid(crossing,10,0,1.7f,.96f,3.2f,0,true)&&Status.helmets==1,"same overlap charged twice");
        previousAltitude=rampHeight=3.7f;
        Check(!HandleSolid(crossing,10,0,1.7f,.96f,3.2f,0,true)&&Status.helmets==1,"jump over yeti lost helmet");
        previousAltitude=rampHeight=0;
        Check(HandleSolid(crossing,10,0,1.7f,.96f,3.2f,0,true)&&Status.helmets==0,"separate contact did not charge a second helmet");
        return "both heroes: side hits, clear passes, coffee, swept crossing, height and one helmet per contact";
    }
    string VerifySweptEdges(){
        // A 36 m/s diagonal crosses the lip 1/240 s into the step. On either
        // side the final lane is already across the edge by the end of the tick.
        foreach(int hz in new[]{60,90,120}){
            foreach(int side in new[]{-1,1}){
                RestartRide();Checkpoint(12000,0);
                var ramp=World.Items.Find(o=>o.kind=="ramp"&&o.park&&o.distance>=12000);
                Check(ramp!=null,"missing park lip for diagonal check");
                float lip=ramp.distance+ramp.length*.5f,edge=ramp.lane+ramp.width*.5f;
                float before=lip-.15f,fromLane=edge-side*.12f;
                Status.metres=before+36f/hz;lane=fromLane+side*18f/hz;speed=36;
                UpdateRidingSurface(before,fromLane,Status.metres);
                Check(airborne==(side==1),"wrong takeoff across ramp edge at "+hz+" Hz");
            }
            var snowman=new RaceItem{distance=10};
            float halfStep=39f/(2*hz);
            Status.metres=10+halfStep;lane=1.495f;previousAltitude=rampHeight=0;airborne=false;
            Check(TouchBonusSnowman(snowman,10-halfStep,lane),"grazing snowman missed at "+hz+" Hz");
            lane=1.505f;
            Check(!TouchBonusSnowman(snowman,10-halfStep,lane),"wide snowman pass at "+hz+" Hz");
            lane=0;previousAltitude=rampHeight=2;
            Check(!TouchBonusSnowman(snowman,10-halfStep,lane),"snowman hit during flyover at "+hz+" Hz");
        }
        return "diagonal ramp edges and bonus snowman sweeps at 60/90/120 Hz";
    }
    string VerifyGateMission(){
        Menu();StartRace("{\"mode\":\"normal\",\"seed\":1911}");
        // Isolate successive crossings in the first clear metres, using real contact handling.
        void Cross(float x){
            var gate=World.Add("gate",3,0,4,0);
            Checkpoint(3.1f,x);
            CheckItems(2.9f,x);
            Check(gate.judged,"gate crossing not judged");
        }
        Cross(0);Cross(0);
        SelectChallenge(1);
        Check(gateStreak==2&&consecutiveGates==0,"stage challenge reset the run streak");
        airborne=true;airTime=airMax=1;flightTricks=2;
        TickAir(1f/60,Status.metres,lane);
        Cross(0);Cross(0);
        Check(Status.maxCombo==6&&Status.maxGateStreak==4&&consecutiveGates==2,
            "two tricks were credited as gates or the streak stopped at the stage boundary");
        Cross(4);Check(gateStreak==0,"bypassed gate kept the streak");
        Cross(0);Cross(2);Check(gateStreak==0,"clipped cone kept the streak");
        Cross(0);Status.helmets=1;Hit("rock");
        Check(gateStreak==0&&Status.maxGateStreak==4,"impact lost best streak or kept the current one");
        RestartRide();
        Check(Status.maxGateStreak==0&&gateStreak==0,"gate streak survived restart");
        return "four clean gates plus two tricks, bypass, cone, impact, restart";
    }
    string VerifyCourseMarkers(){
        foreach(string hero in new[]{"bear","owl"}){
            Menu();ChooseHero(hero);
            foreach(int choice in new[]{-1,0,1,2}){
                StartRace("{\"mode\":\"normal\",\"seed\":1911}");
                Checkpoint(335,0);
                var gate=World.Items.Find(o=>o.kind=="gate"&&Mathf.Abs(o.distance-347.5f)<.01f);
                Check(gate!=null&&gate.variant=="trainingCones"&&gate.obj.transform.childCount==2,"training cone pair missing");
                var left=gate.obj.transform.GetChild(0);var right=gate.obj.transform.GetChild(1);
                var a=left.position;var b=right.position;
                Check(Vector3.Distance(a,World.SnowSurface(gate.distance,gate.lane-gate.width*.5f))<.02f&&
                      Vector3.Distance(b,World.SnowSurface(gate.distance,gate.lane+gate.width*.5f))<.02f,"cone floats above sloped snow");
                bool clip=Mathf.Abs(choice)==1;
                Checkpoint(gate.distance-2,gate.lane+choice*(gate.width*.5f));Status.helmets=1;
                for(int i=0;i<33;i++)Advance(1f/60);
                Check(fall==0&&Status.helmets==1&&gate.judged,"soft marker charged a helmet");
                Check(Status.gates==(choice==0?1:0),"clipped or missed training gate awarded points");
                Check(gate.knockedConeSide==(clip?choice:0),"wrong cone reacted");
                Check(((left.position-a).magnitude>.3f)==(choice==-1)&&((right.position-b).magnitude>.3f)==(choice==1),
                    "cone displacement or untouched partner incorrect");
                if(clip){
                    var moved=choice<0?left:right;
                    Check(Vector3.Angle(moved.up,Vector3.up)>30,"struck cone stayed upright");
                }
            }
        }
        RestartRide();Checkpoint(RaceWorld.LapLength+335,0);
        Check(World.Items.Exists(o=>Mathf.Abs(o.distance-(RaceWorld.LapLength+347.5f))<.01f&&o.variant=="trainingCones"&&o.Visual),"second lap cones");
        RestartRide();Checkpoint(24110,0);
        var flags=World.Items.Find(o=>o.kind=="gate"&&o.distance>24110);
        Check(flags!=null&&flags.variant.EndsWith("Night"),"night flag gate missing");
        Checkpoint(flags.distance-2,flags.lane+flags.width*.5f);Status.helmets=1;
        for(int i=0;i<15;i++)Advance(1f/60);
        Check(flags.judged&&Status.gates==0&&Status.helmets==1&&fall==0,"flag pole contact");
        RestartRide();Checkpoint(20007,0);
        var rock=World.Items.Find(o=>o.kind=="rock"&&o.variant.StartsWith("gateRock")&&o.distance>=20007);
        Check(rock!=null,"black gate boulder missing");
        Checkpoint(rock.distance-1,rock.lane);Status.helmets=1;Advance(.12f);
        Check(Status.helmets==0&&fall>0,"black gate lost its solid boulders");
        return "training cones: both heroes, both posts kicked separately, clean/skip scoring, lap two, soft night flags and solid black rocks";
    }
    string VerifyTrainingEncounters(){
        Menu();ChooseHero("bear");StartRace("{\"mode\":\"normal\",\"seed\":1911}");
        Checkpoint(195,0);
        var mound=World.Items.Find(o=>o.kind=="mogul"&&o.distance<250);
        Check(mound!=null&&mound.Visual&&mound.variant=="mound0","training mound model missing");
        Checkpoint(mound.distance-1.6f,mound.lane);
        int points=bonusPoints;
        for(int i=0;i<12;i++)Advance(1f/60);
        Check(mound.consumed&&moundChips&&moundChips.particleCount>0&&bonusPoints>=points+15&&fall==0,"bear did not break mound into snow chips");
        string result="breakable mound "+mound.originD.ToString("F1")+"m";
        foreach(int section in new[]{7,19}){
            Checkpoint(section*62.5f-24,0);
            var cat=World.Items.Find(o=>o.kind=="cat"&&o.originD>section*62.5f);
            Check(cat!=null&&cat.small&&(section==7?cat.pace<0:cat.pace>0),"training groomer direction");
            Checkpoint(cat.distance-46,0);
            Advance(1f/60);
            float start=cat.distance,far=Status.engineNear;int horns=Status.horns;
            for(int frame=0;frame<460&&Status.metres<cat.distance+4;frame++)Advance(1f/60);
            float front=Vector3.Dot(cat.obj.transform.forward,World.SnowFrame(cat.distance,cat.lane)*Vector3.forward);
            Check((cat.distance-start)*cat.pace>0&&front*cat.pace>0,"groomer travelled backwards");
            Check(Status.horns==horns+1&&Status.engineNear>Mathf.Max(.56f,far),"groomer approach or horn missing");
            result+=" / "+(cat.pace<0?"uphill ":"downhill ")+cat.originD.ToString("F1")+"m";
        }
        return result;
    }
    string VerifySledSeat(string hero){
        Menu();ChooseHero(hero);StartRace("{\"mode\":\"sled\",\"seed\":1911}");
        float maxGrip=0,maxBoot=0;
        foreach(float steer in new[]{0f,-.80f,.80f}){
            angle=steer;RenderRace(0,true);
            var pelvis=actorRoot.InverseTransformPoint(seatBones["Hips"].position);
            var head=actorRoot.InverseTransformPoint(seatBones["Head"].position);
            var body=sled.GetComponent<MeshFilter>().sharedMesh.bounds;
            Check(body.size.z>2*body.size.y,hero+" sled runners are vertical");
            Check(Mathf.Abs(pelvis.z+.46f)<.025f&&Mathf.Abs(pelvis.y-.92f)<.025f&&head.y>1.44f,
                hero+" must sit on the rear saddle with head above windshield: "+pelvis+" / "+head);
            foreach(var limb in seatedLimbs){
                var palm=actorRoot.InverseTransformPoint(limb.palm.position);
                var boot=actorRoot.InverseTransformPoint(limb.ankle.position);
                var toe=actorRoot.InverseTransformPoint(limb.toe.position);
                maxGrip=Mathf.Max(maxGrip,Vector3.Distance(palm,new Vector3(limb.side*.355f,1.13f,-.06f)));
                maxBoot=Mathf.Max(maxBoot,Vector3.Distance(boot,new Vector3(limb.side*.335f,.665f,-.42f)));
                Check(toe.z>boot.z+.10f&&toe.y>.43f&&toe.y<.60f,hero+" foot off board: "+boot+" to "+toe);
            }
        }
        string detail=hero+" seated grip "+maxGrip.ToString("F3")+" m / ankle "+maxBoot.ToString("F3")+" m";
        Check(maxGrip<.095f&&maxBoot<.065f,detail);
        return detail;
    }
    string VerifyBonusJump(string mode,string hero){
        Menu();ChooseHero(hero);StartRace("{\"mode\":\""+mode+"\",\"seed\":1911}");
        float gripError=0;
        if(mode=="tubing"){
            Check(menuModel.gameObject.activeInHierarchy&&menuModel.name==(hero=="owl"?"OwlMenu":"BearMenu"),"wrong seated hero");
            Check(tube.GetComponent<MeshFilter>().sharedMesh.bounds.max.y<.70f,"a second rider was baked into the playable tube");
            foreach(float steer in new[]{0f,-.8f,.8f}){
                angle=steer;RenderRace(0,true);
                Vector3 hips=actorRoot.InverseTransformPoint(seatBones["Hips"].position);
                Check(Mathf.Abs(hips.y-.355f)<.015f,"rider left inflatable seat");
                foreach(var limb in seatedLimbs){
                    var hand=actorRoot.InverseTransformPoint(limb.palm.position);
                    var ankle=actorRoot.InverseTransformPoint(limb.ankle.position);
                    var toe=actorRoot.InverseTransformPoint(limb.toe.position);
                    gripError=Mathf.Max(gripError,Vector3.Distance(hand,TubeGrip(limb.side)));
                    Check(toe.z>ankle.z+.12f&&ankle.y>.32f,"tubing boots left the front rim "+hero);
                }
            }
            Check(gripError<.095f,"tube handle "+hero+" "+gripError+" m");
        }
        var ramp=World.Items.Find(o=>o.kind=="ramp");Check(ramp!=null,"missing "+mode+" kicker");
        var fruit=World.Items.FindAll(o=>o.air&&o.distance>ramp.distance&&o.distance<ramp.distance+ramp.length+ramp.span);
        Check(fruit.Count==4,"missing air fruit on "+mode+" kicker");
        Checkpoint(ramp.distance-4,ramp.lane);
        float peak=0;bool landed=false;
        for(int i=0;i<155;i++){
            Advance(1f/60);peak=Mathf.Max(peak,Altitude);
            if(peak>1.5f&&!airborne){landed=true;break;}
        }
        Check(landed&&fruit.TrueForAll(o=>o.consumed),mode+" missed the reward arc "+hero+
            " at "+ramp.distance+" m (collected "+fruit.FindAll(o=>o.consumed).Count+", apex "+peak+")");
        return mode+" "+hero+" kicker "+ramp.distance.ToString("F1")+" m, 4 airborne fruit, apex "+peak.ToString("F2")+
            " m"+(mode=="tubing"?", max handle gap "+gripError.ToString("F3")+" m":"");
    }
    void VerifyWordRoute(){
        Menu();
        var guide=Status.wordFinishMetres;
        int lap=RaceWorld.LapLength;
        Check(guide[0]==6000&&guide[1]==lap+6500&&guide[2]==lap*2+13000,"collection distances shown in menu");
        StartRace("{\"mode\":\"normal\",\"seed\":1911}");
        float distance=0;
        for(int word=0;word<Words.Length;word++){
            for(int i=0;i<Words[word].Length;i++){
                distance=NextLetterMetre(distance,word,i,word);
                Checkpoint(distance,0);
                var item=World.Items.Find(o=>o.kind=="letter"&&!o.consumed);
                Check(item!=null&&item.distance==distance&&item.character==Words[word][i].ToString(),"scheduled letter "+word+"/"+i);
                CheckItems(distance-.1f,0);
                Check(item.consumed,"visible letter missed on its line");
            }
            Check(guide[word]==distance&&Mathf.FloorToInt(distance/lap)==word,"one word per lap");
            Checkpoint(distance+1000,0);
            Check(!World.Items.Exists(o=>o.kind=="letter"),"another word appeared on the same lap");
        }
        Check(Status.lettersTotal==16,"all letters in three laps");
        Checkpoint(lap*3+1500,0);Check(!World.Items.Exists(o=>o.kind=="letter"),"completed collection repeated");

        StartRace("{\"mode\":\"normal\",\"seed\":1911,\"collectedLetters\":4}");
        Checkpoint(2000,0);Check(!World.Items.Exists(o=>o.kind=="letter"),"restart unlocked the second word on lap one");
        Checkpoint(lap+2000,0);Check(World.Items.Exists(o=>o.character=="С"),"second word after restart");
        StartRace("{\"mode\":\"normal\",\"seed\":1911,\"collectedLetters\":9}");
        Checkpoint(lap+4000,0);Check(!World.Items.Exists(o=>o.kind=="letter"),"third word before lap three");
        Checkpoint(lap*2+4000,0);Check(World.Items.Exists(o=>o.character=="А"),"preserved partial third word");

        StartRace("{\"mode\":\"normal\",\"seed\":1911,\"collectedLetters\":3}");
        Checkpoint(6003,4);CheckItems(5999.9f,4);
        Check(Status.lettersTotal==3&&World.LetterDistance==7003,"missed letter retry");
        Checkpoint(7003,4);Check(World.Items.Exists(o=>o.character=="O"),"rescheduled letter is on the slope");
        // Resume contact processing in the runout just before a lap boundary,
        // as after a helmet rescue that carried the rider beyond a pending letter.
        Checkpoint(lap-2,4);CheckItems(lap-2.1f,4);
        float last=lap+998;
        Check(World.LetterDistance==last,"overdue letter did not move to the new lap");
        Checkpoint(last,0);
        Check(World.Items.Exists(o=>o.character=="O"),"missed final letter did not retry across lap boundary");
        CheckItems(last-.1f,0);Check(Status.lettersTotal==4,"late word completion");
        Checkpoint(lap+2000,0);Check(!World.Items.Exists(o=>o.kind=="letter"),"two words available on catch-up lap");
        Checkpoint(lap*2+2000,0);Check(World.Items.Exists(o=>o.character=="С"),"next word after catch-up lap");
        Debug.Log("COLLECTION PASS seed 1911, words at "+string.Join(", ",guide)+" m; misses, delayed completion and resumed collection passed");
    }
    void VerifyMenuCrate(){
        Menu();SetGiftCrate("{\"label\":\"333 шт.\",\"fill\":1,\"visible\":true}");RenderMenu(0);
        Check(paintedCount=="333 шт."&&crateLetterMesh.vertexCount==24&&crateInk.mainTexture,"digits, Cyrillic and dot on the crate");
        Check(crateFruitMesh.GetIndexCount(0)==allCrateFruit.indexCount/20,"first fruit on the crate floor");
        var floor=World.SampleGround(0,0);
        Check(Mathf.Abs(giftCrate.position.y-floor.y)<.001f,"crate planted at boot level");
        // In landscape the panel moves to the right. Check both layouts regardless of the editor window.
        float savedAspect=View.aspect, savedTop=homePanelTop, savedHeader=homeHeaderBottom;
        try{
            foreach(bool wide in new[]{false,true}){
                View.aspect=wide?16f/9:384f/832;
                SetHomePanelTop(wide?1f:.65f);SetHomeHeaderBottom(.14f);RenderMenu(0);
                var sign=View.WorldToViewportPoint(crateLabel.position);
                Check(sign.z>0&&Mathf.Abs(sign.x-(wide?.22f:.772f))<.08f&&sign.y>1-homePanelTop&&sign.y<1-homeHeaderBottom,
                    "crate label outside free menu area "+sign);
            }
        }finally{
            View.aspect=savedAspect;SetHomePanelTop(savedTop);SetHomeHeaderBottom(savedHeader);RenderMenu(0);
        }
        SetGiftCrate("{\"label\":\"10 030 шт.\",\"fill\":10,\"visible\":true}");
        Check(crateFruitMesh.GetIndexCount(0)==allCrateFruit.indexCount,"crate full at gift goal");
        StartRace("{\"mode\":\"normal\",\"seed\":1911}");Check(!giftCrate.gameObject.activeSelf,"crate visible on race course");
        Menu();Check(giftCrate.gameObject.activeSelf&&paintedCount=="10 030 шт.","crate on return to menu");
    }
    string VerifyGroundPickups(){
        var measured=new List<string>();
        foreach(string hero in new[]{"owl","bear"}){
            foreach(var sample in new[]{("coin",0),("coin",RaceWorld.StageLength+10),("coin",RaceWorld.LapLength+10),("thermos",75),("helmet",275),("aid",275),
                     ("magnet",8117),("gift",12225),("letter",1480)}){
                Menu();ChooseHero(hero);StartRace("{\"mode\":\"normal\",\"seed\":1911}");
                var (kind,at)=sample;
                Checkpoint(at,0);
                var item=World.Items.Find(o=>o.kind==kind&&!o.air&&o.distance>at+2);
                Check(item!=null,kind+" missing from generated course at "+at);
                Checkpoint(item.distance-1.35f,item.lane);
                Advance(.13f);
                Check(item.consumed,hero+" missed "+kind+" on its visible line at "+item.distance);
                switch(kind){
                    case "coin":
                        Check(Status.coins>0&&Status.scoreFruit==3*Status.coins,"fruit score");
                        Check(RaceWorld.StageAt(item.distance)==0
                            ?Status.trainingFruit==Status.coins&&Status.courseFruit==0
                            :Status.courseFruit==Status.coins&&Status.trainingFruit==0,"season fruit on "+at);
                        break;
                    case "thermos":Check(Status.boostSeconds>4&&Status.boost,"coffee activation");break;
                    case "helmet":Check(Status.helmets==1,"helmet credit");break;
                    case "aid":Check(Status.aidKits==1,"aid credit");break;
                    case "gift":Check(Status.gifts==1,"gift credit");break;
                    case "magnet":Check(Status.magnetSeconds>6,"magnet activation");break;
                    case "letter":Check(Status.letters==1&&Status.lettersTotal==1,"letter credit");break;
                }
                if(hero=="owl")measured.Add(kind+"@"+item.distance.ToString("F1"));
            }
        }
        // Cross between two samples. A flyover of the same line and a wide pass must miss.
        Menu();StartRace("{\"mode\":\"normal\",\"seed\":1911}");Checkpoint(8,0);
        var gift=World.Add("gift",7,0,1.2f,.85f);
        lane=2;previousAltitude=rampHeight=0;
        Check(TouchPickup(gift,6,-2,1.2f),"swept pickup was missed");
        Check(!TouchPickup(gift,6,2,1.2f),"wide pass picked up a gift");
        previousAltitude=rampHeight=4;
        Check(!TouchPickup(gift,6,-2,1.2f),"high flyover collected ground gift");
        RestartRide();Checkpoint(4,0);
        World.Add("magnet",4,0,1.2f,.85f);
        var attracted=World.Add("coin",6,4,1.1f,0);
        for(int tick=0;tick<35&&!attracted.consumed;tick++)Advance(1f/60);
        Check(attracted.consumed&&Status.coins==1&&Status.trainingFruit==1&&Status.magnetSeconds>0,"magnet missed nearby off-line fruit");
        Menu();return "both heroes: "+string.Join(", ",measured);
    }
    public string VerifyMechanics(){
        Initialize();var report=new List<string>();
        try{
            Menu();ChooseHero("owl");var front=MenuActor.localRotation;
            MenuSpin(31);var dragged=MenuActor.localRotation;Check(Quaternion.Angle(front,dragged)>15,"menu rotation");
            EndMenuSpin();RenderMenu(1f/60);Check(Quaternion.Angle(MenuActor.localRotation,dragged)>1,"menu rotation inertia");
            ChooseHero("bear");Check(Quaternion.Angle(front,MenuActor.localRotation)<2,"new hero starts facing the camera");
            VerifyMenuCrate();report.Add("menu drag, inertia, hero reset and grounded gift crate");
            report.Add(VerifySledSeat("bear"));report.Add(VerifySledSeat("owl"));
            foreach(var vehicle in new[]{"tubing","sled"})foreach(var rider in new[]{"owl","bear"})
                report.Add(VerifyBonusJump(vehicle,rider));
            report.Add(VerifyAirTapTiming());
            VerifyParkTempo();
            report.Add(VerifyPrize("bear",2));report.Add(VerifyPrize("owl",2));report.Add(VerifyPrize("bear",1));report.Add(VerifyPrize("owl",0));
            report.Add(VerifyPrize("bear",2,1));report.Add(VerifyPrize("owl",2,1,true));
            report.Add(VerifyParkJumps(0));report.Add(VerifyParkJumps(1));
            StartRace("{\"mode\":\"normal\",\"seed\":1911}");
            Checkpoint(275,0);var helmet=World.Items.Find(o=>o.kind=="helmet"&&o.distance<315);
            Check(helmet!=null,"training helmet missing");
            Checkpoint(helmet.distance-1.4f,helmet.lane);Advance(.15f);
            Check(Status.helmets==1,"training helmet not collected");
            Checkpoint(1,0);var skier=World.Items.Find(o=>o.kind=="npc"&&!o.stand&&!o.sit);
            Check(skier!=null,"training moving NPC missing");
            Checkpoint(skier.distance,skier.lane);Advance(1f/60);
            Check(Status.helmets==0&&fall>0&&Status.phase=="play","helmet collision did not protect");
            RestartRide();Checkpoint(1,0);skier=World.Items.Find(o=>o.kind=="npc"&&!o.stand&&!o.sit);
            Checkpoint(skier.distance,skier.lane);Advance(1f/60);for(int i=0;i<17;i++)Advance(.1f);
            Check(Status.phase=="over","unprotected collision did not end the ride");
            report.Add("training pickup + protected and unprotected NPC collisions");
            VerifyWordRoute();report.Add(VerifyGroundPickups());
            report.Add(VerifyBodyContacts());
            report.Add(VerifySweptEdges());
            report.Add(VerifyGateMission());
            report.Add(VerifyCourseMarkers());
            report.Add(VerifyFisSituations());
            report.Add(VerifySnowmen());
            report.Add(VerifyTrainingEncounters());
            StartRace("{\"mode\":\"sprint\",\"seed\":1911}");
            Checkpoint(1199,0);Advance(.2f);Check(Status.phase=="play"&&Status.mode=="normal"&&Status.metres>1200,"obsolete quick-start must enter the full course");
            report.Add("legacy launch enters the main descent");
            foreach(var mode in new[]{"tubing","sled"}){
                StartRace("{\"mode\":\""+mode+"\",\"seed\":1911}");
                var item=World.Items.Find(o=>o.kind==(mode=="sled"?"snowman":"coin"));
                Check(item!=null,mode+" pickup missing");
                Checkpoint(item.distance,item.lane);Advance(1f/60);
                Check(mode=="sled"?Status.snowmen>0:Status.coins>0,mode+" bonus pickup");
                if(mode=="tubing")Check(mandarinPeels&&mandarinPeels.particleCount>0&&mandarinPeels.GetComponent<ParticleSystemRenderer>().renderMode==ParticleSystemRenderMode.Mesh,"no curled mandarin peels at contact");
                RestartRide();BeginSteer();
                float left=0,right=0;bool snowmanRow=false,fruitRow=false;
                // Steer toward visible fruit and inspect the formations actually streamed during all 75 seconds.
                for(int tick=0;tick<760&&Status.phase=="play";tick++){
                    RaceItem nearest=null;
                    foreach(var candidate in World.Items){
                        if(tick%25==0&&(candidate.kind=="snowman"||candidate.kind=="coin"&&!candidate.air)){
                            left=Mathf.Min(left,candidate.lane);right=Mathf.Max(right,candidate.lane);
                            if(World.Items.Exists(o=>o.kind==candidate.kind&&Mathf.Abs(o.distance-candidate.distance)<.05f&&Mathf.Abs(o.lane-candidate.lane)>1.4f)){
                                if(candidate.kind=="snowman")snowmanRow=true;else fruitRow=true;
                            }
                        }
                        if(candidate.kind!="coin"||candidate.consumed||candidate.distance<Status.metres+4)continue;
                        if(nearest==null||candidate.distance<nearest.distance)nearest=candidate;
                    }
                    if(nearest!=null)DragSteer((nearest.lane-dragStart)/(27*sensitivity));
                    Advance(.1f);
                }
                Check(Status.phase=="finish"&&Mathf.Abs(Status.elapsed-75)<.001f,mode+" limit");
                Check(left< -5.75f&&right>5.75f&&fruitRow&&snowmanRow,mode+" formations across the slope "+left+"/"+right);
                Check(Status.metres>(mode=="tubing"?1940:2180)&&Status.coins>70&&Status.gifts>3&&Status.snowmen>2&&Status.score>Status.metres+1500,
                    mode+" incomplete reward line: "+Status.metres+" m, "+Status.coins+" fruit, "+Status.gifts+" gifts, "+Status.snowmen+" snowmen");
                report.Add(mode+" full 75 s, "+(int)Status.metres+" m, "+Status.coins+" fruit, "+Status.gifts+" gifts, "+Status.snowmen+" snowmen, "+Status.score+" points");
            }
        }finally{Menu();}
        return String.Join(" | ",report);
    }
}
#endif
