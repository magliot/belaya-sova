#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

// The race catalog is a snapshot of the shipped generator. The player and server use the same ordinal order.
public static class BakeCrateCourse {
    public static void Run(){
        string path=Path.Combine(Application.dataPath,"Resources/Race/crate-course.txt");
        var root=new GameObject("Seed 1911 fruit survey");
        var world=root.AddComponent<RaceWorld>();
        var lines=new List<string>();
        for(int visit=0;visit<5;visit++){
            var items=world.SurveyCrateLap(visit);
            var counts=new List<int>();
            for(int stage=0;stage<RaceWorld.StageCount;stage++){
                int origin=(visit*9+stage)*RaceWorld.StageLength;
                foreach(string kind in new[]{"coin","feather"}){
                    var section=items.Where(o=>o.kind==kind&&o.distance>=origin&&o.distance<origin+RaceWorld.StageLength)
                        .OrderBy(o=>o.distance).ThenBy(o=>o.lane).ThenBy(o=>o.height).ToList();
                    if(kind=="coin")counts.Add(section.Count);
                    using(var stream=new MemoryStream()){
                        using(var bytes=new BinaryWriter(stream)){
                            foreach(var o in section){
                                bytes.Write((ushort)Mathf.RoundToInt((o.distance-origin)*10));
                                bytes.Write((short)Mathf.RoundToInt(o.lane*100));
                                bytes.Write((short)(o.air?Mathf.RoundToInt(o.height*100):-1));
                            }
                        }
                        lines.Add(Convert.ToBase64String(stream.ToArray()));
                    }
                }
            }
            Debug.Log("CRATE SURVEY lap "+(visit+1)+" "+string.Join(",",counts)+" = "+counts.Sum());
        }
        File.WriteAllText(path,string.Join("\n",lines)+"\n");
        UnityEngine.Object.DestroyImmediate(root); AssetDatabase.Refresh();
    }
}
#endif
