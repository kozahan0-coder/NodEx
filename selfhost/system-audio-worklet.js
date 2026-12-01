/* Bounded stereo FIFO: drop old audio on overrun, silence on underrun. */
class KozzySystemAudio extends AudioWorkletProcessor{
 constructor(){super();this.capacity=24000;this.buffer=new Float32Array(this.capacity*2);this.read=0;this.write=0;this.count=0;this.port.onmessage=e=>{const a=new Float32Array(e.data);for(let i=0;i+1<a.length;i+=2){if(this.count===this.capacity){this.read=(this.read+1)%this.capacity;this.count--;}this.buffer[this.write*2]=a[i];this.buffer[this.write*2+1]=a[i+1];this.write=(this.write+1)%this.capacity;this.count++;}};}
 process(_in,outputs){const o=outputs[0];if(!o?.length)return true;for(let i=0;i<o[0].length;i++){if(!this.count){for(const ch of o)ch[i]=0;continue;}for(let c=0;c<o.length;c++)o[c][i]=this.buffer[this.read*2+Math.min(c,1)];this.read=(this.read+1)%this.capacity;this.count--;}return true;}
}
registerProcessor('kozzy-system-audio',KozzySystemAudio);
