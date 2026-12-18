import {useEffect,useRef,useState,type FormEvent} from 'react';
import {request} from './api';
import {parseMoments,slots,type Scene} from './video';

function inspectFile(file:File,signal:AbortSignal):Promise<void>{
  return new Promise((resolve,reject)=>{
    const video=document.createElement('video'),url=URL.createObjectURL(file);
    const finish=(error?:string)=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);video.onloadedmetadata=null;video.onerror=null;video.removeAttribute('src');video.load();URL.revokeObjectURL(url);error?reject(new Error(error)):resolve();};
    const cancel=()=>finish('已取消上传');
    const timer=setTimeout(()=>finish('无法读取视频，请重新导出 MP4'),10000);
    video.preload='metadata';video.onloadedmetadata=()=>{
      if(!Number.isFinite(video.duration)||video.duration<10||video.duration>15||video.videoWidth>1080||video.videoHeight>1920||video.videoWidth/video.videoHeight<.5||video.videoWidth/video.videoHeight>.65) finish('请选择 10–15 秒、9:16 左右、最高 1080×1920 的竖屏视频');
      else finish();
    };video.onerror=()=>finish('视频无法播放，请使用 H.264 MP4');signal.addEventListener('abort',cancel,{once:true});video.src=url;
  });
}

export function VideoUpload({ips,onDone}:{ips:{id:string;name:string}[];onDone:()=>void}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const current=useRef<AbortController|null>(null),job=useRef<{fingerprint:string;operation:string;key:string}|null>(null);
  useEffect(()=>()=>current.current?.abort(),[]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;
    const form=e.currentTarget,fields=new FormData(form),file=fields.get('video') as File;
    const controller=new AbortController();current.current=controller;setBusy(true);setMessage('正在检查视频…');
    try{
      if(!file?.size||file.size>32*1024*1024||!file.name.toLowerCase().endsWith('.mp4')) throw new Error('请选择不超过 32MB 的 MP4 视频');
      await inspectFile(file,controller.signal);
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
      const body={ip_id:fields.get('ip_id')||null,slot:Number(fields.get('slot')),title:String(fields.get('title')).trim(),caption:String(fields.get('caption')).trim(),
        moments:parseMoments(String(fields.get('moments')),Number(fields.get('slot'))),sha256:hash,bytes:file.size};
      const fingerprint=JSON.stringify(body);
      if(job.current?.fingerprint!==fingerprint)job.current={fingerprint,operation:crypto.randomUUID(),key:crypto.randomUUID()};
      if(controller.signal.aborted)throw new Error('已取消上传');
      const created=await request<Scene>('/admin/v1/life-scenes','POST',{...body,operation_id:job.current!.operation},controller.signal,job.current!.key);
      setMessage('正在上传并校验，请稍候…');
      await request<Scene>(`/admin/v1/life-scenes/${created.id}/video`,'PUT',file,controller.signal);
      if(controller.signal.aborted)return;
      job.current=null;form.reset();setMessage('视频已通过校验，等待另一位审核人发布。');onDone();
    }catch(error){if(!controller.signal.aborted)setMessage(error instanceof Error?error.message:'上传未完成，请重试');}
    finally{if(current.current===controller){setBusy(false);current.current=null;}}
  }
  return <form onSubmit={submit} className="upload-form" aria-label="上传生活场景">
    <h2>添加一段日常</h2><p className="muted">为不同生活时段准备一段 10–15 秒的画面。</p>
    <fieldset disabled={busy}>
      <label>场景标题<input name="title" required maxLength={40} placeholder="例如：锅里开派对了"/></label>
      <label>生活时段<select name="slot" defaultValue="5">{slots.map((s,i)=><option key={s} value={i}>{s}</option>)}</select></label>
      <label>适用范围<select name="ip_id"><option value="">公共演示</option>{ips.map(ip=><option key={ip.id} value={ip.id}>{ip.name} · 激活后可见</option>)}</select></label>
      <label>画面说明<input name="caption" maxLength={160} placeholder="可选，一句话介绍这段日常"/></label>
      <label>时刻短句<textarea name="moments" rows={3} maxLength={330} placeholder={'18:00 锅里咕嘟咕嘟\n18:15 甜甜的味道飘出来了'}/></label>
      <label>竖屏视频<input name="video" type="file" accept="video/mp4,.mp4" required/></label>
      <p className="hint">H.264 MP4 · AAC 音轨可选 · 最高 1080×1920 / 30fps · 最大 32MB。文件会在服务器重新解码校验。</p>
      <button type="submit" className="primary">{busy?'上传处理中…':'上传并提交审核'}</button>
    </fieldset>
    {busy&&<button type="button" className="text-button" onClick={()=>{current.current?.abort();setMessage('已取消等待；如服务器已接收，请刷新列表确认结果。');setBusy(false);}}>取消等待</button>}
    <p role="status" aria-live="polite">{message}</p>
  </form>;
}
