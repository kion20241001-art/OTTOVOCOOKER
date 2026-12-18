import { useState } from "react";
import { cn } from "./utils/cn";

const dl = (f: string) => `./downloads/${f}`;

type Sev = "阻断上线" | "高" | "中" | "低" | "信息";
type Status = "已复现·已修复" | "已确认" | "推断(未复现)";

const findings: { n: number; sev: Sev; status: Status; title: string; detail: string }[] = [
  {
    n: 1, sev: "中", status: "已复现·已修复",
    title: "匿名请求可触发 500",
    detail:
      "GET /life-scenes/{id}/video?...&signature=é 返回 500 并写错误日志。compare_digest 对含非 ASCII 的 str 抛 TypeError。共 4 处：scenes.py:141、media_service.py:47/102、services.py:152。已统一改为 safe_equal，新增 11 项回归测试。",
  },
  {
    n: 2, sev: "高", status: "推断(未复现)",
    title: "放在 TLS 代理后面时，生产模式会 403 或限流失效",
    detail:
      "生产模式靠 req.url.scheme 强制 HTTPS，限流靠 req.client.host，但 uvicorn 没配 --forwarded-allow-ips（默认只信任 127.0.0.1）。代理在别的容器/SLB 时：所有请求被判为 http → 403；绕过后全体用户共用一个 IP 桶（20 次/分钟）。依据是读代码和 uvicorn 默认值，没有用真实代理复现。",
  },
  {
    n: 3, sev: "中", status: "已确认",
    title: "APP_ENV 默认 development（失败即放行）",
    detail:
      "init_env.py 与 compose 都不写 APP_ENV。漏配时会暴露 /docs、/openapi.json 并关闭 HTTPS 强制。建议默认 production。未改，因为会改变本地启动流程，需你决定。",
  },
  {
    n: 4, sev: "阻断上线", status: "已确认",
    title: "没有可用的生产登录",
    detail:
      "/auth/sms、/auth/login 恒返回 503，只有开发登录。小程序需要新增微信登录：服务端用 AppSecret 调 code2Session（AppSecret 绝不能进小程序）、加迁移与账号绑定策略。未实现。",
  },
  {
    n: 5, sev: "中", status: "已确认",
    title: "刷新令牌重复使用会吊销整个会话族",
    detail:
      "客户端并发 401 时各自刷新，会把用户踢下线。小程序已做 single-flight 并有测试；Flutter 端根本没有刷新逻辑。",
  },
  {
    n: 6, sev: "低", status: "已确认",
    title: "SecureSession / DraftStore 是死代码",
    detail:
      "全仓库零引用。README 与安全审查里描述的“加密草稿/安全存储”实际没有接入任何页面。",
  },
  { n: 7, sev: "低", status: "已确认", title: "限流表不清理", detail: "rate_limit_buckets 没有清理任务，每个出现过的 IP 摘要一行，只增不减。" },
  { n: 8, sev: "低", status: "已确认", title: "/config 公开全部功能开关", detail: "/health 暴露构建号，可用来探测未开放功能。" },
  { n: 9, sev: "低", status: "推断(未复现)", title: "JSON POST 无整体体积上限", detail: "MealCreate.expected_quantities 为 list[dict]，内部不限大小。" },
  { n: 10, sev: "信息", status: "已确认", title: "商品 store_url 无 scheme 校验", detail: "目前客户端不渲染；以后若打开链接，需校验 https + 白名单。小程序也无法直接打开外链。" },
  { n: 11, sev: "信息", status: "已确认", title: "正常入口无法进入 AR", detail: "目录 SQL 中 ar_ready 写死 false，“试摆”永远提示暂不可用，与文档一致。只有样例入口能进 AR。" },
  { n: 12, sev: "信息", status: "已确认", title: "AR 清单接口没有小程序平台", detail: "/styles/{id}/ar-manifest 只接受 android|ios。可暂用 android（GLB）。" },
];

const sevStyle: Record<Sev, string> = {
  阻断上线: "bg-red-600 text-white",
  高: "bg-orange-500 text-white",
  中: "bg-amber-300 text-amber-950",
  低: "bg-sky-100 text-sky-900",
  信息: "bg-stone-200 text-stone-700",
};

const runs: { label: string; value: string; note: string; ok: boolean }[] = [
  { label: "后端 pytest", value: "50 → 61 通过", note: "真实 PostgreSQL + ffmpeg 7.0；原 50 项与 README 一致，新增 11 项", ok: true },
  { label: "小程序测试", value: "31 通过", note: "校验/接口/轮询/放置策略 + 页面生命周期冒烟；关键防线做过变异验证", ok: true },
  { label: "小程序静态检查", value: "78 文件通过", note: "主包 288KB、AR 分包 575KB（上限均 2048KB）", ok: true },
  { label: "管理后台构建", value: "通过", note: "其测试需要 Node 24，本环境 Node 20，未运行", ok: true },
  { label: "Flutter 测试/构建", value: "未运行", note: "环境没有 Flutter SDK，沿用 README 记录，未独立验证", ok: false },
  { label: "微信开发者工具 / 真机", value: "未运行", note: "xr-frame、video、自定义 tabBar 都需要你在真机验证", ok: false },
];

