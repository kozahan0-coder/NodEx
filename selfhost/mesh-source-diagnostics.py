"""Print selected checked-in/generated source routines only; no runtime secrets or databases."""
from pathlib import Path
import re
root=Path('source/kozzychat-v5.0.0-beta.8')
for filename,terms in {
 'public/app.js': ['handleLaunchPayload','refreshRoomStatus','verifyRoomCryptoState','membershipActive','pendingCommit','QUICK_INVITE','mls.process','mls.merge','mls.welcome','mls.add'],
 'server.js': ['INSTANCE_QUICK_INVITE','pendingCommit','GROUP_MEMBER','ROOM_MEMBER','commitId','currentEpoch'],
 'public/crypto-worker.js':['mls.process','mls.merge','mls.add','mls.welcome','mls.join','mlsJoinExternal','mlsMergePending','outboxPut','joinExternal','cursorAdvance','cursor.advance','Oda olay sırası boşluk','cursor.get'],
}.items():
 lines=(root/filename).read_text(encoding='utf-8').splitlines()
 matches=[i for i,l in enumerate(lines) if any(t.lower() in l.lower() for t in terms)]
 # Merge overlapping line windows, keeping output bounded and avoiding giant bundled lines.
 chosen=set()
 for i in matches:
  if len(chosen)>=600: break
  chosen.update(range(max(0,i-6),min(len(lines),i+9)))
 print('V6_MLS_SOURCE_BEGIN',filename,flush=True)
 for i in sorted(chosen):
  print(f'{i+1}: {lines[i][:1200]}')
 print('V6_MLS_SOURCE_END',filename,flush=True)
