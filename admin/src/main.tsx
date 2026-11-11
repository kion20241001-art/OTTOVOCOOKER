import {useEffect,useRef,useState,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter,Link,Navigate,Route,Routes,useNavigate,useParams} from 'react-router-dom';
import {request,setAccessToken} from './api';
import {VideoUpload} from './VideoUpload';
import {safeMediaPath,slots,statusName,type Scene} from './video';
import './style.css';

type Session={id:string;roles:string[]};
function Preview(){
  const player=useRef<HTMLVideoElement>(null);
  const {id}=useParams(),[media,setMedia]=useState<{video_url:string;poster_url:string}|null>(null),[error,setError]=useState('');
  useEffect(()=>{const abort=new AbortController();
    request<{video_url:string;poster_url:string}>(`/admin/v1/life-scenes/${id}/preview`,'GET',undefined,abort.signal)
      .then(m=>setMedia({video_url:safeMediaPath(m.video_url),poster_url:safeMediaPath(m.poster_url)})).catch(e=>{if(!abort.signal.aborted)setError(e.message);});
    return()=>abort.abort();},[id]);
  useEffect(()=>{const video=player.current;return()=>{video?.pause();video?.removeAttribute('src');video?.load();};},[media]);
  return <section className="preview"><Link to="/content">← 返回场景管理</Link><h1>视频预览</h1>
    {media?<video ref={player} controls playsInline loop src={media.video_url} poster={media.poster_url} onError={()=>setError('视频加载失败，请返回列表重新打开。')}/>:<p role="status">{error||'正在准备视频…'}</p>}
    {error&&<p role="alert">{error}</p>}</section>;
}

function Manager({session}:{session:Session}){
  const [data,setData]=useState<{items:Scene[];ips:{id:string;name:string}[]}>({items:[],ips:[]}),[error,setError]=useState(''),[working,setWorking]=useState<string|null>(null);
  const [refresh,setRefresh]=useState(0),[offset,setOffset]=useState(0);
  useEffect(()=>{const abort=new AbortController();
    request<typeof data>(`/admin/v1/life-scenes?offset=${offset}`,'GET',undefined,abort.signal).then(setData).catch(e=>{if(!abort.signal.aborted)setError(e.message);});
    return()=>abort.abort();},[refresh,offset]);
  async function change(scene:Scene,action:'publish'|'archive'){
    if(working)return;setWorking(scene.id);setError('');
    try{await request(`/admin/v1/life-scenes/${scene.id}/${action}`,'POST',{expected_version:scene.version});setRefresh(n=>n+1);}
    catch(e){setError(e instanceof Error?e.message:'操作未完成');}finally{setWorking(null);}
  }
  return <main>
    <div className="page-title"><div><h1>把日常放进小厨房</h1><p className="muted">按用户所在时区，呈现当下的生活画面。</p></div><button onClick={()=>{setError('');setRefresh(n=>n+1);}}>刷新列表</button></div>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="workspace">
      {session.roles.includes('content_ops')&&<VideoUpload ips={data.ips} onDone={()=>{setOffset(0);setRefresh(n=>n+1);}}/>}
      <section className="scene-list"><h2>生活片段</h2><p className="muted">上传通过后，由另一位审核人发布。同一 IP、同一时段只展示一条。</p>
        {data.items.length===0?<div className="empty"><h3>还没有生活片段</h3><p>上传第一段画面后，会出现在这里。</p></div>:<div className="table-wrap"><table><thead><tr><th>场景 / 时段</th><th>状态</th><th>操作</th></tr></thead><tbody>{data.items.map(scene=><tr key={scene.id}>
          <td><strong>{scene.title}</strong><small>{slots[scene.slot]}</small>{scene.report&&<small>{scene.report.duration_seconds.toFixed(1)} 秒 · {scene.report.width}×{scene.report.height}</small>}</td>
          <td><span className={'status '+scene.status}>{statusName[scene.status]}</span></td><td className="actions">
            {scene.status!=='draft'&&<Link to={`/content/videos/${scene.id}`}>预览</Link>}
            {session.roles.includes('asset_reviewer')&&scene.created_by!==session.id&&['validated','archived'].includes(scene.status)&&<button disabled={!!working} onClick={()=>change(scene,'publish')}>审核并发布</button>}
            {session.roles.includes('asset_reviewer')&&scene.status==='published'&&<button disabled={!!working} onClick={()=>change(scene,'archive')}>下架</button>}
          </td></tr>)}</tbody></table></div>}
        <div className="pagination"><button disabled={offset===0} onClick={()=>setOffset(n=>Math.max(0,n-100))}>上一页</button><button disabled={data.items.length<100} onClick={()=>setOffset(n=>n+100)}>下一页</button></div>
      </section>
    </div>
  </main>;
}

function App(){
  const [session,setSession]=useState<Session|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);const navigate=useNavigate();
  useEffect(()=>{const clear=()=>{setSession(null);setError('登录状态已过期，请重新登录。');};window.addEventListener('session-expired',clear);return()=>window.removeEventListener('session-expired',clear);},[]);
  async function login(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError('');const form=e.currentTarget;
    try{setAccessToken(String(new FormData(form).get('token')).trim());const user=await request<Session>('/admin/v1/session');setSession(user);form.reset();}
    catch(e){setAccessToken(undefined);setError(e instanceof Error?e.message:'登录失败');}finally{setBusy(false);}
  }
  async function logout(){setBusy(true);try{await request('/auth/logout','POST',{});}catch{setError('本机已退出；会话撤销未确认。');}finally{setAccessToken(undefined);setSession(null);setBusy(false);navigate('/content',{replace:true});}}
  return <><header><Link to="/content" className="brand">OTTOVO</Link><span>生活场景管理</span>{session&&<button className="logout" disabled={busy} onClick={logout}>退出登录</button>}</header>
    {!session?<main className="login"><h1>进入小厨房后台</h1><p className="muted">使用已有的管理员访问令牌。本评审版尚未接入正式管理员登录。</p>
      <form onSubmit={login}><label>访问令牌<input name="token" type="password" autoComplete="off" required maxLength={256}/></label><button className="primary" disabled={busy}>{busy?'正在核对…':'进入后台'}</button></form>{error&&<p role="alert">{error}</p>}</main>:
      <Routes><Route path="/content" element={<Manager session={session}/>}/><Route path="/content/videos/:id" element={<Preview/>}/><Route path="*" element={<Navigate to="/content" replace/>}/></Routes>}
  </>;
}
createRoot(document.getElementById('root')!).render(<BrowserRouter><App/></BrowserRouter>);
