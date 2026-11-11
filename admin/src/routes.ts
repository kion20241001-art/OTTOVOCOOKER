export type Role='admin'|'product_ops'|'asset_maker'|'asset_reviewer'|'content_ops'|'support'|'auditor';
export const routes=[
  {path:'/products',roles:['product_ops'],module:'Products'},
  {path:'/assets/upload',roles:['asset_maker'],module:'AssetUpload'},
  {path:'/assets/review',roles:['asset_reviewer'],module:'AssetReview'},
  {path:'/releases',roles:['product_ops'],module:'Releases'},
  {path:'/content',roles:['content_ops','asset_reviewer','auditor'],module:'Content'},
  {path:'/support',roles:['support'],module:'Support'},
  {path:'/tasks',roles:['admin','auditor'],module:'ManualTasks'},
] as const;
export function allowedRoutes(roles:readonly Role[]) {
  return routes.filter(route=>route.roles.some(role=>roles.includes(role)));
}
// The API independently checks roles; route visibility is never authorization.
