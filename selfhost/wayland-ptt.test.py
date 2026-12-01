#!/usr/bin/python3
"""Private D-Bus session test; does not simulate a real compositor."""
import dbus, dbus.service, dbus.mainloop.glib, subprocess, pathlib, sys, os, time
from gi.repository import GLib
dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus=dbus.SessionBus()
service=dbus.service.BusName('org.freedesktop.portal.Desktop',bus)
root='/org/freedesktop/portal/desktop'
iface='org.freedesktop.portal.GlobalShortcuts'
loop=GLib.MainLoop()
objects=[]
class Request(dbus.service.Object):
    @dbus.service.signal('org.freedesktop.portal.Request',signature='ua{sv}')
    def Response(self,code,result): pass
class Session(dbus.service.Object):
    @dbus.service.method('org.freedesktop.portal.Session',in_signature='',out_signature='')
    def Close(self): pass
    @dbus.service.signal('org.freedesktop.portal.Session',signature='')
    def Closed(self): pass
class Portal(dbus.service.Object):
    session=None
    session_path=None
    def response(self,sender,opts,result):
        p=root+'/request/'+sender[1:].replace('.','_')+'/'+str(opts['handle_token'])
        r=Request(service,p);objects.append(r)
        GLib.timeout_add(50,lambda:(r.Response(dbus.UInt32(0),dbus.Dictionary(result,signature='sv')),False)[1])
        return dbus.ObjectPath(p)
    @dbus.service.method('org.freedesktop.host.portal.Registry',in_signature='sa{sv}',out_signature='')
    def Register(self,app,opts):
        assert app=='io.kozzychat.SelfHosted'
    @dbus.service.method(iface,in_signature='a{sv}',out_signature='o',sender_keyword='sender')
    def CreateSession(self,opts,sender=None):
        p=root+'/session/'+sender[1:].replace('.','_')+'/'+str(opts['session_handle_token'])
        self.session_path=p
        self.session=Session(service,p);objects.append(self.session)
        return self.response(sender,opts,{'session_handle':dbus.ObjectPath(p)})
    @dbus.service.method(iface,in_signature='oa(sa{sv})sa{sv}',out_signature='o',sender_keyword='sender')
    def BindShortcuts(self,s,shortcuts,parent,opts,sender=None):
        assert str(s)==self.session_path
        assert str(shortcuts[0][0])=='ptt'
        bound=dbus.Array([dbus.Struct((dbus.String('ptt'),dbus.Dictionary({'description':dbus.String('KozzyChat hold to talk'),'trigger_description':dbus.String('F8')},signature='sv')),signature='sa{sv}')],signature='(sa{sv})')
        r=self.response(sender,opts,{'shortcuts':bound})
        return r
    @dbus.service.signal(iface,signature='osta{sv}')
    def Activated(self,s,k,t,opts): pass
    @dbus.service.signal(iface,signature='osta{sv}')
    def Deactivated(self,s,k,t,opts): pass
p=Portal(service,root)
helper=pathlib.Path(__file__).with_name('wayland-ptt.py')
child=subprocess.Popen([sys.executable,str(helper)],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
os.set_blocking(child.stdout.fileno(),False)
state=0
deadline=time.monotonic()+12
error=None
def tick():
    global state,error
    try:
        if time.monotonic()>deadline: raise RuntimeError('portal protocol timeout in state '+str(state))
        data=os.read(child.stdout.fileno(),4096)
    except BlockingIOError: data=b''
    except Exception as exc: error=exc;loop.quit();return False
    if state==0 and b'U' in data:
        p.Activated(dbus.ObjectPath(p.session_path),'ptt',dbus.UInt64(1),dbus.Dictionary({},signature='sv'));state=1
    elif state==1 and b'D' in data:
        p.Deactivated(dbus.ObjectPath(p.session_path),'ptt',dbus.UInt64(2),dbus.Dictionary({},signature='sv'));state=2
    elif state==2 and b'U' in data:
        p.session.Closed();state=3
    elif state==3 and child.poll() is not None:
        loop.quit();return False
    elif child.poll() is not None:
        error=RuntimeError('helper exited early');loop.quit();return False
    return True
GLib.timeout_add(50,tick)
try:
    loop.run()
    if error or state!=3 or child.returncode!=0:
        raise RuntimeError(str(error or 'portal close failed')+' '+child.stderr.read().decode(errors='replace'))
    print('V6_WAYLAND_PORTAL_RESULT protocol activation, release and close passed (mock portal)')
finally:
    if child.poll() is None:
        child.terminate()
        try: child.wait(timeout=3)
        except subprocess.TimeoutExpired: child.kill()