const mapping: [string, string, string][] = [
  ["Flutter 页面 / Widget", "WXML + WXSS + JS 页面与组件", "全部重写，无构建步骤"],
  ["http 包", "wx.request（utils/api.js）", "强制 https、内部路径校验、401 single-flight 刷新"],
  ["video_player", "<video>（scene-player 组件）", "静音循环、声音开关、失败重试、≥240s 换源"],
  ["底部五入口 + NFC 操作", "custom-tab-bar", "中间按钮用 navigateTo，返回回到来源页"],
  ["ARCore / ARKit 原生视图", "xr-frame 平面识别（packageAR）", "重写；比例恒为 1、需跟踪中才可放置"],
  ["flutter_secure_storage", "wx.setStorageSync", "无硬件加密，是平台限制"],
  ["2.2MB 的海报 PNG、2.2MB 的 zhazha.glb", "海报转 JPEG(227KB)；pot.glb 入 AR 分包，zhazha.glb 走 CDN", "单包上限 2MB，原样放不进代码包"],
];

const todo = [
  "实现微信登录（后端 /auth/wechat + 迁移），否则小程序只能当游客浏览。",
  "把 config.js 的 API_BASE_URL 换成真实域名，并在小程序后台配置 request / downloadFile 合法域名。",
  "上传 zhazha.glb 到 HTTPS CDN，填入 ZHAZHA_GLB_URL；否则 AR 页面会禁用该样例。",
  "在 MP 后台填写《用户隐私保护指引》（相机）。",
  "决定是否采纳审查项 #2、#3，并在部署环境用真实代理复测。",
  "在微信开发者工具和真机上验证 xr-frame 放置、视频播放、tabBar 留白。",
];

const arDiff = [
  "平面命中取“画面中央”，而不是点选任意位置。",
  "没有逐帧刚体矩阵校验（xr-frame 不暴露），改为每 30 帧校验并强制复位 scale。",
  "锅盖玻璃用到 KHR_materials_transmission，xr-frame 不支持时按不透明渲染。",
  "喳喳模型走 CDN，没有原生版的 SHA-256 校验。",
];

