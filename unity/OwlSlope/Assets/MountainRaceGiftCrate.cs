using System;
using UnityEngine;
using UnityEngine.Rendering;

public partial class MountainRace {
    [Serializable] class GiftCrateDisplay {
        public string label="…";
        public int fill;
        public bool visible=true;
    }
    static readonly int[] CrateFruitCounts={0,1,3,5,7,9,11,13,15,17,20};
    // Rubik ExtraBold advances in 64-pixel atlas cells, baked by render-gift-crate.py.
    const string CrateGlyphs="0123456789шт.…";
    static readonly float[] GlyphAdvance={.64f,.48f,.61f,.62f,.66f,.59f,.61f,.56f,.62f,.59f,.77f,.52f,.28f,.73f};
    GiftCrateDisplay crateDisplay=new GiftCrateDisplay();
    Transform giftCrate,crateLabel;
    string paintedCount;
    Mesh crateLetterMesh;
    Material crateInk;
    MeshFilter crateFruit;
    Mesh crateFruitMesh;
    SubMeshDescriptor allCrateFruit;

    public void SetGiftCrate(string json){
        var display=JsonUtility.FromJson<GiftCrateDisplay>(json);
        if(display==null)return;
        crateDisplay=display;
        if(giftCrate)ApplyCrateDisplay();
    }
    void CreateMenuCrate(){
        giftCrate=World.CreateVisual("menuGiftCrate",actorRoot).transform;
        crateFruit=World.CreateVisual("menuGiftFruit",giftCrate).GetComponent<MeshFilter>();
        // Only this instance changes its visible index range. The baked source is shared.
        crateFruitMesh=Instantiate(crateFruit.sharedMesh);crateFruit.sharedMesh=crateFruitMesh;
        allCrateFruit=crateFruitMesh.GetSubMesh(0);
        var shadow=Instantiate(menuShadow,giftCrate,false);
        shadow.localPosition=new Vector3(0,.012f,0);
        shadow.localScale=new Vector3(3.75f,2.65f,1);
        var lettering=new GameObject("Количество на передней планке");
        crateLabel=lettering.transform;crateLabel.SetParent(giftCrate,false);
        crateLabel.SetLocalPositionAndRotation(new Vector3(0,.37f,1.029f),Quaternion.Euler(0,180,0));
        crateLetterMesh=new Mesh{name="Gift crate lettering"};
        lettering.AddComponent<MeshFilter>().sharedMesh=crateLetterMesh;
        crateInk=new Material(Resources.Load<Shader>("MountainRaceSnow")){mainTexture=Resources.Load<Texture2D>("Art/MenuCrateLettering")};
        var ink=lettering.AddComponent<MeshRenderer>();
        ink.sharedMaterial=crateInk;ink.shadowCastingMode=ShadowCastingMode.Off;ink.receiveShadows=false;
        foreach(var part in giftCrate.GetComponentsInChildren<Transform>(true))part.gameObject.layer=8;
        ApplyCrateDisplay();
    }
    void ApplyCrateDisplay(){
        int count=CrateFruitCounts[Mathf.Clamp(crateDisplay.fill,0,CrateFruitCounts.Length-1)];
        var draw=allCrateFruit;
        draw.indexCount=allCrateFruit.indexCount/CrateFruitCounts[CrateFruitCounts.Length-1]*count;
        crateFruitMesh.SetSubMesh(0,draw,MeshUpdateFlags.DontRecalculateBounds);
        crateFruit.gameObject.SetActive(count>0);
        if(paintedCount!=crateDisplay.label)PaintCrateCount(crateDisplay.label);
    }
    void PaintCrateCount(string label){
        // The whole sign is one mesh; its Cyrillic glyphs are identical on every WebView.
        float width=0;int glyphs=0;
        foreach(char c in label){
            int id=CrateGlyphs.IndexOf(c);
            width+=id<0?.27f:GlyphAdvance[id];
            if(id>=0)glyphs++;
        }
        var vertices=new Vector3[glyphs*4];var uv=new Vector2[glyphs*4];var indices=new int[glyphs*6];
        float cursor=-width*.5f;int i=0,k=0;
        foreach(char c in label){
            int id=CrateGlyphs.IndexOf(c);
            if(id<0){cursor+=.27f;continue;}
            float left=cursor+GlyphAdvance[id]*.5f-.5f;
            vertices[i]=new Vector3(left,-.5f);vertices[i+1]=new Vector3(left,.5f);
            vertices[i+2]=new Vector3(left+1,.5f);vertices[i+3]=new Vector3(left+1,-.5f);
            float u=(id%8)/8f,v=.5f-(id/8)*.5f;
            uv[i]=new Vector2(u,v);uv[i+1]=new Vector2(u,v+.5f);
            uv[i+2]=new Vector2(u+.125f,v+.5f);uv[i+3]=new Vector2(u+.125f,v);
            indices[k++]=i;indices[k++]=i+1;indices[k++]=i+2;
            indices[k++]=i;indices[k++]=i+2;indices[k++]=i+3;
            cursor+=GlyphAdvance[id];i+=4;
        }
        crateLetterMesh.Clear();crateLetterMesh.vertices=vertices;crateLetterMesh.uv=uv;crateLetterMesh.triangles=indices;
        crateLabel.localScale=Vector3.one*Mathf.Min(.73f,2.03f/Mathf.Max(.1f,width));
        paintedCount=label;
    }
    void PlaceMenuCrate(Vector3 ground,bool home){
        bool show=home&&crateDisplay.visible;
        if(!giftCrate){if(!show)return;CreateMenuCrate();}
        if(giftCrate.gameObject.activeSelf!=show)giftCrate.gameObject.SetActive(show);
        if(!show)return;
        // Project the desired foot of the crate onto the same snow plane as the boots.
        // On short screens keep the front slat clear of the hero buttons.
        float footY=View.WorldToViewportPoint(ground).y;
        float y=Mathf.Max(footY-.058f,1f-homePanelTop+.054f);
        bool sideMenu=homePanelTop>=.999f&&View.aspect>=1.2f;
        var ray=View.ViewportPointToRay(new Vector3(sideMenu?.22f:.772f,y,0));
        if(!new Plane(Vector3.up,ground).Raycast(ray,out float hit))return;
        giftCrate.position=ray.GetPoint(hit);
        giftCrate.localRotation=Quaternion.Euler(0,sideMenu?-19:-10,0);
        float depth=View.WorldToViewportPoint(giftCrate.position).z;
        float frameWidth=2f*depth*Mathf.Tan(View.fieldOfView*.5f*Mathf.Deg2Rad)*View.aspect;
        giftCrate.localScale=Vector3.one*Mathf.Min(.27f,frameWidth*.32f/2.78f);
    }
    void OnDestroy(){
        if(crateFruitMesh)Discard(crateFruitMesh);
        if(crateLetterMesh)Discard(crateLetterMesh);
        if(crateInk)Discard(crateInk);
    }
}
