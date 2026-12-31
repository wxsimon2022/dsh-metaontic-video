export const STYLE = `
.mov-workbench .mov-ws-flow{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(110px,100%),1fr));gap:8px;margin:14px 0}
.mov-workbench .mov-ws-flow button.mov-wb-button{color:var(--wb-text);display:grid;gap:4px;height:auto;padding:10px 6px;white-space:normal;overflow-wrap:anywhere}
.mov-workbench .mov-ws-flow button[aria-current=step]{border-color:var(--wb-primary);font-weight:600}
.mov-workbench .mov-ws-flow small{color:var(--wb-muted)}
.mov-workbench .mov-ws-flow :is([data-state=failed],[data-state=stale]) small{color:var(--wb-error)}
.mov-workbench .mov-ws-costs{margin:14px 0;padding:12px;border:1px solid var(--wb-line);border-radius:10px}
.mov-workbench .mov-ws-costs summary{cursor:pointer}
.mov-workbench .mov-wb-content details p{white-space:pre-wrap;overflow-wrap:anywhere;max-height:15em;overflow:auto}
@container(max-width:540px){.mov-workbench .mov-wb-center-head{flex-wrap:wrap}.mov-workbench .mov-wb-center-head h2{flex:1 0 100%}}
.mov-workbench{height:100%;min-height:0;overflow:auto;padding:var(--wb-content-padding);container-type:inline-size;background:var(--wb-bg);scrollbar-gutter:stable}
.mov-workbench[data-workbench-mode=sidebar]{height:auto;min-height:100%;overflow:visible}
.mov-wb-actions,.mov-wb-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.mov-wb-meta{color:var(--wb-muted);font-size:12px;margin:6px 0}
.mov-wb-content h3,.mov-wb-cardhead h3{font-size:15px;font-weight:600;line-height:1.4;margin:0}
.mov-wb-content p{margin:8px 0 12px}
.mov-wb-content>section{padding:0;border:0;border-radius:0;background:transparent;box-shadow:none}
.mov-wb-content>section+section{margin-top:20px;padding-top:20px;border-top:var(--wb-border-width) solid var(--wb-line)}
.mov-wb-cardhead{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:8px}
.mov-wb-doc{max-width:72ch;line-height:1.65;overflow-wrap:anywhere}
.mov-wb-doc>:first-child{margin-top:0}.mov-wb-doc>:last-child{margin-bottom:0}
.mov-wb-doc :is(h1,h2,h3,h4,h5,h6){font-weight:600;line-height:1.35;margin:18px 0 7px}
.mov-wb-doc h1,.mov-wb-doc h2{font-size:20px}.mov-wb-doc h3{font-size:16px}.mov-wb-doc h4{font-size:15px}
.mov-wb-doc h5,.mov-wb-doc h6{font-size:14px}
.mov-wb-doc p{margin:0 0 12px}.mov-wb-doc ul,.mov-wb-doc ol{margin:6px 0 14px;padding-left:22px}
.mov-wb-doc li{margin:4px 0}.mov-wb-doc li>p{margin:0}
.mov-wb-doc blockquote{margin:10px 0 14px;padding:8px 12px;border-left:2px solid var(--wb-line-strong);border-radius:0;background:var(--wb-hover);color:var(--wb-muted)}
.mov-wb-doc code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em;padding:1px 5px;border-radius:5px;background:var(--wb-hover)}
.mov-wb-doc pre{margin:10px 0 14px;padding:12px 14px;border-radius:6px;background:var(--wb-hover);overflow:auto;white-space:pre}
.mov-wb-doc pre code{padding:0;background:transparent;white-space:pre}
.mov-wb-doc a{color:var(--wb-accent);text-decoration:underline;text-underline-offset:2px}
.mov-wb-doc hr{margin:16px 0;border:0;border-top:var(--wb-border-width) solid var(--wb-line)}
.mov-wb-doc img{display:block;max-width:100%;max-height:360px;object-fit:contain;margin:10px 0;border-radius:6px}
.mov-wb-doc table{width:100%;margin:10px 0 16px;border-collapse:collapse;font-size:13px}
.mov-wb-doc th,.mov-wb-doc td{padding:7px 9px;text-align:left;vertical-align:top;border-bottom:var(--wb-border-width) solid var(--wb-line);overflow-wrap:anywhere}
.mov-wb-doc th{background:var(--wb-hover);font-weight:600}
.mov-wb-tablewrap{overflow-x:auto}
.mov-wb-rowlist{list-style:none;margin:4px 0 12px;padding:0}
.mov-wb-rowlist li{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:40px;padding:5px 0;border-bottom:var(--wb-border-width) solid var(--wb-line)}
.mov-wb-rowlist li span{min-width:0;overflow-wrap:anywhere}.mov-wb-rowlist small{font-size:12px;color:var(--wb-muted)}
.mov-wb-revise{display:grid;gap:8px;max-width:76ch}
.mov-wb-revise label{font-size:13px;font-weight:600}
.mov-wb-revise textarea{min-height:78px;resize:vertical;width:100%;padding:8px 10px;border:var(--wb-border-width) solid var(--wb-line);border-radius:6px;color:var(--wb-text);background:var(--wb-bg);outline:none}
.mov-wb-revise textarea:focus{border-color:var(--wb-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--wb-accent) 14%,transparent)}
.mov-wb-revise .mov-wb-button{justify-self:start}
.mov-wb-feedback{display:grid;gap:8px;max-width:76ch;margin-top:16px;padding:14px;border:var(--wb-border-width) solid var(--wb-line);border-radius:8px;background:var(--wb-surface)}
.mov-wb-feedback h3{margin:0}
.mov-wb-feedback label{display:grid;gap:5px;font-size:13px;font-weight:600}
.mov-wb-feedback select,.mov-wb-feedback textarea{width:100%;padding:8px 10px;border:var(--wb-border-width) solid var(--wb-line);border-radius:6px;color:var(--wb-text);background:var(--wb-bg);font:inherit}
.mov-wb-feedback textarea{min-height:68px;resize:vertical}
.mov-wb-feedback .mov-wb-button{justify-self:start}
.mov-wb-storyboard img{display:block;width:auto;max-width:100%;max-height:360px;object-fit:contain;border:0;border-radius:6px;margin:8px 0}
.mov-wb-shot-list{list-style:none;padding:0;margin:4px 0 12px}
.mov-wb-shot{display:grid;grid-template-columns:minmax(74px,128px) minmax(0,1fr);gap:12px;padding:10px 0;border-bottom:var(--wb-border-width) solid var(--wb-line);font-size:14px;overflow-wrap:anywhere}
.mov-wb-shot-media{aspect-ratio:16/9;display:grid;place-items:center;overflow:hidden;border:0;border-radius:6px;background:var(--wb-hover);color:var(--wb-muted)}
.mov-wb-shot-media img{width:100%;height:100%;max-height:none;object-fit:cover;margin:0;border:0}
.mov-wb-shot-prompt{margin-top:8px;background:var(--wb-hover);padding:8px 10px;border-left:2px solid var(--wb-line-strong);border-radius:0;white-space:pre-wrap}
.mov-wb-studio-layout{position:relative;display:grid;grid-template-columns:var(--wb-project-width) minmax(0,1fr);min-height:0;height:100%;overflow:hidden}
.mov-wb-studio-layout[data-inspector=on]{grid-template-columns:var(--wb-project-width) minmax(0,1fr) var(--wb-inspector-width)}
.mov-workbench[data-workbench-mode=sidebar]{height:100%;padding:0;overflow:hidden}
.mov-wb-project-rail,.mov-wb-center,.mov-wb-inspector{min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain}
.mov-wb-project-rail{background:var(--wb-sidebar);padding:16px 8px;border-right:var(--wb-border-width) solid var(--wb-line)}
.mov-wb-project-caption strong,.mov-wb-project-caption small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mov-wb-project-caption strong,.mov-wb-inspector-head h3{font-size:14px;font-weight:600;margin:0}
.mov-wb-project-caption small{margin-top:4px;font-size:12px;color:var(--wb-muted)}
.mov-wb-project-nav{display:grid;gap:2px;margin-top:12px}
.mov-wb-project-nav button{height:var(--wb-nav-height);display:grid;grid-template-columns:16px minmax(0,1fr) auto;align-items:center;gap:8px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--wb-text);cursor:pointer;text-align:left;font-size:13px;font-weight:500;transition:background-color var(--wb-motion) ease,color var(--wb-motion) ease}
.mov-wb-project-nav button:hover{background:var(--wb-hover)}
.mov-wb-project-nav button[aria-current=page]{background:var(--wb-active);color:var(--wb-text);font-weight:600;box-shadow:none}
.mov-wb-project-nav button[aria-current=page] .mov-wb-icon,.mov-wb-project-nav button[aria-current=page] .mov-wb-stage-indicator{color:var(--wb-text)}
.mov-wb-project-nav button>span:first-of-type{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mov-wb-stage-indicator{width:6px;height:6px;border-radius:50%;background:var(--wb-accent)}
.mov-wb-project-nav [data-state=done] .mov-wb-icon:last-child{color:var(--wb-success)}
.mov-wb-project-nav [data-state=stale] .mov-wb-stage-indicator{background:var(--wb-warning)}
.mov-wb-project-nav [data-state=failed] .mov-wb-stage-indicator{background:var(--wb-error)}
.mov-wb-project-nav .mov-wb-section-label{margin:10px 0 4px;padding:0 8px;color:var(--wb-faint);font-size:11px;font-weight:500}
.mov-wb-project-nav .mov-wb-section-label[data-group=tools]{border-top:var(--wb-border-width) solid var(--wb-line);padding-top:12px}
.mov-wb-center{padding:20px clamp(16px,2.5cqi,28px) 28px;background:var(--wb-bg)}
.mov-wb-center-head,.mov-wb-inspector-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;margin-bottom:12px}
.mov-wb-center-head h2{font-size:20px;line-height:1.4;font-weight:600;letter-spacing:-.01em;margin:0;overflow-wrap:anywhere}
.mov-wb-model-picker{display:flex;align-items:center;gap:7px;color:var(--wb-muted);font-size:12px;white-space:nowrap}
.mov-wb-model-picker select{max-width:min(300px,32vw);height:30px;padding:0 26px 0 9px;border:1px solid var(--wb-line);border-radius:7px;background:var(--wb-bg);color:var(--wb-text);font:inherit;cursor:pointer}
.mov-wb-model-picker select:disabled{opacity:.65;cursor:wait}
@media(max-width:640px){.mov-wb-model-picker>span{display:none}.mov-wb-model-picker select{max-width:42vw}}
.mov-wb-inspector-toggle.mov-wb-button{padding:0;width:32px;flex:none}
.mov-wb-inspector{padding:16px 14px 24px;border-left:var(--wb-border-width) solid var(--wb-line);background:var(--wb-inspector)}
.mov-wb-inspector-section{margin:0;padding:12px 0;border:0;border-bottom:var(--wb-border-width) solid var(--wb-line);border-radius:0;background:transparent;box-shadow:none}
.mov-wb-inspector-section h4{font-size:13px;font-weight:600;margin:0 0 8px}
.mov-wb-inspector-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0}
.mov-wb-inspector-field{min-width:0}.mov-wb-inspector-field[data-wide]{grid-column:1/-1}
.mov-wb-inspector-field dt{font-size:12px;color:var(--wb-muted);margin-bottom:3px}
.mov-wb-inspector-field dd,.mov-wb-inspector-prompt{overflow-wrap:anywhere;white-space:pre-wrap;margin:0;padding:6px 8px;background:var(--wb-bg);border:var(--wb-border-width) solid var(--wb-line);border-radius:6px;font-size:13px}
.mov-wb-inspector-prompt{max-height:260px;overflow:auto}
.mov-wb-shot-list{display:grid;gap:6px}
.mov-wb-shot-list .mov-wb-shot{display:grid;grid-template-columns:minmax(80px,110px) minmax(0,1fr);gap:10px;padding:10px 0}
.mov-wb-shot-list .mov-wb-shot[data-selected]{grid-template-columns:1fr;border:0;border-radius:6px;padding:0;overflow:hidden;background:var(--wb-surface-secondary);box-shadow:inset 2px 0 0 var(--wb-accent)}
.mov-wb-shot-list .mov-wb-shot[data-selected] .mov-wb-shot-media{width:100%;border:0;border-radius:6px 6px 0 0}
.mov-wb-shot-target{color:inherit;background:transparent;border:0;padding:0;cursor:pointer;text-align:left;min-width:0}
.mov-wb-shot-target:hover .mov-wb-shot-media{background:var(--wb-hover)}
.mov-wb-shot-copy{padding:4px 0}.mov-wb-shot[data-selected] .mov-wb-shot-copy{padding:0 8px 8px}
.mov-wb-context{margin-top:20px;padding:16px 0 0;border:0;border-top:var(--wb-border-width) solid var(--wb-line);border-radius:0;background:transparent;box-shadow:none}
.mov-wb-chat{display:flex;flex-direction:column;gap:12px;min-height:180px;max-height:min(42vh,440px);margin:0 0 16px;padding:12px 0;border-bottom:var(--wb-border-width) solid var(--wb-line)}
.mov-wb-chat-messages{display:flex;flex:1;flex-direction:column;gap:12px;min-height:72px;overflow:auto;overscroll-behavior:contain;padding:0 2px}
.mov-wb-chat-message{max-width:min(92%,820px);align-self:flex-start;color:var(--wb-text)}
.mov-wb-chat-message[data-role=user]{align-self:flex-end;padding:8px 12px;border-radius:12px;background:var(--wb-hover)}
.mov-wb-chat-message>strong{display:block;margin:0 0 4px;color:var(--wb-muted);font-size:11px;font-weight:600}
.mov-wb-chat-message[data-role=user]>strong{text-align:right}
.mov-wb-chat-body{font-size:13px;line-height:1.65;overflow-wrap:anywhere}
.mov-wb-chat-body p{margin:0 0 6px}.mov-wb-chat-body p:last-child{margin-bottom:0}
.mov-wb-chat-composer{display:grid;gap:8px;padding:10px;border:var(--wb-border-width) solid var(--wb-line);border-radius:10px;background:var(--wb-surface)}
.mov-wb-chat-composer:focus-within{border-color:var(--wb-accent)}
.mov-wb-chat-composer textarea{width:100%;min-height:64px;max-height:180px;resize:vertical;border:0;outline:0;background:transparent;color:var(--wb-text);font:inherit;font-size:13px;line-height:1.55}
.mov-wb-chat-composer-footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
.mov-wb-chat-composer-footer small{color:var(--wb-muted);font-size:11px}
@container(max-width:1040px){
 .mov-wb-studio-layout[data-inspector=on]{grid-template-columns:var(--wb-project-width) minmax(0,1fr)}
 .mov-wb-inspector{position:absolute;z-index:2;inset:0 0 0 auto;width:min(320px,100%);border-left-color:var(--wb-line)}
}
@container(max-width:620px){
 .mov-wb-studio-layout,.mov-wb-studio-layout[data-inspector=on]{grid-template-columns:44px minmax(0,1fr)}
 .mov-wb-project-rail{padding:8px 4px}.mov-wb-project-caption,.mov-wb-project-nav .mov-wb-section-label,.mov-wb-project-nav button>span{display:none}
 .mov-wb-project-nav{margin-top:0}.mov-wb-project-nav button{padding:0;display:flex;justify-content:center}
 .mov-wb-project-nav button>.mov-wb-icon:nth-of-type(2){display:none}
}
.mov-wb-state{display:inline-flex;align-items:center;min-height:24px;padding:0 8px;border-radius:4px;background:var(--wb-hover);color:var(--wb-muted);font-size:12px;font-weight:500}
.mov-wb-state[data-phase=complete],.mov-wb-state[data-phase=generated]{color:var(--wb-success)}
.mov-wb-state[data-phase=failed]{color:var(--wb-error)}
.mov-wb-shot p{margin:3px 0 0}
.mov-wb-empty{max-width:560px;padding:40px 0}.mov-wb-empty>.mov-wb-icon{color:var(--wb-muted);margin-bottom:8px}
.mov-wb-empty h3{font-size:15px;font-weight:600;margin:0 0 4px}.mov-wb-empty p{max-width:48ch;margin:0 0 16px}
.mov-wb-footer{margin-top:14px}
`;