function Pill({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", className)}>{children}</span>;
}

export default function App() {
  const [filter, setFilter] = useState<Sev | "全部">("全部");
  const [open, setOpen] = useState<number | null>(1);
  const shown = findings.filter((f) => filter === "全部" || f.sev === filter);

  return (
    <div className="min-h-screen bg-[#f2f7f2] text-[#203d36]">
      <header className="border-b border-[#203d36]/10 bg-white">
        <div className="mx-auto max-w-5xl px-5 py-8">
          <p className="text-sm font-semibold tracking-widest text-[#b6411c]">OTTOVOCOOKER V0.3</p>
          <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">微信小程序转换与代码审查</h1>
          <p className="mt-3 max-w-2xl leading-relaxed text-[#5b7067]">
            已把 Flutter 客户端转换为原生微信小程序，并对后端、客户端、管理后台做了审查。后端和管理后台不变，小程序调用同一套 API。
            下面分开列出<strong>实际运行过的</strong>和<strong>没能验证的</strong>内容。
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a className="rounded-2xl bg-[#b6411c] px-5 py-3 font-bold text-white hover:opacity-90" href={dl("ottovo-miniapp.zip")} download>
              下载小程序工程 (.zip)
            </a>
            <a className="rounded-2xl border border-[#203d36] px-5 py-3 font-semibold hover:bg-[#203d36]/5" href={dl("AUDIT_REPORT.md")} download>
              审查报告 (.md)
            </a>
            <a className="rounded-2xl border border-[#203d36] px-5 py-3 font-semibold hover:bg-[#203d36]/5" href={dl("backend-fixes.patch")} download>
              后端补丁 (.patch)
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-12 px-5 py-10">
        <section aria-labelledby="runs">
          <h2 id="runs" className="text-2xl font-bold">验证情况</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {runs.map((r) => (
              <div key={r.label} className={cn("rounded-2xl border p-4", r.ok ? "border-emerald-200 bg-white" : "border-dashed border-[#b6411c]/50 bg-[#fff6f0]")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-[#5b7067]">{r.label}</span>
                  <span className={cn("text-xs font-bold", r.ok ? "text-emerald-700" : "text-[#b6411c]")}>{r.ok ? "已运行" : "未验证"}</span>
                </div>
                <p className="mt-1 text-xl font-bold">{r.value}</p>
                <p className="mt-1 text-sm leading-relaxed text-[#5b7067]">{r.note}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="findings">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="findings" className="text-2xl font-bold">审查发现（{findings.length} 项）</h2>
              <p className="mt-1 text-sm text-[#5b7067]">无法证明“没有漏洞”，这些是读代码和实际运行得到的结论。</p>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="按严重度筛选">
              {(["全部", "阻断上线", "高", "中", "低", "信息"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setFilter(s)}
                  aria-pressed={filter === s}
                  className={cn("rounded-full border px-3 py-1 text-sm", filter === s ? "border-[#203d36] bg-[#203d36] text-white" : "border-[#203d36]/30 bg-white hover:bg-[#203d36]/5")}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <ul className="mt-4 divide-y divide-[#203d36]/10 overflow-hidden rounded-2xl border border-[#203d36]/10 bg-white">
            {shown.map((f) => (
              <li key={f.n}>
                <button
                  className="flex w-full items-start gap-3 px-4 py-4 text-left hover:bg-[#f2f7f2]"
                  onClick={() => setOpen(open === f.n ? null : f.n)}
                  aria-expanded={open === f.n}
                >
                  <span className="mt-0.5 w-6 shrink-0 text-sm font-bold text-[#5b7067]">#{f.n}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <Pill className={sevStyle[f.sev]}>{f.sev}</Pill>
                      <Pill className={f.status === "已复现·已修复" ? "bg-emerald-100 text-emerald-900" : f.status === "已确认" ? "bg-stone-100 text-stone-700" : "bg-violet-100 text-violet-900"}>{f.status}</Pill>
                      <span className="font-semibold">{f.title}</span>
                    </span>
                    {open === f.n && <span className="mt-2 block leading-relaxed text-[#3c5a50]">{f.detail}</span>}
                  </span>
                  <span className="mt-0.5 text-[#5b7067]" aria-hidden>{open === f.n ? "−" : "+"}</span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-8 text-center text-[#5b7067]">该严重度下没有发现</li>}
          </ul>
        </section>

        <section aria-labelledby="map">
          <h2 id="map" className="text-2xl font-bold">转换对照</h2>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-[#203d36]/10 bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-[#203d36] text-white">
                <tr><th className="px-4 py-3">原 Flutter</th><th className="px-4 py-3">小程序</th><th className="px-4 py-3">说明</th></tr>
              </thead>
              <tbody className="divide-y divide-[#203d36]/10">
                {mapping.map(([a, b, c]) => (
                  <tr key={a}><td className="px-4 py-3 font-medium">{a}</td><td className="px-4 py-3">{b}</td><td className="px-4 py-3 text-[#5b7067]">{c}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid gap-8 md:grid-cols-2">
          <section aria-labelledby="ar">
            <h2 id="ar" className="text-2xl font-bold">AR 与原版的差异</h2>
            <p className="mt-2 text-sm text-[#5b7067]">原生 AR 代码不能搬进小程序，已用 xr-frame 重写。保留：比例恒为 1、必须跟踪中才能放置、高度补偿 0–200mm、勾选确认、退出即释放相机。</p>
            <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed">
              {arDiff.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </section>
          <section aria-labelledby="todo">
            <h2 id="todo" className="text-2xl font-bold">上线前必须完成</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed">
              {todo.map((t) => <li key={t}>{t}</li>)}
            </ol>
          </section>
        </div>

        <section aria-labelledby="start" className="rounded-2xl bg-[#203d36] p-6 text-white">
          <h2 id="start" className="text-xl font-bold">怎么运行</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 leading-relaxed text-white/90">
            <li>解压 zip，用微信开发者工具导入 <code className="rounded bg-white/10 px-1.5">miniapp/</code> 目录（填你自己的 AppID）。</li>
            <li>修改 <code className="rounded bg-white/10 px-1.5">config.js</code> 里的 API_BASE_URL，并配置合法域名。</li>
            <li>自测：<code className="rounded bg-white/10 px-1.5">node tests/static-check.js</code> 与 <code className="rounded bg-white/10 px-1.5">node --test tests/</code>。</li>
            <li>后端补丁：<code className="rounded bg-white/10 px-1.5">git apply backend-fixes.patch</code>。</li>
          </ol>
        </section>
      </main>

      <footer className="border-t border-[#203d36]/10 py-6 text-center text-sm text-[#5b7067]">
        源码仓库的改动没有推送到 GitHub（没有写权限），请下载后自行合并。
      </footer>
    </div>
  );
}
