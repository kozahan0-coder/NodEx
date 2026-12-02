(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.NodExInvite=factory();})(globalThis,function(){
 'use strict';
 function link({selfHosted,publicOrigin,origin,pathname},kind,token){
  if(!['quick','enroll','invite'].includes(kind)||typeof token!=='string'||!token.length||token.length>16384||/[#\r\n\s]/.test(token))throw Error('Geçersiz davet');
  if(!selfHosted)return origin+pathname+'#'+kind+'='+token;
  let url;try{url=new URL(publicOrigin);}catch{throw Error('Doğrulanmış HTTPS davet adresi henüz hazır değil.');}
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||!/^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname))throw Error('Doğrulanmış HTTPS davet adresi geçersiz.');
  return url.origin+'/#'+kind+'='+token;
 }
 return Object.freeze({link});
});
function selfHostInviteLink(kind,token){return NodExInvite.link({selfHosted:state.capabilities?.selfHosted,publicOrigin:state.capabilities?.publicOrigin,origin:location.origin,pathname:location.pathname},kind,token);}

async function selfHostCopyInvite(link){if(state.capabilities?.selfHosted&&window.kozzyNative?.copyInvite){if(!await window.kozzyNative.copyInvite(link))throw Error('Davet panoya kopyalanamadı.');return;}await copyText(link);}
