import { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import type { GameState } from './types';

type Handler=(value:any)=>void;
const handlers=new Map<string,Set<Handler>>();
let connected=false, timer:ReturnType<typeof setInterval>|null=null, lastSession='', token='', role:'host'|'player'='player', hostKey='';
let offset=0, currentState:GameState|null=null;
const fire=(event:string,value?:any)=>handlers.get(event)?.forEach(fn=>fn(value));
async function request(action:string,data:any={}){
 const r=await fetch('/api/game',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,...data,token,hostKey})});
 const v=await r.json(); if(!r.ok) throw Object.assign(new Error(v.error||'Request failed'),{data:v}); return v;
}
async function poll(){
 try{
  const q=new URLSearchParams({role,token,hostKey});
  const r=await fetch('/api/game?'+q,{cache:'no-store'});
  const v=await r.json();
  if(!r.ok){if(v.code==='HOST_DENIED')fire('host:denied',{needKey:true,wrongKey:!!hostKey});return;}
  if(v.hostInfo)fire('host:info',v.hostInfo);
  if(role==='player'&&lastSession&&v.session&&v.session!==lastSession){fire('session:ended');token='';sessionStorage.removeItem('btl_player_token');}
  if(v.session)lastSession=v.session;
  if(v.state){offset=v.state.serverTime-Date.now();currentState=v.state;fire('state',v.state);}
  if(v.sessionEnded){fire('session:ended');}
  if(!connected){connected=true;fire('connect');}
 }catch{if(connected){connected=false;fire('disconnect');}}
}
export const socket={
 on(event:string,fn:Handler){if(!handlers.has(event))handlers.set(event,new Set());handlers.get(event)!.add(fn);return this;},
 off(event:string,fn:Handler){handlers.get(event)?.delete(fn);return this;},
 connect(){if(connected)return this; if(!timer)timer=setInterval(()=>void poll(),1200);void poll();return this;},
 disconnect(){if(timer)clearInterval(timer);timer=null;if(connected){connected=false;fire('disconnect');}return this;},
 async emit(event:string,data?:any,ack?:(v:any)=>void){
  try{
   let v:any={ok:true};
   if(event==='host:hello'){role='host';hostKey=data?.key||hostKey;sessionStorage.setItem('btl_hostkey',hostKey);v=await request('host:hello');}
   else if(event==='player:join'){role='player';token=data?.token||token;sessionStorage.setItem('btl_player_token',token);v=await request('player:join',{session:data?.session,name:data?.name});}
   else if(event==='player:answer')v=await request('player:answer',data);
   else if(event.startsWith('host:'))v=await request(event);
   if(ack)ack(v);
   await poll();
  }catch(e:any){if(ack)ack({ok:false,error:e?.data?.code||'error',message:e.message});}
  return this;
 }
};
export const serverNow=()=>Date.now()+offset;
export function remainingMs(s:GameState){return s.paused?Math.max(0,s.endsAt-s.serverTime):Math.max(0,s.endsAt-serverNow());}
export function useGameState(){const [s,setS]=useState<GameState|null>(currentState);useEffect(()=>{const h=(v:GameState)=>setS(v);socket.on('state',h);return()=>{socket.off('state',h)}},[]);return s;}
export function useTick(ms=100){const[,set]=useState(0);useEffect(()=>{const t=setInterval(()=>set(x=>x+1),ms);return()=>clearInterval(t)},[ms]);}
export function fireConfetti(ms=7000){const end=Date.now()+ms,colors=['#38bdf8','#8b5cf6','#f472b6','#facc15','#34d399'];(function frame(){confetti({particleCount:6,angle:60,spread:70,origin:{x:0,y:.85},colors});confetti({particleCount:6,angle:120,spread:70,origin:{x:1,y:.85},colors});if(Date.now()<end)requestAnimationFrame(frame)})()}
export const LETTERS=['A','B','C','D'];
export const OPT_GRADIENTS=['from-sky-500 to-blue-700','from-violet-500 to-purple-800','from-cyan-500 to-teal-700','from-fuchsia-500 to-pink-700'];
export const medal=(rank:number)=>(rank===1?'🥇':rank===2?'🥈':rank===3?'🥉':'');
export const getHostKey=()=>sessionStorage.getItem('btl_hostkey')??'';
export const setHostKey=(k:string)=>{hostKey=k;sessionStorage.setItem('btl_hostkey',k)};
export const withKey=(url:string)=>{const k=getHostKey();return k?url+(url.includes('?')?'&':'?')+'k='+encodeURIComponent(k):url};
