async function createSelfHostLinuxAudio(onEnd){
 const native=window.kozzyNative;if(native?.platform!=='linux')return null;
 let ctx,node,dest,removeData,removeEnd,stopped=false;
 const stop=()=>{if(stopped)return;stopped=true;removeData?.();removeEnd?.();void native.audioStop().catch(()=>{});dest?.stream.getTracks().forEach(t=>t.stop());try{node?.disconnect();void ctx?.close().catch(()=>{});}catch{}};
 try{
  ctx=new AudioContext({sampleRate:48000});if(ctx.sampleRate!==48000)throw Error('48 kHz gerekli');await ctx.audioWorklet.addModule('/vendor/v6-system-audio.js');
  node=new AudioWorkletNode(ctx,'kozzy-system-audio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});dest=ctx.createMediaStreamDestination();node.connect(dest);
  removeData=native.onAudio(data=>{if(!stopped)node.port.postMessage(data);});removeEnd=native.onAudioEnd(()=>{stop();onEnd();});await ctx.resume();
  if(!await native.audioStart()||stopped){stop();return null;}return {track:dest.stream.getAudioTracks()[0],stop};
 }catch{stop();return null;}
}
