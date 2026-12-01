(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.KozzyNetworkPolicy=factory();})(globalThis,function(){
 'use strict';
 function validate(url,user,secret,relayOnly=false){
  if(typeof url!=='string'||typeof user!=='string'||typeof secret!=='string'||typeof relayOnly!=='boolean')throw Error('Geçersiz TURN ayarı.');
  if(!url){if(user||secret||relayOnly)throw Error('TURN adresi gerekli.');return;}
  const m=/^(turns?):([a-zA-Z0-9.-]+)(?::([0-9]{1,5}))?(?:\?transport=(udp|tcp))?$/.exec(url);
  if(!m||url.length>256||!user||!secret||user.length>256||secret.length>512||/[\r\n\0]/.test(user+secret)||m[3]&&(Number(m[3])<1||Number(m[3])>65535)||m[1]==='turns'&&m[4]==='udp')throw Error('Geçerli TURN adresi, kullanıcı adı ve parola gerekli.');
 }
 function ice({turnUrl='',turnUser='',turnSecret='',relayOnly=false}){
  validate(turnUrl,turnUser,turnSecret,relayOnly);
  const iceServers=relayOnly?[]:[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}];
  if(turnUrl)iceServers.push({urls:turnUrl,username:turnUser,credential:turnSecret});
  return {iceServers,iceTransportPolicy:relayOnly?'relay':'all'};
 }
 function changed(previous,next){return ['turnUrl','turnUser','turnSecret','relayOnly'].some(k=>previous[k]!==next[k]);}
 return Object.freeze({validate,ice,changed});
});
