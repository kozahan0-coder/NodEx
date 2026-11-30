// Quality selection for a future SFU publisher. No network access and no automatic
// upgrade beyond the user's selected ceiling. Inputs are local measurements, not billing.
export const PROFILES=Object.freeze([
 Object.freeze({name:'360p15',width:640,height:360,fps:15,maxBitrate:600000}),
 Object.freeze({name:'720p30',width:1280,height:720,fps:30,maxBitrate:2500000}),
 Object.freeze({name:'1080p30',width:1920,height:1080,fps:30,maxBitrate:4000000}),
 Object.freeze({name:'1080p60',width:1920,height:1080,fps:60,maxBitrate:6000000})
]);
export function createQualityPolicy({ceiling='1080p60',initial='720p30'}={}){
 const max=PROFILES.findIndex(p=>p.name===ceiling);
 let index=PROFILES.findIndex(p=>p.name===initial),bad=0,good=0,last=null;
 if(max<0||index<0)throw Error('Unknown profile');
 index=Math.min(index,max);
 function sample(s){
  const keys=['now','availableBitrate','lossRatio','rttMs','encodeP95Ms','cryptoP95Ms','decodedFps'];
  if(!s||keys.some(k=>!Number.isFinite(s[k])||s[k]<0)||s.lossRatio>1||last!==null&&s.now<=last)throw Error('Invalid measurement');
  if(last!==null&&s.now-last<2000)return PROFILES[index];last=s.now;
  const p=PROFILES[index],frameMs=1000/p.fps;
  const overloaded=s.availableBitrate<p.maxBitrate*1.1||s.lossRatio>.035||s.rttMs>220||s.encodeP95Ms+s.cryptoP95Ms>frameMs*.85||s.decodedFps<p.fps*.8;
  const next=PROFILES[Math.min(index+1,max)];
  const stable=s.availableBitrate>next.maxBitrate*1.4&&s.lossRatio<.008&&s.rttMs<100&&s.encodeP95Ms+s.cryptoP95Ms<(1000/next.fps)*.55&&s.decodedFps>=p.fps*.95;
  if(overloaded){bad++;good=0;if(bad>=2){index=Math.max(0,index-1);bad=0;}}
  else if(stable){good++;bad=0;if(good>=6){index=Math.min(max,index+1);good=0;}}
  else{good=0;bad=0;}
  return PROFILES[index];
 }
 return Object.freeze({sample,current:()=>PROFILES[index]});
}
