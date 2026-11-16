// Q92/Q218: legal pages are static on the product origin and open in the system browser.
export type LegalPage='privacidade'|'termos';
// Only an exact HTTPS origin (as validated by app.config) yields a link; harness variants without one show no button.
export function legalPageUrl(origin:string|undefined,page:LegalPage):string|null {
  if(!origin) return null;
  try {
    const url=new URL(origin);
    if(url.protocol!=='https:'||url.origin!==origin) return null;
    return `${url.origin}/${page}`;
  } catch {return null;}
}
export const productOrigin=():string|undefined=>process.env.EXPO_PUBLIC_RITMO_API_ORIGIN;
