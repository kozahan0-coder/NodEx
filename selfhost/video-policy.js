(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.KozzyVideoPolicy=factory();})(globalThis,function(){
 'use strict';
 const profiles=Object.freeze(Object.fromEntries(Object.entries({
  economy:{width:1280,height:720,fps:30,bitrate:2500000,budget:8000000,hint:'motion',preference:'balanced'},
  gaming:{width:1920,height:1080,fps:60,bitrate:8500000,budget:16000000,hint:'motion',preference:'maintain-framerate'},
  detail:{width:1920,height:1080,fps:30,bitrate:6000000,budget:16000000,hint:'detail',preference:'maintain-resolution'},
  qhd:{width:2560,height:1440,fps:60,bitrate:14000000,budget:42000000,hint:'motion',preference:'balanced'},
  ultrawide:{width:3440,height:1440,fps:60,bitrate:18000000,budget:54000000,hint:'motion',preference:'balanced'},
  uhd:{width:3840,height:2160,fps:60,bitrate:28000000,budget:84000000,hint:'motion',preference:'balanced'}
 }).map(([k,v])=>[k,Object.freeze(v)])));
 function profile(name){if(!Object.hasOwn(profiles,name))throw Error('Geçersiz görüntü profili.');return profiles[name];}
 function uploadCap(value){if(value===0)return 0;if(!Number.isSafeInteger(value)||value<4||value>100)throw Error('Video yükleme sınırı 4–100 Mbps veya otomatik olmalı.');return value;}
 function encoding(name,source,peers,cap=0){
  const q=profile(name);uploadCap(cap);
  if(!Number.isInteger(peers)||peers<1||peers>3)throw Error('Invalid peer count');
  const width=Number.isFinite(source?.width)&&source.width>0?source.width:q.width,height=Number.isFinite(source?.height)&&source.height>0?source.height:q.height;
  return {scaleResolutionDownBy:Math.max(1,width/q.width,height/q.height),maxBitrate:Math.min(q.bitrate,Math.floor((cap?cap*1000000:q.budget)/peers)),maxFramerate:q.fps};
 }
 function constraints(name){const q=profile(name);return {width:{ideal:q.width},height:{ideal:q.height},frameRate:{ideal:q.fps,max:q.fps}};}
 function chooseEfficient(rows){return rows.find(r=>r.supported&&r.smooth&&r.powerEfficient)?.codec||null;}
 return Object.freeze({profiles,profile,uploadCap,encoding,constraints,chooseEfficient});
});
