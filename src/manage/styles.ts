export const managementCss = `
:root{--surface:#fff;--canvas:#fafaf9;--line:#e4e7eb;--muted:#65717d;--accent:var(--deep);--accent-bg:#edf3f7}
body{background:var(--canvas);color:var(--ink);font-size:14px}
.manage-shell{max-width:1160px;margin:auto;padding:0 32px 64px}
.manage-top{height:76px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.manage-brand{display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:650;font-size:19px}
.manage-brand svg{width:36px;height:36px;display:block}.manage-brand small{font-size:12px;color:var(--muted);font-weight:400;margin-left:6px}
.manage-nav{display:flex;align-items:center;gap:8px;overflow-x:auto;white-space:nowrap}
.manage-nav a{padding:10px 15px;border-radius:9px;text-decoration:none;color:var(--muted);font-weight:500}.manage-nav a:hover{color:var(--accent)}
.manage-nav a[aria-current="page"]{color:var(--accent);background:var(--accent-bg)}
.workspace{max-width:920px;margin:auto}.manage-hero{padding:38px 0 22px}
.eyebrow{font-size:11px;letter-spacing:.12em;color:var(--muted);opacity:1}
.manage-hero h1{font:600 clamp(30px,4.8vw,44px)/1.2 "Songti SC",STSong,serif;margin:10px 0 8px}
.manage-hero p,.section-head p{margin:0;color:var(--muted);line-height:1.65}
.summary{display:flex;gap:20px;flex-wrap:wrap;padding:0 0 22px;color:var(--muted);font-size:13px}.summary strong{color:var(--ink);font-size:17px;margin-right:4px}
.manage-section{margin:8px 0 28px;scroll-margin-top:20px}.section-head{margin-bottom:14px;display:flex;justify-content:space-between;align-items:baseline;gap:12px}.section-head h2{font-size:19px;margin:0;font-weight:600}.section-head p{font-size:12px}
.source-list,.settings-list{display:grid;gap:28px}
.source-card{padding:4px 0 12px}
.source-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.source-title{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.source-title h3{font-size:16px;font-weight:600;margin:0}
.source-url{display:block;margin-top:6px;color:var(--muted);font-size:12px;overflow-wrap:anywhere;text-decoration:none}.source-url:hover{text-decoration:underline}
.badge{font-size:11px;white-space:nowrap;color:var(--muted)}.badge.good{color:#28764f}.badge.bad{color:#a2473f}
.effective{margin-top:12px;color:var(--muted);font-size:13px}.effective strong{font-weight:600;color:var(--ink)}
.inline-form{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 0}.inline-form label{font-size:12px;color:var(--muted)}
.inline-form input[type=number]{width:70px;border:1px solid var(--line);padding:8px;border-radius:8px;background:var(--surface);color:inherit;font:inherit}
button,.ghost-btn{font:inherit;font-size:13px;min-height:36px;padding:7px 13px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:inherit;cursor:pointer;text-decoration:none}
button.primary{background:var(--accent);border-color:var(--accent);color:white}.inline-form .secondary{color:var(--muted);background:transparent;border-color:transparent}button:disabled{opacity:.5;cursor:not-allowed}
.manage-actions{display:flex;align-items:center;gap:8px}.manage-actions form{margin:0}

.level-head{display:flex;justify-content:space-between;gap:12px;font-size:13px}.level-head span{color:var(--muted)}
.source-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:10px}.meta span{display:block;font-size:11px;color:var(--muted)}.meta strong{display:block;font-size:12px;font-weight:500;margin-top:4px;overflow-wrap:anywhere}
.notice{padding:12px 16px;background:var(--accent-bg);border-radius:9px;margin-bottom:16px;font-size:13px}
.setting{padding:4px 0 12px;display:flex;justify-content:space-between;gap:14px;align-items:center}.setting strong{font-weight:550}.setting p{margin:4px 0 0;color:var(--muted);font-size:12px;line-height:1.55}.setting code{overflow-wrap:anywhere;text-align:right;font-size:12px}
.interests{display:flex;gap:8px;flex-wrap:wrap}.interest{background:var(--accent-bg);border-radius:8px;padding:6px 12px;font-size:13px}.interest small{margin-left:6px;color:var(--muted)}
.empty{padding:20px 0;color:var(--muted);font-size:13px}.manage-foot{color:var(--muted);font-size:12px;line-height:1.6;margin-top:36px}
.source-actions{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px}.source-actions .ghost-btn{display:inline-flex;align-items:center;padding:0;min-height:40px;border:0;background:none;color:var(--muted)}.source-actions .action-primary{color:var(--accent);font-weight:600}.source-actions .ghost-btn:hover{text-decoration:underline}.manage-actions .ghost-btn,.manage-actions button,.modal-footer .ghost-btn{border:0;background:none;color:var(--muted)}
.modal-backdrop{position:fixed;inset:0;background:rgba(17,27,37,.42);z-index:100;display:flex;align-items:center;justify-content:center;padding:20px;overscroll-behavior:contain}
.management-modal[open]{position:relative;margin:0;inset:auto;width:min(100%,520px);max-height:calc(100dvh - 40px);overflow:auto;padding:0;border:0;border-radius:18px;background:var(--surface);color:var(--ink);box-shadow:0 24px 80px rgba(0,0,0,.2)}
.modal-header{padding:24px 22px 8px;display:flex;justify-content:space-between;gap:14px;align-items:flex-start}.modal-header h2{margin:0;font-size:19px}.modal-header p{margin:6px 0 0;color:var(--muted);font-size:13px;overflow-wrap:anywhere}
.modal-close{display:grid;place-items:center;flex:0 0 36px;height:36px;border-radius:8px;color:var(--muted);text-decoration:none;font-size:24px;line-height:1}.modal-close:hover{background:var(--canvas)}
.modal-body{padding:18px 22px}.modal-description{color:var(--muted);font-size:13px;line-height:1.6;margin:0 0 14px}.modal-section{padding:8px 0}.modal-section+.modal-section{margin-top:20px}
.modal-footer{display:flex;justify-content:flex-end;padding:8px 22px 20px}.modal-footer a{text-align:center}.modal-backdrop .source-meta{grid-template-columns:1fr 1fr}
body:has(.modal-backdrop){overflow:hidden}
@media(max-width:600px){.modal-backdrop{padding:12px;align-items:center}.management-modal[open]{max-height:calc(100dvh - 24px)}.modal-header,.modal-body,.modal-footer{padding-left:16px;padding-right:16px}}
@media(prefers-color-scheme:dark){:root{--surface:#1c242e;--canvas:#141b23;--line:#34404b;--muted:#a7b4c0;--accent:#a8c7df;--accent-bg:#233344;--ink:#f2f4f6}body{background:var(--canvas);color:var(--ink)}button.primary{color:#172331}.badge.good{color:#8fd0ac}.badge.bad{color:#f4a59d}}
@media(max-width:600px){.manage-shell{padding:0 16px 40px}.manage-top{height:64px}.manage-brand small{display:none}.manage-nav{gap:4px}.manage-nav a{padding:9px 12px}.manage-hero{padding:26px 0 16px}.section-head{display:block}.section-head p{margin-top:5px}.source-card,.setting{padding:4px 0 10px}.source-list,.settings-list{gap:22px}.source-meta{grid-template-columns:1fr 1fr}.source-head{flex-wrap:wrap}.manage-section{margin:24px 0}.summary{gap:14px;padding-bottom:8px}.manage-actions button,.ghost-btn{padding:7px 10px}.setting{align-items:flex-start}}
`;
