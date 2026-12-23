import {localAuthRedirect} from './local-redirect';

// Do not report success merely because the provider call resolved.
export async function confirmedSignOut(signOut:()=>Promise<{error:unknown}>):Promise<boolean>{
  try{return (await signOut()).error===null;}catch{return false;}
}

// Switching accounts follows the same verified sign-out flow as logout.
// Only the validated destination is carried across; no provider errors or tokens.
export function accountSwitchPath(next:string|null):string{
  const destination=new URLSearchParams();
  destination.set('next',localAuthRedirect(next));
  return '/logout?'+new URLSearchParams({next:'/login?'+destination.toString()}).toString();
}
