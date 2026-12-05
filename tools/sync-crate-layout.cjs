// Regenerate web and server coordinates from the Unity Editor survey. IDs are part of season saves.
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),assets=path.join(root,'unity/OwlSlope/Assets');
const tmpl=path.join(assets,'WebGLTemplates/MountainRace');
const lines=fs.readFileSync(path.join(assets,'Resources/Race/crate-course.txt'),'utf8').replace(/\r/g,'').split('\n');
const abc='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function encode(line,limit){
  const buf=Buffer.from(line,'base64');if(buf.length%6||buf.length/6>=limit)throw Error('Invalid stage catalog');
  let out='',prev=0;
  for(let i=0;i<buf.length;i+=6){
    const d=Math.round(buf.readUInt16LE(i)/10);let delta=d-prev;
    if(delta<0||d>=4000)throw Error('Stage order');prev=d;
    while(delta>=32){out+=abc[(delta%32)+32];delta=Math.floor(delta/32);}out+=abc[delta];
  }
  return out;
}
if(lines.length!==91)throw Error('Expected five laps and nine stages');
const data=Array.from({length:5},(_,l)=>Array.from({length:9},(_,s)=>[encode(lines[l*18+2*s],900),encode(lines[l*18+2*s+1],100)]));
const dataJs='// Generated from Unity seed 1911 by tools/sync-crate-layout.cjs\nvar CrateLayoutData='+JSON.stringify(data)+';\n';
fs.writeFileSync(path.join(tmpl,'crate-data.js'),dataJs);
const marker='// BEGIN GENERATED CRATE MAP';
const server=path.join(root,'server/apps-script/Code.gs');
const original=fs.readFileSync(server,'utf8').replace(/\r\n/g,'\n').split(marker)[0].trimEnd();
fs.writeFileSync(server,original+'\n\n'+marker+'\n'+dataJs+fs.readFileSync(path.join(tmpl,'crate-map.js'),'utf8').replace(/\r\n/g,'\n').trimEnd()+'\n');
