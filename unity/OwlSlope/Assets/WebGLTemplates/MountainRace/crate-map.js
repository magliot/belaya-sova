/* Shared by the Web menu and the signed Apps Script race handler. */
var CrateMap=(function(){
  'use strict';
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', cache=[];
  const feather=900;
  function spots(lap,stage,isFeather){
    const pattern=Math.min(lap,CrateLayoutData.length)-1,key=(pattern*9+stage)*2+Number(isFeather);
    if(cache[key])return cache[key];
    const distances=[];let d=0,n=0,shift=0;
    for(const c of CrateLayoutData[pattern][stage][Number(isFeather)]){
      const v=alphabet.indexOf(c);n+=(v&31)*2**shift;
      if(v<32){d+=n;distances.push(d);n=shift=0;}else shift+=5;
    }
    return cache[key]=distances;
  }
  function marked(masks,lap,slot){
    return !!(parseInt((masks[lap-1]||'')[slot>>2]||'0',16)&(1<<(slot%4)));
  }
  function take(masks,lap,slot){
    if(marked(masks,lap,slot))return 0;
    let mask=(masks[lap-1]||'').padEnd((slot>>2)+1,'0'),i=slot>>2;
    masks[lap-1]=mask.slice(0,i)+(parseInt(mask[i],16)|(1<<(slot%4))).toString(16)+mask.slice(i+1);
    return 1;
  }
  function location(lap,slot){
    if(!Number.isSafeInteger(slot)||slot<0||slot>=9000)return null;
    const stage=Math.floor(slot/1000),index=slot%1000,f=index>=feather;
    const d=spots(lap,stage,f)[f?index-feather:index];
    return d===undefined?null:stage*4000+d;
  }
  function collect(masks,lap,slot){
    if(location(lap,slot)===null)return {fruit:0,feathers:0};
    const stage=Math.floor(slot/1000),index=slot%1000;
    if(index>=feather)return {fruit:0,feathers:take(masks,lap,slot)};
    const target=spots(lap,stage,false).length;
    let fruit=0;
    for(let source=1;source<=lap;source++){
      const n=spots(source,stage,false).length;
      const end=Math.ceil((index+1)*n/target);
      for(let j=Math.ceil(index*n/target);j<end;j++)fruit+=take(masks,source,stage*1000+j);
    }
    return {fruit,feathers:0};
  }
  function remaining(masks,lap){
    let fruit=0,carry=0,feathers=0;
    for(let stage=0;stage<9;stage++){
      for(let source=1;source<=lap;source++){
        const count=spots(source,stage,false).length;
        for(let i=0;i<count;i++)if(!marked(masks,source,stage*1000+i)){
          fruit++;if(source<lap)carry++;
        }
      }
      for(let i=0;i<spots(lap,stage,true).length;i++)if(!marked(masks,lap,stage*1000+feather+i))feathers++;
    }
    return {fruit,carry,feathers};
  }
  return {spots,location,collect,remaining};
})();
