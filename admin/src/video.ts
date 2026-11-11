export const slots=['00:00–07:00 深夜休息','07:00–10:00 早安厨房','10:00–12:00 午前准备','12:00–14:00 午间开饭','14:00–18:00 午后日常','18:00–20:00 晚饭时间','20:00–22:00 晚间收拾','22:00–24:00 睡前陪伴'];
export type Scene={id:string;ip_id:string|null;slot:number;title:string;caption:string;moments:{minute:number;text:string}[];status:'draft'|'validated'|'published'|'archived';created_by:string;version:number;report:null|{duration_seconds:number;width:number;height:number;has_audio:boolean}};
export const statusName={draft:'待上传',validated:'待审核',published:'已发布',archived:'已下架'};
export function parseMoments(text:string,slot:number){
  const bounds=[0,420,600,720,840,1080,1200,1320,1440];
  const items=text.trim()?text.trim().split('\n').map(line=>{
    const match=/^(\d{2}):(\d{2})\s+(.{1,100})$/.exec(line.trim());
    if(!match||+match[1]>23||+match[2]>59) throw new Error('时刻短句请按“18:00 锅里咕嘟咕嘟”填写');
    return {minute:+match[1]*60 + +match[2],text:match[3]};
  }):[];
  if(items.length>3||items.some((m,i)=>m.minute<bounds[slot]||m.minute>=bounds[slot+1]||(i>0&&m.minute<=items[i-1].minute))) throw new Error('最多填写三条，时间递增且属于所选生活时段');
  return items;
}
export function safeMediaPath(path:string){
  if(!/^\/life-scenes\/[a-f0-9-]{36}\/(video|poster)\?/.test(path)||path.includes('\\')) throw new Error('视频地址无效');
  return path;
}
