// Treat this value as an untrusted browser navigation target, not as an URL.
// WHATWG URL parsing normalizes backslashes, controls and dot segments.
// Returning a canonical path that starts with "//" would reintroduce an
// external navigation on the next parse, so validate both representations.
export function localAuthRedirect(value:string|null|undefined,fallback='/' as '/'|'/login'):string {
  if(!value||!value.startsWith('/')||value.startsWith('//')||/[\\\x00-\x20\x7f]/.test(value))return fallback;
  try{
    const base='https://moses-local.invalid';
    const url=new URL(value,base);
    if(url.origin!==base||!url.pathname.startsWith('/')||url.pathname.startsWith('//'))return fallback;
    return url.pathname+url.search+url.hash;
  }catch{return fallback;}
}
