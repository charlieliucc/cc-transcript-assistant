const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs/promises');
// Stream PCM WAV in a worker: bounded memory even for multi-hour recordings.
async function waveform(file){
 const handle=await fs.open(file,'r');
 try{
  const head=Buffer.alloc(12);await handle.read(head,0,12,0);if(head.toString('ascii',0,4)!=='RIFF'||head.toString('ascii',8,12)!=='WAVE')return null;
  const size=(await handle.stat()).size;let at=12,format=null,data=null;
  while(at+8<=size){const h=Buffer.alloc(8);await handle.read(h,0,8,at);const length=h.readUInt32LE(4),name=h.toString('ascii',0,4);if(at+8+length>size)return null;
   if(name==='fmt '){if(length<16)return null;const f=Buffer.alloc(Math.min(length,40));await handle.read(f,0,f.length,at+8);format={kind:f.readUInt16LE(0),channels:f.readUInt16LE(2),rate:f.readUInt32LE(4),align:f.readUInt16LE(12),bits:f.readUInt16LE(14)};if(format.kind===65534&&f.length>=40)format.kind=f.readUInt16LE(24);}
   if(name==='data')data={offset:at+8,length};if(format&&data)break;at+=8+length+(length%2);
  }
  if(!format||!data||![1,3].includes(format.kind)||![8,16,24,32].includes(format.bits)||format.kind===3&&format.bits!==32||!format.channels||format.channels>32||format.align!==format.channels*format.bits/8||!format.rate)return null;
  const count=1400,peaks=Array(count).fill(0),frames=Math.floor(data.length/format.align),chunkFrames=Math.max(1,Math.floor(1024*1024/format.align)),buffer=Buffer.alloc(chunkFrames*format.align);
  for(let frame=0;frame<frames;){const expected=Math.min(chunkFrames,frames-frame)*format.align,{bytesRead}=await handle.read(buffer,0,expected,data.offset+frame*format.align);if(!bytesRead)break;const available=Math.floor(bytesRead/format.align);
   // Sample every eighth frame; include both channels rather than discarding a speaker.
   for(let i=0;i<available;i+=8){let level=0;for(let channel=0;channel<format.channels;channel++){const o=i*format.align+channel*format.bits/8,value=format.kind===3?buffer.readFloatLE(o):format.bits===8?(buffer[o]-128)/128:format.bits===16?buffer.readInt16LE(o)/32768:format.bits===24?buffer.readIntLE(o,3)/8388608:buffer.readInt32LE(o)/2147483648;if(Number.isFinite(value))level=Math.max(level,Math.min(1,Math.abs(value)));}const bin=Math.min(count-1,Math.floor((frame+i)/Math.max(1,frames)*count));peaks[bin]=Math.max(peaks[bin],level);}
   frame+=available;if(!available)break;
  }
  return {peaks,duration:frames/format.rate};
 }finally{await handle.close();}
}
waveform(workerData.file).then(result=>parentPort.postMessage({result}),error=>parentPort.postMessage({error:error.message}));
