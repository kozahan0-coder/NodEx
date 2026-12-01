/* Poll only the fixed F8 key; no key logging, interception or injection. */
#include <stdio.h>
#ifdef _WIN32
#include <windows.h>
int main(void){for(;;){if(puts((GetAsyncKeyState(VK_F8)&0x8000)?"D":"U")==EOF||fflush(stdout)==EOF)return 0;Sleep(80);}}
#else
#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <unistd.h>
int main(void){Display*d=XOpenDisplay(NULL);if(!d)return 2;KeyCode k=XKeysymToKeycode(d,XK_F8);if(!k){XCloseDisplay(d);return 2;}for(;;){char keys[32];XQueryKeymap(d,keys);if(puts((keys[k/8]&(1<<(k%8)))?"D":"U")==EOF||fflush(stdout)==EOF)break;usleep(80000);}XCloseDisplay(d);return 0;}
#endif
