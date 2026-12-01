#!/usr/bin/python3
"""User-approved XDG GlobalShortcuts only; no keyboard device access."""
import dbus, dbus.mainloop.glib, uuid, time, signal, sys
from gi.repository import GLib
dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus=dbus.SessionBus()
name='org.freedesktop.portal.Desktop'
path='/org/freedesktop/portal/desktop'
portal=dbus.Interface(bus.get_object(name,path),'org.freedesktop.portal.GlobalShortcuts')
loop=GLib.MainLoop()
session=None
ready=False
failure=False
pressed=False
pressed_at=0
deadline=time.monotonic()+45
def token(): return 'k'+uuid.uuid4().hex
def fail(message):
    global failure
    failure=True
    print('Wayland portal: '+str(message),file=sys.stderr,flush=True)
    loop.quit()
def request(method,args,opts,done):
    t=token()
    opts['handle_token']=dbus.String(t)
    sender=bus.get_unique_name()[1:].replace('.','_')
    expected=path+'/request/'+sender+'/'+t
    match=None
    def response(code,result):
        match.remove()
        if code: fail('request denied or cancelled: '+str(code)); return
        try: done(result)
        except Exception as exc: fail(type(exc).__name__+': '+str(exc))
    match=bus.add_signal_receiver(response,signal_name='Response',dbus_interface='org.freedesktop.portal.Request',bus_name=name,path=expected)
    actual=method(*args,dbus.Dictionary(opts,signature='sv'),timeout=10)
    if str(actual)!=expected:
        match.remove()
        raise RuntimeError('Unexpected portal request handle')
def bind_done(result):
    global ready
    ready=any(str(k)=='ptt' for k,v in result.get('shortcuts',[]))
    if not ready: fail('requested shortcut not bound')
def created(result):
    global session
    session=str(result['session_handle'])
    shortcuts=dbus.Array([dbus.Struct((dbus.String('ptt'),dbus.Dictionary({'description':dbus.String('KozzyChat hold to talk'),'preferred_trigger':dbus.String('F8')},signature='sv')),signature='sa{sv}')],signature='(sa{sv})')
    request(portal.BindShortcuts,[dbus.ObjectPath(session),shortcuts,''],{},bind_done)
def activated(s,k,t,opts):
    global pressed,pressed_at
    if ready and str(s)==session and str(k)=='ptt':
        if not pressed: pressed_at=time.monotonic()
        pressed=True
def deactivated(s,k,t,opts):
    global pressed
    if str(s)==session and str(k)=='ptt': pressed=False
def tick():
    if not ready:
        if time.monotonic()>deadline: fail('permission timeout'); return False
        return True
    # Fail muted after a bounded hold, even if a compositor loses the release event.
    try: print('D' if pressed and time.monotonic()-pressed_at<30 else 'U',flush=True)
    except (BrokenPipeError,OSError): loop.quit(); return False
    return True
bus.add_signal_receiver(activated,signal_name='Activated',dbus_interface='org.freedesktop.portal.GlobalShortcuts',bus_name=name,path=path)
bus.add_signal_receiver(deactivated,signal_name='Deactivated',dbus_interface='org.freedesktop.portal.GlobalShortcuts',bus_name=name,path=path)
def session_closed(closed_path=None):
    if str(closed_path)==session: loop.quit()
bus.add_signal_receiver(session_closed,signal_name='Closed',dbus_interface='org.freedesktop.portal.Session',bus_name=name,path_keyword='closed_path')
bus.add_signal_receiver(lambda n,o,v: loop.quit() if str(n)==name and not v else None,signal_name='NameOwnerChanged',dbus_interface='org.freedesktop.DBus',arg0=name)
# New portal versions require a registered host app identity. Older ones may lack this interface.
try:
    dbus.Interface(bus.get_object('org.freedesktop.portal.Desktop',path),'org.freedesktop.host.portal.Registry').Register('io.kozzychat.SelfHosted',dbus.Dictionary({},signature='sv'))
except dbus.DBusException:
    pass
signal.signal(signal.SIGTERM,lambda *_: loop.quit())
GLib.timeout_add(80,tick)
try:
    request(portal.CreateSession,[],{'session_handle_token':dbus.String(token())},created)
    loop.run()
finally:
    if session:
        try: dbus.Interface(bus.get_object(name,session),'org.freedesktop.portal.Session').Close()
        except dbus.DBusException: pass
if failure: sys.exit(1)
