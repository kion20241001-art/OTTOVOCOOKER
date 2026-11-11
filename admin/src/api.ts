let accessToken:string|undefined;
export const setAccessToken=(token:string|undefined)=>{accessToken=token;};
export async function request<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal,key?:string):Promise<T> {
  if((!/^\/admin\/v1\/[a-z0-9/-]+(?:\?[a-z0-9=&]*)?$/.test(path)&&path!='/auth/logout')||path.includes('//')) throw new Error('Unsupported API path');
  const raw=body instanceof Blob;
  const response=await fetch(path,{method,credentials:'omit',signal:AbortSignal.any([AbortSignal.timeout(raw?90000:15000),...(signal?[signal]:[])]),
    headers:{...(accessToken?{Authorization:`Bearer ${accessToken}`} : {}),...(method==='POST'?{'Idempotency-Key':key??crypto.randomUUID()}:{}),
      ...(body===undefined?{}:{'Content-Type':raw?'video/mp4':'application/json'})},body:body===undefined?undefined:raw?body:JSON.stringify(body)});
  const result=await response.json();
  if(response.status===401) {accessToken=undefined;window.dispatchEvent(new Event('session-expired'));}
  if(!response.ok) throw new Error(result.error?.title??'暂时未能完成');
  return result as T;
}
export const post=<T>(path:string,body:unknown,operationKey:string)=>request<T>(path,'POST',body,undefined,operationKey);
