'use strict';
// Shared with the Electron renderer fixture; the comparison must happen after
// resolving getStats(), not against the Promise object.
const decodedFrames="selfHostCall.stats().then(a=>a.flatMap(s=>Array.from(s.values()).filter(r=>r.type==='inbound-rtp'&&r.kind==='video').map(r=>r.framesDecoded||0)).reduce((a,b)=>a+b,0))";
function decodedAfter(baseline){
 if(!Number.isSafeInteger(baseline)||baseline<0)throw Error('Invalid decoded frame baseline');
 return decodedFrames+'.then(n=>n>'+String(baseline+5)+')';
}
module.exports={decodedFrames,decodedAfter};
