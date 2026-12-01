// RNNoise runs on the user's device. The bundled WASM and worklet are same-origin.
// Raw capture and output both remain disabled until explicit microphone activation.
async function createSelfHostNoisePipeline(stream){
 const raw=stream.getAudioTracks()[0];let ctx,node,destination,source;
 const clean=()=>{try{node?.destroy();node?.disconnect();source?.disconnect();destination?.stream.getTracks().forEach(t=>t.stop());void ctx?.close().catch(()=>{});}catch{}};
 try{
  const base='/vendor/v6-noise/';
  const {loadRnnoise,RnnoiseWorkletNode}=await import(base+'index.js');
  ctx=new AudioContext({sampleRate:48000});
  if(ctx.sampleRate!==48000)throw Error('RNNoise requires 48 kHz');
  const wasmBinary=await loadRnnoise({url:base+'rnnoise.wasm',simdUrl:base+'rnnoise_simd.wasm'});
  await ctx.audioWorklet.addModule(base+'rnnoise/workletProcessor.js');
  source=ctx.createMediaStreamSource(stream);
  node=new RnnoiseWorkletNode(ctx,{wasmBinary,maxChannels:1});
  destination=ctx.createMediaStreamDestination();
  source.connect(node);node.connect(destination);
  await ctx.resume();
  const track=destination.stream.getAudioTracks()[0];track.enabled=false;
  // Avoid double noise suppression when the local RNNoise worklet succeeds.
  await raw.applyConstraints({noiseSuppression:false}).catch(()=>{});
  return {track,mode:'rnnoise',setEnabled(v){raw.enabled=!!v;track.enabled=!!v;},stop(){raw.stop();clean();}};
 }catch(e){
  clean();console.warn('RNNoise unavailable; using browser noise suppression',String(e?.message||e).slice(0,160));
  return {track:raw,mode:'browser',setEnabled(v){raw.enabled=!!v;},stop(){raw.stop();}};
 }
}
