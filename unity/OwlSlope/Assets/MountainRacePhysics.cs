using UnityEngine;

public partial class MountainRace {
    static readonly float[] StageSpeed={1,.9f,.86f,1,.9f,1.15f,1,1,1};
    static float StepBlend(float t){t=Mathf.Clamp01(t);return t*t*(3-2*t);}
    static float ParkPace(float d){
        return (26+3*RaceWorld.Grade(d))*(d>=RaceWorld.LapLength?1.08f:1);
    }
    float LaneLimit(float d){
        float width=World.WidthAt(d);
        // The extra shoulder runs into the wider powder bowl and returns
        // on the next lap. Never remove 1.6 metres of usable snow in one tick.
        if(World.AlpineAt(d))return Mathf.Lerp(12.1f,12f,(width-21)/3);
        return .5f*width+1.6f;
    }
    // Keep fractions between steps. Adding a few centimetres directly to a
    // float at 36+ km makes travel and timers depend on the refresh rate.
    static float Integrate(ref double precise,float current,float delta){
        if((float)precise!=current)precise=current; // Seek, takeoff, respawn or checkpoint.
        precise+=delta;
        return (float)precise;
    }
    float FallSlow(){
        float t=1-fall/FallTime;
        if(t<.4f)return Mathf.Lerp(.6f,.1f,t/.4f);
        return t<.72f?.06f:Mathf.Lerp(.06f,.85f,(t-.72f)/.28f);
    }
    void Step(float dt,float keyboard,bool drawWorld){
        var s=Status;
        previousAltitude=Altitude;
        s.elapsed=Integrate(ref integratedTime,s.elapsed,dt);
        if(freeRideFalling){StepCrevasseFall(dt,drawWorld);return;}
        if(crashTimer>0){
            crashTimer-=dt;speed*=Mathf.Pow(.15f,dt);
            World.Refresh(s.metres,s.elapsed,lane,drawWorld);
            if(crashTimer<=0){s.rankedResult=settings.mode=="normal"&&s.mode=="normal";Finish(false,s.message,fell:true);}return;
        }
        if(BonusMode)s.elapsed=Mathf.Min(BonusSeconds,s.elapsed);
        if(s.elapsed>noticeUntil)s.message="";
        float d=s.metres,oldLane=lane;
        int stage=BonusMode?0:RaceWorld.StageAt(d);
        if(stage!=bestStage){
            bestStage=s.stage=stage;SelectChallenge(stage);Cue("stage");
        }
        if(StepFisStop(dt,keyboard,drawWorld))return;
        float previousSpeed=speed;
        float grade=.29f+.22f*Mathf.Sin(d/42)+.09f*Mathf.Sin(d/17+1);
        baseSpeed=Mathf.Min(230+(d-(World.crate?.origin??0))*.085f,560)*(.8f+.7f*grade)*StageSpeed[stage]*(d>=RaceWorld.LapLength?1.08f:1)*1.1f/20;
        float offTrail=stage==2&&!airborne?World.MogulRoughness(d,lane):0;
        if(stage==2)baseSpeed*=1-.13f*offTrail;
        if(BonusMode)baseSpeed=BonusSpeed(s.elapsed);
        bool freeRide=World.AlpineAt(Status.metres);
        if(freeRide)baseSpeed=World.FreeRidePace(d);
        bool snowpark=stage==3&&!BonusMode;
        if(snowpark)baseSpeed=ParkPace(d);
        if(CrateRide){
            float oldVisitBonus=!freeRide&&d>=RaceWorld.LapLength?1.08f:1;
            baseSpeed=baseSpeed/oldVisitBonus*CrateCourse.Pace(s.crateLap);
        }
        float targetSpeed=baseSpeed*(boost>0?(BonusMode?BonusBoost:1.65f):1)*(slow>0?.62f:1)*(fall>0?FallSlow():1);
        if(airborne&&parkFlight){
            // No ground traction in the air. Finishing a trick or losing coffee cannot brake a flying rider.
            speed=flightSpan/airMax;
        }else if(freeRide){
            speed=Mathf.MoveTowards(speed,targetSpeed,(fall>0?22:speed<targetSpeed&&!airborne?KitAcceleration(6):6)*dt);
        }else if(snowpark){
            targetSpeed=Mathf.Min(targetSpeed,37)*(1-.035f*StepBlend(rampPhase));
            speed=Mathf.MoveTowards(speed,targetSpeed,(speed>targetSpeed?9:KitAcceleration(6))*dt);
        }else if(CourseMode=="normal"&&d-(World.crate?.origin??0)>40&&fall<=0){
            // Everyone leaves the start at the same pace. The deck gains speed sooner on a steep line.
            if(Fireboard)targetSpeed*=1+.10f*Mathf.InverseLerp(.16f,.55f,grade);
            float acceleration=KitAcceleration(8);
            speed=Mathf.MoveTowards(speed,targetSpeed,(speed<targetSpeed?acceleration:19)*dt);
        }else speed=targetSpeed;
        speed=FisApproachSpeed(previousSpeed,speed,dt);
        float wind=s.blizzard*(Mathf.Sin(s.elapsed*.55f)*75+Mathf.Sin(s.elapsed*1.7f)*25)/20;
        float heading=World.HeadingAt(d);
        bool controlled=dragging||keyboard!=0||patrol==PatrolPhase.Braking;
        float target=keyboard!=0?lane+keyboard*3.5f:dragTarget;
        float limit=LaneLimit(d);
        if(dragging)dragTarget=Mathf.Clamp(dragTarget+wind*.5f*dt,-limit,limit);
        float rough=offTrail>0?offTrail*(.35f+.65f*MogulShape(d,lane)):0;
        if(fall>0){velocity=slip=0;travelYaw=heading;coasting=false;}
        else if(controlled){
            // During a re-grip the lateral glide is part of the rider's
            // momentum. Brake it with the steering response, not the much
            // slower bank/wind filter, without a step in lateral velocity.
            if(coasting){
                float glide=airborne?slip:slip*StepBlend((Mathf.Abs(slip)-1.8f)/3);
                velocity+=glide;slip-=glide;coasting=false;
            }
            float response=(Status.mode=="tubing"?.76f:Hero=="owl"?1.15f:1)*(airborne?.45f:1)*(wobble>0?.5f:1)*(1-.38f*rough);
            if(Fireboard)response*=.85f;
            float cap=21.5f*Mathf.Sqrt(sensitivity);
            float want=Mathf.Clamp((target-lane)*(3+5*sensitivity),-cap,cap)*response;
            velocity=Mathf.Lerp(velocity,want,dt*(Status.mode=="tubing"?3.4f:5+6*sensitivity));
            travelYaw=heading+Mathf.Atan2(velocity,speed);
            float curve=Mathf.DeltaAngle(World.HeadingAt(d-1)*Mathf.Rad2Deg,World.HeadingAt(d+1)*Mathf.Rad2Deg)*Mathf.Deg2Rad/
                Mathf.Max(1,(World.SampleGround(d+1,0)-World.SampleGround(d-1,0)).magnitude);
            float bank=(World.SampleGround(d,lane+.1f).y-World.SampleGround(d,lane-.1f).y)/.2f;
            slip=airborne?0:Mathf.Lerp(slip,Mathf.Clamp(( -curve*speed*speed-9.81f*bank)*.24f,-1.8f,1.8f),4*dt);
            if(CarveSkis&&!airborne)slip*=Mathf.Exp(-(7+KitTuning*2)*dt);
        }else{
            coasting=true;
            velocity=Status.mode=="tubing"?velocity*Mathf.Exp(-2.4f*dt):0;
            float delta=Mathf.DeltaAngle(heading*Mathf.Rad2Deg,travelYaw*Mathf.Rad2Deg)*Mathf.Deg2Rad;
            slip=Mathf.Clamp(Mathf.Tan(Mathf.Clamp(delta,-.7f,.7f))*speed,-16,16);
        }
        float rut=rough>0?rough*(2.7f*Mathf.Sin(.39f*d+lane)+1.35f*Mathf.Sin(.73f*d-.67f*lane)):0;
        lane=Mathf.Clamp(lane+dt*(velocity+slip+wind*.5f+rut),-limit,limit);
        angle=Mathf.Lerp(angle,Mathf.Clamp((velocity+slip*.5f)/21.5f,-1,1),dt*10);
        if(!edgeReturn&&Mathf.Abs(lane)>=limit-.001f&&fall<=0){
            edgeOrigin=lane;Hit("edge");edgeReturn=fall>0;if(!BonusMode)travelYaw=heading;
        }
        if(edgeReturn){float t=Mathf.Clamp01((1-fall/FallTime)*1.7f);lane=Mathf.Lerp(edgeOrigin,0,StepBlend(t));RecenterGrip();if(t>=1)edgeReturn=false;}
        float next=airborne&&parkFlight?flightStart+speed*(airTime+dt):Integrate(ref integratedMetres,d,speed*dt);
        if(CrateRide)next=Mathf.Min(next,World.crate.origin+RaceWorld.LapLength);
        s.metres=next;
        TickAir(dt,d,oldLane);
        World.SetThrowTarget(lane,speed,velocity+slip,Altitude);
        World.Refresh(s.metres,s.elapsed,lane,drawWorld);
        if(crashTimer<=0)CheckItems(d,oldLane);
        if(s.phase!="play"||crashTimer>0||freeRideFalling)return;
        if(CrateRide&&s.metres>=World.crate.origin+RaceWorld.LapLength){Finish(true,"Финиш Free Ride");return;}
        TickTimers(dt);
        if(!BonusMode&&!freeRide){TickChallenge();FisHints(d,s.metres);}
        if(BonusMode&&s.elapsed>=BonusSeconds)Finish(true,s.mode=="tubing"?"Финиш у бухты!":"Снежная доставка завершена!");
    }
    float MogulShape(float d,float x){
        // Measure local bumps on the generated terrain, removing its base gradient.
        float y=World.SampleGround(d,x).y;
        float chord=.5f*(World.SampleGround(d-1.6f,x).y+World.SampleGround(d+1.6f,x).y);
        return Mathf.Clamp01((y-chord)*1.7f);
    }
    void TickTimers(float dt){
        boost=Mathf.Max(0,boost-dt);magnet=Mathf.Max(0,magnet-dt);slow=Mathf.Max(0,slow-dt);
        wobble=Mathf.Max(0,wobble-dt);fall=Mathf.Max(0,fall-dt);
    }
    void BeginFlight(RaceItem item){
        airborne=true;parkFlight=item.park;trickLine=item.trickLine;prizeLine=item.prizeLine;
        parkTapQueued=false;touchedFeather=null;
        lipHeight=item.height;flightStart=item.distance+item.length*.5f;
        if(parkFlight){
            // A slow rider lands short, without stretching the same jump into slow motion.
            float maxTime=1.1f+.34f*item.lift;
            flightSpan=Mathf.Min(item.span,Mathf.Max(1,speed)*maxTime);
            flightLift=item.lift*(flightSpan/item.span);
            airMax=flightSpan/Mathf.Max(1,speed);
        }else{
            flightSpan=0;flightLift=2.3f*Mathf.Sqrt(Mathf.Max(.1f,lipHeight)/.75f);
            airMax=(Hero=="owl"?1.45f:.85f)*(1+(speed*20-245)/1400)*(.75f+.25f*flightLift/2.3f);
        }
        airTime=Mathf.Max(0,(Status.metres-flightStart)/Mathf.Max(1,speed));trickProgress=-1;flightTricks=0;
        if(!BonusMode)ChooseAirPose(airMax-airTime,true);
        Notice(prizeLine?"Два трюка за полёт":trickLine?"Тап в воздухе — оборот":"Прыжок!","jump");
    }
    float FlightHeight(float d)=>FlightHeight(d,lane);
    float FlightHeight(float d,float atLane){
        if(parkFlight&&World.AlpineAt(Status.metres))return Mathf.Max(0,FreeRideClearance(d,atLane));
        float t=parkFlight?Mathf.Clamp01((d-flightStart)/Mathf.Max(.01f,flightSpan)):Mathf.Clamp01(airTime/Mathf.Max(.01f,airMax));
        if(!parkFlight)return lipHeight*(1-t)+flightLift*Mathf.Sin(Mathf.PI*t);
        return RaceWorld.KickerArc(t,lipHeight,flightLift);
    }
    public void AirTrick(string gesture){
        if(gesture=="tap")TryAirTrick(airTime);
    }
    void TryAirTrick(float at){
        if(Status.phase!="play"||freeRideFalling||fall>0||crashTimer>0)return;
        if(!airborne){
            if(!World.AlpineAt(Status.metres)&&FisCourse){
                RefreshFisAction();
                if(Status.fisAction.Length>0)FisAction(Status.fisAction);
            }
            return;
        }
        if(BonusMode)return;
        float remaining=airMax-airTime;
        if(trickProgress>=0){
            float left=(1-trickProgress)*trickLength;
            if(SnowParkFlight&&flightTricks==0&&left<=.24f&&airMax+.00001f>=poseStart+poseDuration+TurnSeconds)parkTapQueued=true;
            return;
        }
        if(World.AlpineAt(Status.metres)){
            if(!freeRideAwaitingTrick||at>=freeRideTrickUntil)return;
            StartCorniceTrick(Mathf.Min(airTime,freeRideTrickUntil));
            foreach(var fruit in crossedFruit)if(!fruit.consumed)CollectCoin(fruit);
            crossedFruit.Clear();
        }else if(SnowParkFlight){
            // A confirmed tap can overlap the end of the previous turn, but
            // the two turns themselves can never occupy the same interval.
            if(flightTricks>0)at=Mathf.Max(at,Mathf.Min(airTime,poseStart+poseDuration));
            if(!RequestParkPose(at))return;
        }else{
            float minimum=Hero=="bear"?.42f:.50f;
            if(remaining<minimum+.025f)return;
            float preferred=parkFlight&&flightTricks==0?airMax*.46f-.07f:.94f;
            trickLength=Mathf.Clamp(remaining-.10f,minimum,Mathf.Clamp(preferred,minimum,.94f));
            RequestAirPose(trickLength);
        }
        trickProgress=(airTime-poseStart)/trickLength;
        Notice(AirPoseName,"trick");
        // The visible automatic turn may have finished while the finger lifted.
        if(trickProgress>=1)AwardTrick(false);
    }
    void TickAir(float dt,float before,float fromLane){
        if(!airborne)return;
        airTime+=dt;
        bool overCornice=parkFlight&&World.AlpineAt(Status.metres);
        if(overCornice)TrackGapCrossing(before,fromLane);
        if(freeRideAwaitingTrick){
            float ahead=.055f;
            bool nearBank=!flightGap.OverOpening(Status.metres+speed*ahead,lane+(lane-fromLane)*ahead/dt);
            if(airTime>=freeRideTrickUntil||nearBank){
                bool open=flightGap.OverOpening(Status.metres,lane);
                if(!open||!WaitingForCorniceTap()){
                    if(!open){Status.metres=before;lane=fromLane;}
                    FallIntoFreeRideGap(flightGap);return;
                }
            }
        }
        if(trickProgress>=0){
            trickProgress=(airTime-poseStart)/trickLength;
            if(trickProgress>=1){
                AwardTrick(false);
                // Hand off at the exact end of the first pose. Rounding up to
                // this tick can silently lose a queued trick on a short kicker.
                if(parkTapQueued){parkTapQueued=false;TryAirTrick(Mathf.Min(airTime,poseStart+poseDuration));}
            }
        }
        if(overCornice){
            if(airTime<.06f||FreeRideClearance(Status.metres,lane)>0)return;
            if(freeRideAwaitingTrick){FallIntoFreeRideGap(flightGap);return;}
            if(World.TryFreeRideGap(Status.metres,out var gap)&&gap.OverOpening(Status.metres,lane)){
                FallIntoFreeRideGap(gap);return;
            }
        }else if(airTime+.00001f<airMax)return;
        if(trickProgress>=.7f)AwardTrick(true);
        else if(trickProgress>=0){Status.combo=0;wobble=.6f;slow=.5f;Notice("Не докрутил — серия сброшена","warn");}
        else {Status.combo+=flightTricks;Status.maxCombo=Mathf.Max(Status.maxCombo,Status.combo);Cue("land");}
        if(overCornice)RewardGapLanding();
        if(!BonusMode)EndAirPose();
        airborne=parkFlight=false;trickProgress=-1;touchedFeather=null;lastLanding=Status.elapsed;
    }
    void AwardTrick(bool landing){
        Status.tricks++;flightTricks++;trickProgress=-1;
        bonusPoints+=Mathf.RoundToInt(120*Mult*(Status.stage==3?2:1)*(!landing&&flightTricks>1?1.5f:1));
        Cue("trickDone");
        if(!landing&&flightTricks==2&&touchedFeather!=null){
            CollectFeather(touchedFeather);touchedFeather=null;
        }
    }
    void Hit(string kind){
        if(Review||fall>0||crashTimer>0)return;
        gateStreak=0;
        freeRideAwaitingTrick=false;crossedFruit.Clear();touchedFeather=null;
        if(BonusMode){
            // Banks and trees break the chain and cost speed. The prize ride lasts its full 75 seconds.
            rewardChain=0;Status.combo=0;lastReward=-100;
            if(kind=="edge"){
                float side=Mathf.Sign(lane);
                lane=side*(LaneLimit(Status.metres)-.85f);
                velocity=-side*3;slip=-side;RecenterGrip();
                travelYaw=World.HeadingAt(Status.metres)-side*.16f;
            }
            if(wobble<=0){slow=.45f;wobble=.7f;Notice("Серия сброшена","wobble");}
            return;
        }
        challengeClean=cleanStart=Status.metres;
        if(Status.helmets>0){
            Status.helmets--;fall=FallTime;fallSide=random.Next(2)==0?-1:1;airborne=parkFlight=false;
            trickProgress=-1;flightTricks=0;RecenterGrip();
            Notice("Каска спасла! Осталось: "+Status.helmets,"helmet");return;
        }
        crashTimer=1.5f;airborne=false;trickProgress=-1;fallSide=1;
        string msg;
        switch(kind){
            case "snowBoulder":msg="Сбил снежный ком";break;
            case "crevasse":msg="Срыв в расщелину";break;
            case "edge":msg="Снежный борт! Рули на поворотах";break;case "rock":msg="Камень на трассе";break;
            case "cat":msg="Столкновение с ратраком";break;
            case "npc":msg="Держи дистанцию при обгоне";break;case "tube":msg="Плюшка пересекла твою линию";break;
            case "tree":msg="Столкновение с деревом";break;case "mogulYeti":case "yeti":msg="Столкновение с йети";break;
            case "gate":msg="Задел стойку ворот";break;case "dog":msg="Столкновение с собакой";break;
            case "snowmobile":msg="Столкновение со снегоходом";break;case "snowman":msg="Столкновение со снеговиком";break;
            default:msg="Столкновение на трассе";break;
        }
        Notice(msg,"crash");
    }
    void SelectChallenge(int stage){
        if(random==null)return;
        challenge=random.Next(5);consecutiveGates=0;challengeDone=false;challengeClean=Status.metres;
        int[] needs={25,6,500,4,3};challengeNeed=Mathf.RoundToInt(needs[challenge]*(1+.12f*stage));challengeBaseline=Progress();
    }
    int Progress(){
        switch(challenge){case 0:return Status.coins;case 1:return consecutiveGates;
            case 2:return Mathf.FloorToInt(Status.metres-challengeClean);case 3:return Status.tricks;default:return Status.polite;}
    }
    void TickChallenge(){
        if(challengeDone||Progress()-challengeBaseline<challengeNeed)return;
        challengeDone=true;bonusPoints+=(300+100*Status.stage)*Mult;Notice("Испытание этапа пройдено!","chime");
    }
}
