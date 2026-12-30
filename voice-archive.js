// One binary file per exact spoken script. A directory of little-endian clip
// lengths is followed by gapless MP3 tracks in chapter order, without base64.
(()=>{
  'use strict';
  const root='https://raw.githubusercontent.com/Vress0/ai-insight-hub/insight-voice/';
  const name=key=>{
    if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))throw Error('Invalid script key');
    return 'zh1/'+key+'.bin';
  };
  const limit=8*1024*1024;
  function tracks(buffer){
    if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<12||buffer.byteLength>limit)throw Error('Bad audio length');
    const view=new DataView(buffer),count=view.getUint32(4,true);
    if(view.getUint32(0)!==0x41494831||count<1||count>30)throw Error('Invalid audio header');
    const clips=[];
    let p=8+4*count;
    for(let i=0;i<count;i++){
      const n=view.getUint32(8+4*i,true);
      if(n<400||n>256000||p+n>buffer.byteLength)throw Error('Invalid clip length');
      clips.push(buffer.slice(p,p+n));p+=n;
    }
    if(p!==buffer.byteLength)throw Error('Unexpected audio data');
    return clips;
  }
  function bundle(base64){
    const parts=base64.map(s=>Buffer.from(s,'base64'));
    const header=Buffer.alloc(8+4*parts.length);
    header.write('AIH1');header.writeUInt32LE(parts.length,4);
    parts.forEach((b,i)=>header.writeUInt32LE(b.length,8+i*4));
    const packed=Buffer.concat([header,...parts]);
    tracks(packed.buffer.slice(packed.byteOffset,packed.byteOffset+packed.length));
    return packed;
  }
  const api={name,root,tracks,limit};
  if(typeof module!=='undefined'&&module.exports)module.exports={...api,bundle};
  else globalThis.InsightArchive=api;
})();
