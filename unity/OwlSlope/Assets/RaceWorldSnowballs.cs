using UnityEngine;

public partial class RaceWorld {
    const float SnowballWindup=.32f;
    float targetLane,targetSpeed=14,targetSideSpeed,targetAltitude;

    public void SetThrowTarget(float lane,float speed,float sideSpeed,float altitude){
        targetLane=lane;targetSpeed=Mathf.Max(0,speed);targetSideSpeed=sideSpeed;targetAltitude=altitude;
    }
    void ThrowSnowball(RaceItem o,float player,float dt){
        float ahead=o.distance-player;
        o.cooldown=Mathf.Max(0,o.cooldown-dt);
        o.yaw=(o.variant=="snowman"?180:0)+Mathf.Atan2(o.lane-targetLane,Mathf.Max(3,ahead))*Mathf.Rad2Deg;
        if(!o.threwSnowball&&dt>0){
            if(o.windup>0){
                o.windup=Mathf.Max(0,o.windup-dt);
                if(o.windup==0&&ahead>0){
                    LaunchSnowball(o,player);o.threwSnowball=true;o.cooldown=1.05f;
                }
            }else if(ahead>2&&ahead<Mathf.Clamp(targetSpeed*1.4f+4,19,46)){
                o.windup=SnowballWindup;
                o.side=o.lane<targetLane?1:-1;
            }
        }
        // Blend the throw into the last third of the windup. Keep the lean
        // on the same side if the player crosses the throwing arm mid-swing.
        float phase=1-o.windup/SnowballWindup;
        float forward=Smooth((phase-.68f)/.32f);
        o.readyPose=o.windup>0?Smooth(phase/.68f)*(1-forward):0;
        o.throwPose=o.windup>0?forward:Smooth((o.cooldown-.73f)/.32f);
        o.lean=o.side*(-8*o.readyPose+7*o.throwPose);
    }
    void LaunchSnowball(RaceItem sender,float player){
        int id=Mathf.RoundToInt(sender.originD*20)+Mathf.RoundToInt(sender.originX*100);
        float duration=Mathf.Clamp((sender.distance-player)/Mathf.Max(8,targetSpeed+18),.34f,.62f);
        float along=player+targetSpeed*duration;
        float scatter=Roll(seed,id,402)*2-1;
        bool wide=Roll(seed,id,404)<.05f;
        float offset=wide?(scatter<0?-3.4f:3.4f):scatter*.18f;
        float across=Mathf.Clamp(targetLane+Mathf.Clamp(targetSideSpeed*duration,-3.4f,3.4f),-12,12)+offset;
        float hand=Mathf.Sign(across-sender.lane)*(sender.variant=="snowman"?.77f:.50f);
        float height=sender.variant=="snowman"?1.5f:1.04f;
        var ball=Add("ball",sender.distance,sender.lane+hand,.42f,height);
        ball.throwStartHeight=height;ball.throwEndHeight=targetAltitude+1.02f;
        ball.throwEnd=new Vector2(across,along);ball.throwDuration=duration;ball.throwAimOffset=offset;ball.scale=1.35f;
        Place(ball);
    }
    static void MoveSnowball(RaceItem ball,float dt){
        ball.previousBallHeight=ball.height;
        ball.age+=dt;
        float t=ball.age/ball.throwDuration;
        // The release fixes the intercept point. Both rendering and contact use this arc.
        ball.lane=Mathf.LerpUnclamped(ball.originX,ball.throwEnd.x,t);
        ball.distance=Mathf.LerpUnclamped(ball.originD,ball.throwEnd.y,t);
        ball.height=Mathf.LerpUnclamped(ball.throwStartHeight,ball.throwEndHeight,t)
            +4*1.30f*t*(1-t);
        if(ball.height<=.04f||t>1.55f)ball.Consume();
    }
}
