// Both panes stay mounted so switching back to chat keeps remote audio playing.
function setRoomPane(pane) {
 const room=document.getElementById('room-view');
 room.dataset.pane=pane;
 for(const button of room.querySelectorAll('[data-show-pane]'))
  button.setAttribute('aria-pressed',String(button.dataset.showPane===pane));
}
for(const button of document.querySelectorAll('[data-show-pane]'))
 button.addEventListener('click',()=>setRoomPane(button.dataset.showPane));

const holdButton=document.getElementById('hold-to-talk');
let heldPointer=null;
holdButton.addEventListener('pointerdown',event=>{
 if(!event.isPrimary||event.button!==0||!selfHostCall?.state().ptt)return;
 event.preventDefault();
 holdButton.setPointerCapture(event.pointerId);
 heldPointer=event.pointerId;
 selfHostCall.press();
});
function releaseHold(event) {
 if(heldPointer!==event.pointerId)return;
 heldPointer=null;
 selfHostCall?.release();
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])
 holdButton.addEventListener(type,releaseHold);
