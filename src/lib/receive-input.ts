import { isValidCode } from './code';
export type ReceiveInput = {kind:'code',code:string}|{kind:'direct-link',code:string,url:string}|{kind:'invalid',reason:string};
export function parseReceiveInput(raw:string):ReceiveInput{
 const v=raw.trim(); if(!v) return {kind:'invalid',reason:'Paste a code or link.'};
 const bare=v.toUpperCase().replace(/[\s-]/g,'');
 if(isValidCode(bare)) return {kind:'code',code:bare};
 try{
  const url=new URL(v);
  const direct=url.pathname.match(/^\/r\/([A-Za-z0-9]{6})$/);
  if(direct && url.hash.length>1 && isValidCode(direct[1].toUpperCase())) return {kind:'direct-link',code:direct[1].toUpperCase(),url:v};
  const s=url.pathname.match(/^\/[sr]\/([A-Za-z0-9]{6})$/);
  if(s && isValidCode(s[1].toUpperCase())) return {kind:'code',code:s[1].toUpperCase()};
  const c=url.searchParams.get('c')?.trim().toUpperCase();
  if(c && isValidCode(c)) return {kind:'code',code:c};
 }catch{ /* not a URL */ }
 return {kind:'invalid',reason:'That code or link did not work. Check it and try again.'};
}
