window.__ModuleLoader__.load({
  id:'dsh-agent-teams-local',
  factory(require) {
    const React = require('react')
    const {createElement:h,useEffect,useState,useRef} = React
    const ns = 'local.agentteams', panel = 'local-agent-teams'
    const api = async (action,params={}) => {
      const resp = await fetch('/plugins/dsh-agent-teams-local/api',{method:'POST',
        headers:{'Content-Type':'application/json','X-Dsh-Teams':'1'},body:JSON.stringify({action,...params})})
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok || data.error) throw new Error(data.error || '无法连接团队服务（'+resp.status+'）')
      return data
    }
    function Icon({size=18}) {
      return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round','aria-hidden':true},
        h('circle',{cx:9,cy:8,r:3.5}),h('path',{d:'M2 20v-1a6 6 0 0 1 6-5h2a6 6 0 0 1 6 5v1 M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 4 5'}))
    }
    const style = `
    .at-home{--line:color-mix(in srgb,currentColor 13%,transparent);--muted:color-mix(in srgb,currentColor 65%,transparent);--wash:color-mix(in srgb,currentColor 4%,transparent);--accent:#167866;--pale:color-mix(in srgb,#169c83 10%,transparent);height:100%;width:100%;overflow:auto;font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif;color:inherit;container-type:inline-size}
    .at-home *{box-sizing:border-box}
    .at-wrap{max-width:1090px;margin:auto;padding:36px 5% 40px}
    .at-home h1,.at-home h2,.at-home h3,.at-home p{margin:0}
    .at-home h1{font-size:24px;letter-spacing:-.6px;font-weight:650}
    .at-home h2{font-size:18px;font-weight:640}
    .at-home h3{font-size:15px;font-weight:620}
    .at-home button,.at-home input,.at-home textarea,.at-home select{font:inherit;color:inherit;transition:background .15s;border-radius:9px}
    .at-home button{cursor:pointer;background:none;border:1px solid transparent;padding:6px 11px;white-space:nowrap}
    .at-home button:disabled{opacity:.48;cursor:default}
    .at-home button:hover:not(:disabled),.at-home .at-card:hover{background:var(--wash)}
    .at-home button:focus-visible,.at-home input:focus,.at-home select:focus,.at-home textarea:focus{outline:2px solid #149c84;outline-offset:1px}
    .at-home button.primary{color:white;background:#137964;font-weight:550;padding:7px 16px}
    .at-home button.primary:hover:not(:disabled){background:#0a6655}
    .at-home button.border{border-color:var(--line)}
    .at-home button.danger,.at-home .at-error{color:#d75542}
    .at-home .at-error{background:color-mix(in srgb,#e46647 9%,transparent);padding:10px 14px;border-radius:10px;margin:14px 0;overflow-wrap:anywhere}
    .at-row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
    .at-between{justify-content:space-between}
    .at-fill{flex:1;min-width:0;overflow-wrap:anywhere}
    .at-sub{font-size:12px;color:var(--muted);overflow-wrap:anywhere}
    .at-nav{display:flex;gap:24px;border-bottom:1px solid var(--line);margin:22px 0}
    .at-home .at-nav button{border:0;border-bottom:2px solid transparent;border-radius:0;padding:9px 0;color:var(--muted)}
    .at-home .at-nav button.on{color:inherit;border-color:#149c84;font-weight:650}
    .at-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:16px}
    .at-card,.at-box{border:1px solid var(--line);border-radius:16px;padding:19px;min-width:0;overflow-wrap:anywhere}
    .at-card{display:flex;flex-direction:column;gap:15px}
    .at-avatar{width:40px;height:40px;display:grid;place-items:center;color:var(--accent);background:var(--pale);font-weight:650;border-radius:13px;font-size:17px;flex:none}
    .at-avatar.group{background:color-mix(in srgb,#537ad4 12%,transparent);color:#6083ce}
    .at-home .at-tag{background:var(--wash);font-size:12px;border-radius:6px;padding:2px 7px;overflow-wrap:anywhere}
    .at-home .at-green{background:var(--pale);color:var(--accent)}
    .at-desc{color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;height:44px}
    .at-home .at-empty{text-align:center;padding:56px 12px;border:1px dashed var(--line);border-radius:16px}
    .at-empty .at-avatar{margin:0 auto 15px;width:58px;height:58px;border-radius:20px}
    .at-home .at-empty p{color:var(--muted);margin:8px auto 22px;max-width:350px}
    .at-home input:not([type=checkbox],[type=radio]),.at-home textarea,.at-home select{border:1px solid var(--line);padding:8px 10px;background:transparent;width:100%;min-width:0}
    .at-home select option{background:Canvas;color:CanvasText}
    .at-home textarea{resize:vertical;display:block;min-height:76px}
    .at-home input[type=checkbox],.at-home input[type=radio]{accent-color:#137964;width:16px;height:16px;flex:none}
    .at-home label{display:flex;gap:8px;align-items:center}
    .at-home label.at-field{align-items:stretch;flex-direction:column;gap:6px}
    .at-home .at-form{display:flex;flex-direction:column;gap:18px;margin:18px auto;width:min(100%,690px)}
    .at-split{display:grid;grid-template-columns:1fr 1fr;gap:14px}
    .at-item{padding:12px 0;border-bottom:1px solid var(--line)}
    .at-home .at-log{text-align:left;padding:12px 6px;white-space:normal;display:flex;width:100%;align-items:center;gap:10px;border-bottom:1px solid var(--line);border-radius:0}
    .at-truncate{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .at-home .at-transcript{display:flex;flex-direction:column;gap:16px;padding:24px 0;max-width:850px;margin:auto}
    .at-home .at-speech{padding:14px 17px;border:1px solid var(--line);border-radius:14px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.72}
    .at-home .at-me{background:var(--pale);align-self:flex-end;border:0;max-width:91%}
    .at-home .at-logline{font-size:12px;color:var(--muted);border-left:2px solid #27977f;padding-left:10px;overflow-wrap:anywhere}
    .at-home .at-compose{margin:0 auto;padding:14px;max-width:850px;border:1px solid var(--line);border-radius:16px;box-shadow:0 5px 24px #00000007}
    .at-home .at-compose textarea{border:0;margin-bottom:10px;resize:vertical;outline-offset:0}
    .at-home .at-compose select{width:auto;max-width:100%;font-size:13px}
    .at-home .at-wait{color:var(--accent);background:var(--pale);padding:12px 15px;border-radius:10px}
    .at-home .at-stack{display:flex;flex-direction:column;gap:13px;min-width:0}
    .at-home .at-scroll{max-height:420px;overflow:auto}
    .at-home .at-section{padding:10px 14px;border:1px solid var(--line);border-radius:12px}
    .at-home .at-section summary{cursor:pointer;font-weight:550}
    .at-home .at-section[open] summary{margin-bottom:12px}
    .at-home .at-node{padding:7px 12px;border-left:2px solid #2e9683;background:var(--wash);border-radius:0 8px 8px 0}
    .at-home progress{width:100%;accent-color:#137964;height:8px}
    .at-home .at-nav{overflow:auto;flex-shrink:0}
    .at-home .at-stack button{max-width:100%;overflow:hidden;text-overflow:ellipsis}
    .at-home code{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
    .at-home button.at-choose{padding:3px;display:inline-flex;align-items:center;gap:6px}
    .at-home button.at-choose[aria-pressed=true]{border-color:#159879;background:var(--pale)}
    .at-home .at-room-wrap{height:100%;max-width:1100px;margin:auto;padding:12px 3%;box-sizing:border-box}
    .at-room{height:100%;display:flex;flex-direction:column;gap:10px;min-height:0}
    .at-room>.at-section{max-height:32%;overflow:auto;flex-shrink:0}
    .at-roster{display:flex;align-items:center;gap:10px;overflow:auto;flex:none}
    .at-home .at-stream{flex:1;min-height:110px;display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;gap:18px;padding:18px;background:var(--wash);border-radius:14px}
    .at-home .at-stream>*{flex-shrink:0}
    .at-message{display:flex;gap:10px;align-items:flex-start;min-width:0}
    .at-message.mine{flex-direction:row-reverse}
    .at-body{max-width:min(82%,760px);min-width:0}
    .at-message.mine .at-body{display:flex;flex-direction:column;align-items:flex-end}
    .at-message .at-row{font-size:13px;margin-bottom:5px;gap:6px}
    .at-bubble{position:relative;width:fit-content;max-width:100%;background:light-dark(#fff,#292d32);box-shadow:0 1px 3px #0000000d;border:1px solid var(--line);border-radius:3px 13px 13px;padding:10px 14px;line-height:1.72;white-space:pre-wrap;overflow-wrap:anywhere}
    .mine .at-bubble{border-radius:13px 3px 13px 13px;background:#a9ed96;color:#123821;border-color:#00000006}
    .at-home .at-bubble b{font-weight:600;color:#17604b}
    .at-home .at-room .at-compose{width:100%;max-width:none;padding:10px 14px}
    .at-home .at-room textarea{margin:0;min-height:52px;max-height:20vh}
    .at-entry{position:relative}
    .at-suggest{position:absolute;z-index:5;bottom:calc(100% + 12px);width:min(100%,380px);max-height:35vh;overflow:auto;background:light-dark(#fff,#222629);border:1px solid var(--line);border-radius:12px;padding:8px;box-shadow:0 8px 32px #0002}
    .at-suggest>.at-sub{padding:3px 10px}
    .at-home .at-suggest button{display:flex;align-items:center;width:100%;gap:8px;text-align:left;white-space:normal;overflow-wrap:anywhere}
    .at-home .at-suggest button[aria-selected=true]{background:var(--pale)}
    .at-home .at-suggest button>.at-sub{margin-left:auto}
    .at-home .at-center{align-self:center;text-align:center;color:var(--muted);font-size:12px;max-width:96%;overflow-wrap:anywhere}
    .at-home .at-compose .at-send{background:#0d8b55;color:white;min-width:74px}
    @container(max-width:560px){.at-home .at-stream{padding:10px}.at-room .at-sub.at-tip{display:none}.at-home .at-room-wrap{padding:8px}.at-room{gap:6px}}
    @media(prefers-color-scheme:dark){.at-home{--accent:#55c7b0}}
    @container(max-width:560px){.at-wrap{padding:20px 14px}.at-split{grid-template-columns:1fr}.at-nav{gap:13px}.at-home h1{font-size:21px}.at-card,.at-box{padding:14px}.at-home button{padding:6px 9px}}
    `
    // The workbench is scoped to its DSH panel. Width breakpoints follow the panel, not the window.
    const workStyle = `
    .at7{--ink:#202928;--text:#34403f;--muted:#74807f;--soft:#899391;--line:#e7ebea;--sea:#107a64;--btn:#137d66;--tint:#e4f4ed;--brand:#119476;--ash:#f5f7f6;--nav:250px;--board:352px;--head:73px;--gap:34px;--sans:Inter,"Segoe UI","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;width:100%;height:100%;min-height:0;min-width:0;isolation:isolate;position:relative;container:at-team / inline-size;overflow:hidden;color-scheme:light;background:white;color:var(--ink);font:14px/1.55 var(--sans);-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
    @keyframes at7-wave{0%,100%{transform:scaleY(.65)}50%{transform:scaleY(1.22)}}
    .at7 *{box-sizing:border-box}
    .at7 h1,.at7 h2,.at7 h3,.at7 p,.at7 dl,.at7 dd{margin:0}
    .at7 button,.at7 input,.at7 select,.at7 textarea{font:inherit;color:inherit}
    .at7 button{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:0;border:0;border-radius:8px;background:transparent;cursor:pointer;white-space:nowrap;transition:background .16s,color .16s,box-shadow .16s,transform .16s}
    .at7 button:disabled{cursor:default;opacity:.5}
    .at7 button:focus-visible,.at7 a:focus-visible,.at7 textarea:focus-visible,.at7 select:focus-visible,.at7 input:focus-visible{outline:2px solid #19a98a;outline-offset:3px}
    .at7 input,.at7 textarea,.at7 select{border:0;background:none;outline:0;min-width:0}
    .at7 textarea{resize:none}
    .at7 button:hover:not(:disabled){background-color:#eff3f1}
    .at7 button:active:not(:disabled){transform:scale(.985)}
    .at7 button.plain:hover{background-color:transparent;color:var(--sea)}
    .at7 button:focus:not(:focus-visible){outline:0}
    .at7 [hidden]{display:none!important}
    .at7 svg{display:block;flex:none}
    .at7 .ico{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linejoin:round;stroke-linecap:round;flex-shrink:0}
    .at7 .tiny .ico{width:15px;height:15px}
    .at7 .icoBtn{width:32px;height:32px;flex:none;color:#5d6b68}
    .at7 .icoBtn:hover{color:var(--ink)}
    .at7 .linebtn,.at7 .primary,.at7 .subtle{padding:0 13px;height:35px;font-weight:550;border-radius:9px;font-size:13px}
    .at7 .linebtn{border:1px solid #dfe5e2;background:white;box-shadow:0 1px 2px #22372e04}
    .at7 .primary{background:var(--btn);color:#fff}
    .at7 .primary:hover:not(:disabled){background:#096c57;box-shadow:0 2px 8px #0c78641c}
    .at7 .subtle{color:var(--sea);background:#eaf6f1}
    .at7 .subtle:hover:not(:disabled){background:#dbf0e8}
    .at7 .row{display:flex;align-items:center;gap:8px}
    .at7 .spread{display:flex;align-items:center;justify-content:space-between;gap:10px}
    .at7 .fill{flex:1;min-width:0}
    .at7 .ell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;display:block}
    .at7 .s12{font-size:12px;color:var(--muted)}
    .at7 .s13{font-size:13px;color:var(--muted)}
    .at7 .scroller{overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:#dce2df transparent;overscroll-behavior:contain;min-height:0}
    .at7 .scroller::-webkit-scrollbar{width:6px}.at7 .scroller::-webkit-scrollbar-thumb{background:#dce2df;border-radius:8px}
    .at7 .workbench{display:grid;grid-template-columns:var(--nav) minmax(0,1fr) var(--board);grid-template-rows:var(--head) minmax(0,1fr);grid-template-areas:"side top top" "side chat board";height:100%;width:100%;position:relative;overflow:hidden}
    .at7 .side{grid-area:side;display:flex;flex-direction:column;background:#f6f8f7;border-right:1px solid #eaedeb;min-width:0;min-height:0}
    .at7 .brand{height:var(--head);padding:0 17px 0 22px;flex-shrink:0}
    .at7 .brandLogo{display:flex;align-items:center;gap:10px}
    .at7 .logo{background:#222f2f;border-radius:10px;width:32px;height:32px;display:grid;place-items:center;color:#fff;box-shadow:inset 0 1px 1px #fff2,0 1px 2px #1e3d3310}
    .at7 .brand strong{font-size:21px;font-weight:680;letter-spacing:-.8px}
    .at7 .brandText{font-size:12px;line-height:1;color:#75817c;border-left:1px solid #d8dfdb;padding-left:10px}
    .at7 .sideIn{padding:0 15px 8px;flex:1}
    .at7 .side .launch{height:41px;width:100%;font-size:14px;margin:8px 0 19px;gap:6px;border-radius:11px}
    .at7 .menu{height:39px;width:100%;justify-content:flex-start;padding:0 11px;gap:10px;color:#43514d;font-size:14px}
    .at7 .menu .ico{color:#60706c}
    .at7 .menu span{margin-left:auto;color:#86908d;font-size:11px}
    .at7 .navLabel{margin:23px 0 7px;padding:0 7px 0 10px;color:#788581;font-size:12px;line-height:25px;font-weight:500}
    .at7 .navLabel .icoBtn{width:24px;height:24px;color:#798582}
    .at7 .navLabel .ico{width:16px;height:16px}
    .at7 .pItem{height:40px;display:flex;width:100%;text-align:left;justify-content:flex-start;padding:0 10px 0 12px;gap:10px;color:#465351;font-size:13.5px;border-radius:9px;margin:2px 0}
    .at7 .pItem.on{color:#0e765f;background:#deefe8;font-weight:600}
    .at7 .pItem .ico{color:#889692;width:16px;height:16px}
    .at7 .pItem.on .ico{color:var(--sea)}
    .at7 .pItem small{color:#778480;margin-left:auto;font-size:11px;font-weight:400}
    .at7 .pItem.on small{color:var(--sea)}
    .at7 .dot{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block;flex-shrink:0;vertical-align:middle;color:#28af85}
    .at7 .dot.idle{color:#9ba8a4}.at7 .dot.pause{color:#d79445}
    .at7 .pItem .dot{margin:0 4px}
    .at7 .rule{border-top:1px solid #e4eae7;margin:20px 9px 0}
    .at7 .person{width:100%;padding:9px 9px;display:flex;align-items:center;gap:11px;text-align:left;justify-content:flex-start;border-radius:11px;white-space:normal;min-height:61px}
    .at7 .person:hover:not(:disabled),.at7 .pItem:not(.on):hover,.at7 .menu:hover:not(:disabled){background-color:#ebefed}
    .at7 .person .name{font-size:14px;font-weight:600;margin-right:4px}
    .at7 .person .role{font-size:11.5px;color:#71807c;white-space:nowrap}
    .at7 .person .model{font-size:12px;color:#74827d;margin-top:1px;letter-spacing:.03px}
    .at7 .avatar{width:var(--av,38px);height:var(--av,38px);flex:none;display:inline-block;position:relative;vertical-align:middle;border-radius:31%;line-height:0;user-select:none}
    .at7 .avatar>svg{width:100%;height:100%;border-radius:inherit}
    .at7 .avaBtn,.at7 .avaBtn:hover:not(:disabled){padding:0;border-radius:31%;background:none}
    .at7 .avaBtn:hover{box-shadow:0 0 0 3px #c9e9db}
    .at7 .person .avatar{--av:38px}
    .at7 .avatar .dot{position:absolute;width:11px;height:11px;right:-2px;bottom:-2px;border:2px solid white}
    .at7 .person .avatar .dot{border-color:#f6f8f7}
    .at7 .person .atMark{color:var(--sea);opacity:0}
    .at7 .person .atMark .ico{width:16px;height:16px}
    .at7 .person:hover .atMark,.at7 .person:focus-visible .atMark{opacity:1}
    .at7 .sideFoot{padding:13px 19px;border-top:1px solid #e5ebe7;display:flex;align-items:center;gap:11px;background:#f6f8f7}
    .at7 .sideFoot strong{font-weight:570}
    .at7 .top{grid-area:top;padding:0 26px 0 var(--gap);border-bottom:1px solid var(--line);gap:18px;min-width:0}
    .at7 .crumb{gap:12px;min-width:0}
    .at7 .crumb .crumbGroup{display:flex;align-items:center;gap:8px;color:#62716d;font-size:14px;flex-shrink:0}
    .at7 .crumb .sep{color:#a3ada9;width:15px;height:15px}
    .at7 .crumb h1{font-size:19px;letter-spacing:-.35px;font-weight:650;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
    .at7 .crumb .tag{background:#e9f6f0;color:#137e62;display:inline-flex;align-items:center;gap:6px;border-radius:20px;padding:3px 9px;font-size:12px;white-space:nowrap}
    .at7 .tag .dot{width:6px;height:6px}
    .at7 .tag.hold{color:#a96922;background:#fcf2dd}
    .at7 .tag.end{color:#536a68;background:#edf1f0}
    .at7 .actions{flex-shrink:0;gap:10px}
    .at7 .actions .bar{height:18px;width:1px;background:#e2e8e5;margin:0 3px}
    .at7 .actions .icoBtn{width:30px;height:32px}
    .at7 .actions .linebtn .ico{width:15px;height:15px}
    .at7 .revealSide,.at7 .mobileOnly{display:none}
    .at7 .chat{grid-area:chat;position:relative;min-width:0;min-height:0;display:flex;flex-direction:column}
    .at7 .tabs{display:flex;align-items:stretch;padding:0 var(--gap);gap:27px;height:57px;border-bottom:1px solid #edf0ee;flex-shrink:0}
    .at7 .tab{font-size:14px;color:#72807b;line-height:1.5;position:relative;border-radius:0;gap:6px}
    .at7 .tab:hover:not(:disabled){color:var(--sea);background:none}
    .at7 .tab.active{color:var(--ink);font-weight:630}
    .at7 .tab.active::after{content:"";position:absolute;left:1px;right:1px;height:3px;background:#138367;border-radius:3px;bottom:-1px}
    .at7 .tab small{font-size:11px;background:#eff3f1;color:#75817e;border-radius:6px;padding:1px 6px;line-height:16px}
    .at7 .tab.active small{background:#e5f4ee;color:var(--sea)}
    .at7 .tabs .icoBtn{margin-left:auto;align-self:center}
    .at7 .searchstrip{padding:10px var(--gap);background:#fcfdfc;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px;font-size:13px;color:var(--muted)}
    .at7 .searchstrip input:focus{outline:0}
    .at7 .searchstrip .icoBtn{height:24px;width:24px}
    .at7 .stream{display:flex;flex-direction:column;flex:1;overflow-anchor:none}
    .at7 .feed{padding:20px var(--gap) 10px;max-width:1000px;width:100%;margin:0 auto;display:flex;flex-direction:column;gap:21px;flex-shrink:0}
    .at7 .date{text-align:center;color:#93a09b;font-size:12px;position:relative;line-height:19px}
    .at7 .msg{display:flex;align-items:flex-start;gap:12px}
    .at7 .msg.mine{flex-direction:row-reverse}
    .at7 .msg .avatar{--av:41px}
    .at7 .msgstack{max-width:calc(100% - 58px);min-width:0;display:flex;flex-direction:column;align-items:flex-start}
    .at7 .mine .msgstack{align-items:flex-end}
    .at7 .byline{display:flex;align-items:center;gap:8px;margin:0 0 7px 1px;line-height:18px;min-height:18px;font-size:13px;color:#3c4946}
    .at7 .byline button{font-weight:600;line-height:18px}
    .at7 .byline button:hover{background:none;color:var(--sea)}
    .at7 .byline time{font-size:11.5px;color:#93a09c;margin-left:3px}
    .at7 .mine .byline{margin-right:2px}
    .at7 .byline .leader,.at7 .leader{color:var(--sea);background:#e7f6ef;font-size:10.5px;font-weight:550;border-radius:5px;padding:0 6px;line-height:18px}
    .at7 .peer{display:flex;align-items:center;gap:6px;color:#5a6c66}
    .at7 .peer .ico{width:15px;height:15px;color:#869b92}
    .at7 .peer button{color:#51736b;font-weight:500}
    .at7 .peer .avatar{--av:18px}
    .at7 .bubble{font-size:14.5px;line-height:1.76;background:#f3f6f5;max-width:min(570px,100%);padding:10px 15px;border-radius:4px 15px 15px 15px;color:#293734;word-break:break-word;white-space:pre-wrap;overflow-wrap:anywhere}
    .at7 .mine .bubble{background:#d8f3e7;border-radius:15px 4px 15px 15px;color:#153a2d;max-width:min(550px,100%)}
    .at7 .bubble .mention{color:#0c8064;font-weight:550}
    .at7 .event{display:flex;gap:7px;font-size:12px;color:#78938a;align-items:center;justify-content:center}
    .at7 .event .ico{width:14px;height:14px}
    .at7 .event:before,.at7 .event:after{content:"";width:35px;height:1px;background:#e7edea;margin:0 3px}
    .at7 .filebox{border:1px solid #e2e9e6;box-shadow:0 1px 2px #243a3004;display:flex;align-items:center;gap:11px;padding:12px;border-radius:12px;background:#fff;text-align:left;white-space:normal;min-width:0;position:relative;max-width:100%}
    .at7 .filebox:hover{border-color:#bcdbcf;background:#fcfefd!important}
    .at7 .filebox .ico{color:#778882;width:17px;height:17px}
    .at7 .attachment{width:305px;margin-top:8px;padding:9px 12px}
    .at7 .fileName{font-size:13px;font-weight:550;color:#293735;display:block}
    .at7 .filemeta{font-size:11.5px;color:#899590;display:block;margin-top:1px}
    .at7 .fticon{background:#e5f5eb;color:#188559;display:grid;place-content:center;flex-shrink:0;width:35px;height:38px;border-radius:9px}
    .at7 .fticon .ico{height:21px;width:21px;color:currentColor}
    .at7 .fticon.md{color:#427fc7;background:#e8f2ff}.at7 .fticon.misc{color:#aa6a37;background:#fbefdd}
    .at7 .botRow{display:flex;align-items:center;gap:9px;font-size:12px;color:#76837f;min-height:27px;margin:0 2px 9px}
    .at7 .botRow .theCount{color:var(--sea);font-weight:600}
    .at7 .botRow .memberLinks{display:flex;padding-left:5px}
    .at7 .stacked{display:flex;align-items:center;padding-left:7px}
    .at7 .stacked .avatar{--av:25px;margin-left:-7px;border:2px solid white;border-radius:50%;box-sizing:content-box}
    .at7 .botRow .avatar{--av:20px;box-sizing:content-box}
    .at7 .eq{display:inline-flex;align-items:center;gap:2px;height:15px;color:var(--brand);margin-right:1px}
    .at7 .eq i{display:block;background:currentColor;border-radius:2px;width:2px;height:7px;animation:at7-wave 1.2s ease-in-out infinite}
    .at7 .eq i:nth-child(2){animation-delay:-.6s;height:12px}
    .at7 .eq i:nth-child(3){animation-delay:-.3s;height:9px}
    .at7 .eq i:nth-child(4){animation-delay:-.9s;height:6px}
    .at7 .composer{padding:5px var(--gap) 24px;max-width:1000px;margin:0 auto;width:100%;flex-shrink:0}
    .at7 .compose{border-radius:18px;padding:13px 14px 11px 14px;box-shadow:0 3px 16px #25393108,0 1px 3px #243a3005;border:1px solid #dce4df;position:relative;background:white}
    .at7 .compose:focus-within{border-color:#70b5a3;box-shadow:0 0 0 3px #edf8f4}
    .at7 .compose textarea{padding:1px 3px;display:block;width:100%;height:54px;font-size:14px;line-height:1.65;color:#203632}
    .at7 .compose textarea:focus{outline:0}
    .at7 .compose textarea::placeholder{color:#99a4a0}
    .at7 .composeActions{margin-top:5px}
    .at7 .composeActions .row{gap:4px}
    .at7 .composeActions .ico{width:19px;height:19px}
    .at7 .composeActions small{color:#98a39e;font-size:11px;margin-right:10px}
    .at7 .send{height:34px;padding:0 15px;gap:7px;border-radius:10px;font-size:13px}
    .at7 .send .ico{width:16px;height:16px}

    .at7 .board{grid-area:board;border-left:1px solid var(--line);background:#fdfefd;display:flex;flex-direction:column;min-height:0;min-width:0}
    .at7 .boardHead{padding:0 22px 0 24px;height:57px;flex-shrink:0;border-bottom:1px solid #edf0ee}
    .at7 .boardHead h2{font-weight:650;font-size:15px;gap:8px}
    .at7 .boardHead h2>.ico{color:#526960;width:17px}
    .at7 .boardHead .icoBtn{width:28px;position:relative;right:-3px}
    .at7 .boardBody{padding:19px 24px 22px;flex:1}
    .at7 .summaryTitle{font-size:12.5px;font-weight:500;color:#66736f}
    .at7 .summaryPct{font-size:25px;font-weight:630;line-height:1.2;letter-spacing:-.7px}
    .at7 .summaryPct span{font-size:15px;margin-left:2px;font-weight:600}
    .at7 .meter{border-radius:10px;height:6px;position:relative;overflow:hidden;background:#e9eeec;margin-top:9px;flex-shrink:0}
    .at7 .meter span{height:100%;display:block;background:#159675;border-radius:10px;transition:width .32s ease}
    .at7 .runInfo{font-size:12px;color:#809089;margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
    .at7 .runInfo .faintSep{background:#c6d1ce;width:3px;height:3px;border-radius:50%}
    .at7 .flow{margin-top:21px;position:relative;padding-bottom:2px}
    .at7 .taskLine{position:relative;display:flex;align-items:center;background:white;line-height:1.5;gap:10px;white-space:normal;width:100%;text-align:left;padding:11px 12px;border-radius:12px;border:1px solid #dfe7e3;min-height:65px}
    .at7 .taskLine .stateico{width:29px;height:29px;border-radius:50%;display:grid;place-items:center;background:#eef2f0;color:#84908a;flex-shrink:0}
    .at7 .taskLine.done .stateico{background:#e2f5eb;color:#148763}
    .at7 .taskLine.ready .stateico{background:#e6f2ff;color:#3980c6}
    .at7 .taskLine.done .stateico .ico{stroke-width:2.5}
    .at7 .taskLine .stateico .ico{width:17px;height:17px}
    .at7 .taskLine .ttl{font-size:13.5px;font-weight:600;display:block;line-height:20px}
    .at7 .taskLine .sub{font-size:11.5px;color:#83918a;display:block;margin-top:2px}
    .at7 .taskLine .indicator{font-size:11.5px;color:#7c8b86;font-weight:500}
    .at7 .taskLine.done .indicator{color:#148762}
    .at7 .taskLine.ready .indicator{color:#3578c0}
    .at7 .connector{height:23px;display:flex;align-items:center;justify-content:center;position:relative;color:#aab7b1}
    .at7 .connector svg{height:100%;width:100%;overflow:visible}
    .at7 .parallel{padding:13px 11px 11px;border:1px solid #cde6da;border-radius:15px;background:#f1faf6}
    .at7 .parallel.hold{background:#f8f8f5;border-color:#e3e6dd}
    .at7 .parallelHead{font-size:12px;color:#347565;font-weight:600;line-height:18px;padding:0 3px 10px;display:flex;align-items:center;justify-content:space-between}
    .at7 .parallelHead .ico{width:16px;height:16px}
    .at7 .parallelHead span:last-child{font-size:11.5px;font-weight:450;color:#648f80}
    .at7 .work{display:flex;align-items:center;padding:11px 9px 11px 11px;gap:9px;border:1px solid #e0ede6;background:white;box-shadow:0 1px 3px #1b5d3805;border-radius:11px}
    .at7 .work+.work{margin-top:8px}
    .at7 .work .avatar{--av:30px}
    .at7 .work .brief{display:block;text-align:left;white-space:normal;padding-right:1px;min-width:0;flex:1}
    .at7 .work .brief:hover{color:var(--sea);background:none}
    .at7 .work .brief .title{font-size:13.5px;display:block;font-weight:600;line-height:18px}
    .at7 .work .brief .agent{font-size:11.5px;line-height:17px;color:#78867f;display:block;padding-top:3px}
    .at7 .work .tinyPct{font-size:11.5px;color:#69817b;min-width:28px;text-align:right}
    .at7 .work .meter{height:4px;margin-top:8px;background:#edf2ef}
    .at7 .work .meter span{background:var(--tcolor,#24a891)}
    .at7 .work .icoBtn{width:25px;height:29px;color:#6a8178}
    .at7 .work .icoBtn .ico{width:14px;height:14px;stroke-width:2.15}
    .at7 .work:not(.done) .icoBtn:hover{color:#167860;background:#e9f6ef}
    .at7 .work.done .icoBtn{color:var(--sea)}
    .at7 .work.paused .tinyPct{color:#a2743e}.at7 .paused .meter span{background:#d6bf99}
    .at7 .miniTitle{font-size:13.5px;font-weight:600;gap:4px;margin:22px 0 11px}
    .at7 .miniTitle .plain{font-weight:450;color:var(--muted);font-size:12px;gap:3px}
    .at7 .miniTitle .ico{width:14px;height:14px}
    .at7 .miniFiles{display:flex;flex-direction:column;gap:8px}
    .at7 .miniFiles .filebox{width:100%;padding:9px 11px;border-radius:10px;gap:10px;box-shadow:none}
    .at7 .miniFiles .fticon{width:29px;height:32px;border-radius:7px}
    .at7 .miniFiles .fticon .ico{width:17px;height:17px}
    .at7 .miniFiles .fileName{font-size:12.5px}
    .at7 .miniFiles .filemeta{font-size:11px;margin-top:0}
    .at7 .miniFiles .ico{width:15px}
    .at7 .boardFoot{padding:14px 24px 19px;border-top:1px solid var(--line);display:flex;align-items:center;gap:7px}
    .at7 .boardFoot .subtle{flex:1}
    .at7 .boardFoot .ico{height:16px;width:16px}
    .at7 .boardFoot .icoBtn{border:1px solid #e1e8e5;width:34px;height:34px}
    .at7 .filePage h2{font-size:17px;font-weight:620}
    .at7 .filePage .filebox{width:100%;margin:11px 0;padding:14px}
    .at7 .filePage p{font-size:13px;color:var(--muted);margin:4px 0 21px}
    .at7 .fileGroup{margin-bottom:20px}
    .at7 .empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:180px;color:#7e8b86;font-size:13px}
    .at7 .empty .ico{width:30px;height:30px;color:#a0b4ae}
    .at7 .hint{padding:12px 14px;background:#f1f7f4;color:#638077;font-size:12.5px;border-radius:10px;line-height:1.7}
    .at7 dialog{border:1px solid #dae4df;padding:0;border-radius:20px;margin:auto;width:min(470px,calc(100vw - 32px));max-height:90dvh;background:white;color:var(--ink);box-shadow:0 20px 120px #152f2845;overflow:auto}
    .at7 dialog::backdrop{background:#162d293d;backdrop-filter:blur(2px)}
    .at7 .modalHead{padding:20px 22px 12px}
    .at7 .modalHead h2{font-size:18px;font-weight:650}
    .at7 .modalBody{padding:3px 23px 22px}
    .at7 .modalFoot{border-top:1px solid var(--line);display:flex;justify-content:flex-end;gap:10px;padding:16px 22px;flex-wrap:wrap}
    .at7 .modalBody p{font-size:14px;color:#45544e;line-height:1.8}
    .at7 .modalBody p+p{margin-top:12px}
    .at7 .modalBody .hint{margin-top:14px}
    .at7 .modalPerson{display:flex;align-items:center;gap:13px;margin-bottom:12px}
    .at7 .modalPerson .avatar{--av:53px}
    .at7 .modalPerson strong{font-size:16px}
    .at7 .modalBody dl{display:grid;grid-template-columns:82px 1fr;gap:11px 8px;margin:17px 0 4px;font-size:13.5px}
    .at7 .modalBody dt{color:#7d8b85}.at7 .modalBody dd{overflow-wrap:anywhere}
    .at7 .modalBody label{font-size:13px;color:#586b62;display:block;margin-top:12px}
    .at7 .modalBody input[type=text],.at7 .modalBody textarea,.at7 .modalBody select{display:block;width:100%;padding:9px 11px;margin-top:7px;border:1px solid #dce5e0;background:#fcfdfc;border-radius:9px;color:var(--ink)}
    .at7 .modalBody textarea{min-height:95px}
    .at7 .modalBody label:has(input[type=checkbox]){display:flex;align-items:center;gap:8px;cursor:pointer}
    .at7 input[type=checkbox]{accent-color:var(--sea);width:16px;height:16px}
    .at7 pre{font:13px/1.95 var(--sans);color:#3e5049;white-space:pre-wrap;overflow-wrap:anywhere;background:#f5f8f6;border:1px solid #e5ebe6;border-radius:11px;padding:15px}
    .at7 .historyLine{display:flex;align-items:center;border-bottom:1px solid var(--line);text-align:left;width:100%;padding:12px 8px;gap:12px}
    .at7 .historyLine .ico{color:var(--sea)}
    .at7 .backdrop{display:none}
    @container at-team (min-width:781px){.at7 .workbench.hideSide{--nav:0px}.at7 .hideSide .side{display:none}.at7 .hideSide .revealSide{display:inline-flex}}
    @container at-team (min-width:1001px){.at7 .workbench.hideBoard{--board:0px}.at7 .hideBoard .board{display:none}.at7 .hideBoard .chat .feed,.at7 .hideBoard .composer{max-width:930px}}
    @container at-team (min-width:1580px){.at7 .workbench{--board:378px;--nav:270px;--gap:42px}.at7 .bubble{max-width:640px;font-size:15px}.at7 .boardBody{padding:23px 28px}.at7 .work{padding:13px 11px}.at7 .sideIn{padding:0 20px}}
    @container at-team (max-width:1340px){.at7 .workbench{--nav:227px;--board:325px;--gap:25px;--head:66px}.at7 .brand{padding-left:17px;padding-right:10px}.at7 .brandLogo{gap:8px}.at7 .brandText{padding-left:8px}.at7 .sideIn{padding:0 11px}.at7 .boardBody,.at7 .boardHead,.at7 .boardFoot{padding-left:18px;padding-right:18px}.at7 .bubble{max-width:min(100%,510px)}.at7 .top{padding-right:19px}.at7 .work{padding:10px 7px}.at7 .person{gap:9px}.at7 .menu{padding:0 9px}.at7 .sideFoot{padding-left:15px}}
    @media(max-height:910px){.at7 .composer{padding-bottom:17px}.at7 .compose textarea{height:46px}.at7 .compose{padding-top:11px;padding-bottom:9px}.at7 .botRow{margin-bottom:6px}.at7 .work{padding-top:9px;padding-bottom:9px}.at7 .flow{margin-top:17px}.at7 .miniTitle{margin-top:18px}.at7 .boardFoot{padding-top:12px;padding-bottom:14px}.at7 .feed{gap:17px;padding-top:17px}.at7 .navLabel{margin-top:19px}}
    @media(max-height:837px){.at7 .workbench{--head:62px}.at7 .tabs,.at7 .boardHead{height:50px}.at7 .side .launch{margin:5px 0 14px;height:37px}.at7 .navLabel{margin-top:13px}.at7 .rule{margin-top:14px}.at7 .pItem,.at7 .menu{height:35px}.at7 .person{min-height:54px;padding-top:6px;padding-bottom:6px}.at7 .person .avatar{--av:35px}.at7 .sideFoot{padding-top:10px;padding-bottom:10px}.at7 .feed{gap:14px;padding-top:13px}.at7 .bubble{padding:8px 13px;font-size:14px;line-height:1.67}.at7 .msg .avatar{--av:37px}.at7 .peer .avatar{--av:17px}.at7 .byline{margin-bottom:5px}.at7 .compose textarea{height:40px}.at7 .composer{padding-bottom:13px}.at7 .boardBody{padding-top:14px;padding-bottom:14px}.at7 .taskLine{min-height:58px;padding:8px 10px}.at7 .connector{height:18px}.at7 .work{padding:8px}.at7 .work+.work{margin-top:6px}.at7 .work .meter{margin-top:6px}.at7 .work .brief .agent{padding-top:1px}.at7 .parallel{padding:10px}.at7 .parallelHead{padding-bottom:8px}.at7 .miniTitle{margin:14px 0 8px}.at7 .miniFiles .filebox{padding:7px 10px}.at7 .flow{margin-top:14px}.at7 .boardFoot{padding-top:10px;padding-bottom:11px}}
    @media(max-height:760px){.at7 .botRow{min-height:20px}.at7 .compose{padding:9px 11px 8px}.at7 .compose textarea{height:32px}.at7 .composeActions{margin-top:3px}.at7 .bubble{padding:7px 12px}.at7 .date{font-size:11px;line-height:16px}.at7 .feed{gap:13px}.at7 .person{min-height:51px}.at7 .boardBody{padding-top:12px}.at7 .taskLine{min-height:54px}.at7 .connector{height:16px}.at7 .runInfo{margin-top:7px}}
    @container at-team (max-width:1000px){.at7 .workbench{--board:0px}.at7 .board{position:absolute;z-index:34;top:0;right:0;bottom:0;width:min(354px,94%);display:none;box-shadow:-12px 0 48px #163f3110}.at7 .openBoard .board{display:flex}.at7 .openBoard .backdrop{display:block}.at7 .backdrop{position:absolute;inset:0;background:#22332e38;z-index:31}.at7 .mobileOnly{display:inline-flex}.at7 .top .righttoggle{background:#e8f6ef;color:var(--sea)}.at7 .boardHead .mobileOnly{display:inline-flex}}
    @container at-team (max-width:780px){.at7 .workbench{--nav:0px;--gap:26px}.at7 .side{display:none;position:absolute;z-index:35;left:0;top:0;bottom:0;width:min(266px,91%);box-shadow:12px 0 48px #163f3110}.at7 .openSide .side{display:flex}.at7 .openSide .backdrop{display:block}.at7 .revealSide{display:inline-flex}.at7 .crumb{gap:10px}.at7 .top{padding-left:16px}.at7 .sideIn{padding:0 17px}.at7 .brand{padding-left:21px}.at7 .actions{gap:8px}}
    @container at-team (max-width:720px){.at7 .workbench{--head:61px;--gap:18px}.at7 .top{padding:0 12px;gap:5px}.at7 .crumb .crumbGroup,.at7 .crumb .sep,.at7 .actions .bar,.at7 .actions .globaltext{display:none}.at7 .actions{gap:5px}.at7 .crumb{gap:7px}.at7 .crumb h1{font-size:16px}.at7 .crumb .tag{font-size:10px;padding:2px 7px}.at7 .actions .linebtn{width:31px;height:31px;border:0;box-shadow:none;padding:0}.at7 .actions .linebtn .ico{width:16px;height:16px}.at7 .tabs{height:47px;gap:20px}.at7 .tab{font-size:13px}.at7 .tab small{font-size:10px;padding:0 5px}.at7 .composeActions small{display:none}.at7 .msg{gap:9px}.at7 .msg .avatar{--av:35px}.at7 .peer .avatar{--av:16px}.at7 .byline{font-size:12px;gap:6px}.at7 .msgstack{max-width:calc(100% - 46px)}.at7 .bubble{font-size:14px;border-radius:4px 13px 13px 13px;padding:9px 12px;line-height:1.72}.at7 .mine .bubble{border-radius:13px 4px 13px 13px}.at7 .date{font-size:11px}.at7 .composer{padding-bottom:max(env(safe-area-inset-bottom),12px)}.at7 .botRow{font-size:11.5px}.at7 .botRow .stacked{display:none}.at7 .attachment{max-width:100%;width:268px}.at7 .compose textarea{height:39px;font-size:14px}.at7 .compose{padding:10px 11px 9px}.at7 .send{padding:0 12px}.at7 .event{font-size:11px}}
    @container at-team (max-width:420px){.at7 .workbench{--gap:13px}.at7 .tabs{gap:15px}.at7 .actions{gap:3px}.at7 .crumb .tag .dot{display:none}.at7 .attachment{width:242px}.at7 .byline{gap:5px}.at7 .composeActions .row{gap:1px}.at7 .tab{gap:4px}.at7 .event:after,.at7 .event:before{width:20px}.at7 .botRow{font-size:11px}.at7 .msg .bubble{font-size:13.7px}}
    @media(prefers-reduced-motion:reduce){.at7 *{animation:none!important;transition:none!important}}
    .at7 .brand{gap:4px;padding-left:18px;padding-right:12px}.at7 .brand .icoBtn{width:26px}.at7 .brandLogo{gap:8px;white-space:nowrap}.at7 .brandText{font-size:11.5px;padding-left:8px;white-space:nowrap}
    @container at-team (max-width:1340px){.at7 .brand{padding-left:14px;padding-right:9px}.at7 .brandLogo{gap:7px}.at7 .brand strong{font-size:19px}.at7 .brand .logo{width:29px;height:29px}.at7 .brand .icoBtn{width:24px}.at7 .brandText{padding-left:6px;font-size:11px}}
    @container at-team (max-width:720px){.at7 .feed{gap:14px;padding-top:14px}.at7 .byline{margin-bottom:5px}.at7 .bubble{line-height:1.65;padding:8px 12px}.at7 .attachment{margin-top:6px;padding:7px 10px}}

    .at7 .avatar>img{display:block;width:100%;height:100%;border-radius:inherit;object-fit:cover}
    .at7 .navEmpty{padding:4px 10px 10px;line-height:1.8}
    .at7 .person .row{gap:3px}.at7 .person .name{max-width:65%;flex-shrink:0}.at7 .person .leader{flex-shrink:0}
    .at7 .sideFoot{--av:35px}.at7 .crumb .crumbGroup{max-width:32%;flex-shrink:1}.at7 .crumb h1{min-width:0}
    .at7 .startAction{color:var(--sea)}.at7 .dangerBtn{color:#b35542}.at7 .destructive{background:#b34436}
    .at7 .backAction .ico{display:none}.at7 .actions .backAction{border:0;color:var(--muted);font-weight:400}
    .at7 .feed,.at7 .stream,.at7 .msg,.at7 .row,.at7 .taskLine,.at7 .work,.at7 .composer,.at7 .eventText,.at7 .byline,.at7 .miniFiles{min-width:0}
    .at7 .work .brief .title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
    .at7 .work .tinyPct{display:flex;gap:4px;align-items:center;flex-direction:column;white-space:nowrap}
    .at7 .work .agent,.at7 .work .deps,.at7 .modalBody,.at7 .filePage,.at7 .hint,.at7 .eventText,.at7 .approvalBox{overflow-wrap:anywhere}
    .at7 .work .deps{display:block;color:#567a6d;font-size:11.5px;line-height:1.5;margin-top:3px}
    .at7 .taskLine+.taskLine,.at7 .delegation+.delegation{margin-top:7px}
    .at7 .taskLine .avatar,.at7 .delegated .avatar{--av:31px}
    .at7 .eventText{white-space:pre-wrap;text-align:center;max-width:90%}.at7 .event .ico{flex-shrink:0}
    .at7 .byline{flex-wrap:wrap;overflow-wrap:anywhere;max-width:100%}.at7 .byline button,.at7 .peer{white-space:normal;overflow-wrap:anywhere;max-width:100%}
    .at7 .phase,.at7 .delivery{font-size:11.5px;color:#7a8d87}.at7 .delivery{margin-top:4px}
    .at7 .bubble{text-align:left;user-select:text}.at7 .msgstack{min-width:0}.at7 .delegated{width:100%;white-space:normal}
    .at7 .welcome{align-self:center;width:min(420px,100%);display:flex;align-items:center;flex-direction:column;text-align:center;margin:clamp(12px,7vh,100px) 0;gap:16px}
    .at7 .welcome h2{font-size:19px;font-weight:620;overflow-wrap:anywhere}.at7 .welcome p,.at7 .empty p{color:#63766d;font-size:14px;line-height:1.8;text-align:center}
    .at7 .welcomers{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;--av:48px}
    .at7 .continue{margin-top:14px;width:100%;border-top:1px solid var(--line);padding-top:16px;text-align:left}
    .at7 .continue>.s12{padding:0 12px 6px}
    .at7 .decision{border:1px solid #e5eae7;border-radius:12px;padding:9px 14px;background:#fafbfa}
    .at7 .decision summary,.at7 .approvalBox summary{cursor:pointer;font-size:13px;font-weight:550;color:#426b61}
    .at7 .approvalBox{padding:14px;border:1px solid #e4eadf;background:#fcfdfb;border-radius:14px;max-height:42vh;overflow:auto}
    .at7 .approvalBox>input{border:1px solid var(--line);border-radius:9px;padding:8px 11px;background:white;margin:10px 0;width:100%;font-size:13px}
    .at7 .approvalBox pre,.at7 .decision pre{max-height:16vh;overflow:auto;margin:8px 0 0;font-size:13px;line-height:1.65}
    .at7 .modes{font-size:12px;color:#5c7069;margin:0 0 9px;gap:13px}
    .at7 .modes select,.at7 .modes label{flex-shrink:0;display:flex;gap:5px;align-items:center}
    .at7 .modes select{font-size:12.5px;padding:4px 8px;border-radius:7px;background:#ecf6f2;color:var(--sea);font-weight:550}
    .at7 .modes input[type=checkbox]{width:14px;height:14px;margin:0;appearance:auto}
    .at7 .flash{display:flex;align-items:center;gap:8px;line-height:1.5;color:#207d67;background:#ebf7f3;padding:4px 8px 4px 12px;border-radius:10px;font-size:12.5px;margin-bottom:9px;overflow-wrap:anywhere}
    .at7 .flash.failure{color:#a54b3e;background:#fcf0e9}
    .at7 .at-suggest{z-index:15;background:#fff}.at7 .at-suggest button{display:flex;justify-content:flex-start;align-items:center;width:100%;gap:8px;padding:7px 10px;text-align:left;white-space:normal;overflow-wrap:anywhere}
    .at7 .at-suggest .at-sub{margin-left:auto;min-width:0}.at7 .at-suggest .at-tag,.at7 .compose .leader{color:var(--sea);font-size:11px}.at7 .at-suggest button[aria-selected=true]{background:var(--tint)}
    .at7 .draftFile{font-size:12px;color:var(--sea);margin-bottom:4px}.at7 .draftFile .icoBtn{width:24px;height:24px}
    .at7 .composeActions .leader{max-width:106px}.at7 .botRow .theCount{flex-shrink:0}
    .at7 dialog:has(.at-home){width:min(700px,calc(100vw - 32px))}.at7 .modalHead{position:sticky;top:0;background:white;z-index:2}.at7 .modalHead h2{overflow-wrap:anywhere}
    .at7 .modalBody .at-home{height:auto;overflow:visible}.at7 .modalBody .at-home input,.at7 .modalBody .at-home textarea,.at7 .modalBody .at-home select{border:1px solid var(--line);padding:8px 10px;max-width:100%;border-radius:8px}
    .at7 .modalBody .at-home button.border,.at7 .modalBody .at-home button.danger{padding:6px 10px;border:1px solid var(--line)}
    .at7 .modalBody dd{white-space:pre-wrap}.at7 .modalFoot .primary{max-width:100%;white-space:normal;height:auto;min-height:35px}
    @container at-team (max-width:1140px){.at7 .workbench{--gap:18px}.at7 .byline{gap:5px}.at7 .composeActions small{display:none}.at7 .crumb .crumbGroup{font-size:13px}.at7 .actions{gap:6px}.at7 .work .tinyPct{font-size:11px}.at7 .tabs{gap:19px}}
    @container at-team (max-width:780px){.at7 .workbench{--gap:16px}.at7 .top .actions .backAction{display:none}.at7 .person .name{max-width:60%}}
    @container at-team (max-width:590px){.at7 .modes .s12{display:none}.at7 .welcomers{--av:40px}.at7 .composeActions .leader{max-width:80px}.at7 .boardHead{height:50px}.at7 .welcome{margin:20px 0;gap:14px}.at7 .top .actions{gap:2px}.at7 .top .icoBtn{width:28px}.at7 .spread.top{padding:0 8px}.at7 .tab small{margin:0}.at7 .modes{gap:10px}.at7 .composeActions .row{gap:1px}.at7 .tabs{gap:12px}.at7 .feed{padding-top:14px}}
    @container at-team (max-width:420px){.at7 .workbench{--gap:12px}.at7 .composeActions .leader{max-width:50px}.at7 .tabs .icoBtn{width:24px}.at7 .tabs{gap:11px}.at7 .crumb .tag{font-size:10px;padding:2px 5px}.at7 .approvalBox{padding:9px}.at7 .chat .tab{font-size:12.5px}.at7 .composeActions .icoBtn{width:29px}.at7 .byline{gap:6px}.at7 .feed .filebox{width:100%}}
    @container at-team (max-width:345px){.at7 .tab small,.at7 .composeActions .leader{display:none}.at7 .tabs{gap:8px}.at7 .actions .linebtn,.at7 .top .icoBtn{width:24px}.at7 .crumb .tag{display:none}.at7 .welcome h2{font-size:17px}}
    .at7 .work.taskTile{display:block;min-width:0}
    .at7 .taskTop{gap:7px;width:100%}
    .at7 .taskActions{display:flex;flex-wrap:wrap;gap:4px 10px;justify-content:flex-end;margin-top:9px;padding-top:6px;border-top:1px solid #edf1ef}
    .at7 .taskActions button{font-size:11.5px;padding:2px 4px;color:#56786e}
    .at7 .taskActions button:first-child{color:var(--sea);font-weight:600}
    .at7 .pathSummary{display:flex;margin-top:7px;font-size:11.5px;color:#56786e;max-width:100%;padding:2px}
    .at7 .pathSummary .ico,.at7 .atConflict .ico{width:14px;height:14px;display:inline-block;vertical-align:-2px}
    .at7 .taskTile.released{background:#fffefb;border-style:dashed;border-color:#e3c791}
    .at7 .vacant{width:30px;height:30px;border-radius:50%;background:#fcf2dd;display:grid;place-items:center;flex:none;color:#a36c15}
    .at7 .atMetrics{display:block;margin-top:3px;font-size:11.5px;line-height:1.55;color:#628078;font-weight:400;white-space:normal}
    .at7 .atFailure,.at7 .atConflict{display:block;font-size:12px;font-weight:400;line-height:1.65;margin-top:9px;padding:8px 10px;background:#fff4f0;border-radius:8px;color:#a84436;word-break:break-word;white-space:pre-wrap;overflow-wrap:anywhere}
    .at7 .board .atFailure,.at7 .historyLine .atFailure,.at7 .nativeItem .atFailure{max-height:64px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
    .at7 .atConflict{background:#fff6e5;color:#936119}
    .at7 .atConflict .row{gap:5px;font-weight:600;margin-bottom:2px}
    .at7 .scopeLine,.at7 .memberStats .ell,.at7 .nativePreview .ell{display:block}
    .at7 .memberStats .historyLine,.at7 .nativePreview .historyLine{gap:8px;padding:11px 3px;font-size:13px}
    .at7 .memberStats .indicator,.at7 .nativePreview .indicator{font-size:11.5px;color:#68877b}
    .at7 .dot.error{background:#d86148}
    .at7 .delivery .row{gap:5px}
    .at7 .deliveryReason{display:block;max-width:420px;line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap}
    .at7 .mine .delivery .row{justify-content:flex-end}
    .at7 .modeSwitch{display:flex;gap:4px;padding:4px;margin:12px 0;background:#f0f4f2;border-radius:10px;flex-wrap:wrap}
    .at7 .modeSwitch button{flex:1 1 auto;color:#65756e;height:30px;padding:2px 9px;font-size:12.5px;gap:4px}
    .at7 .modeSwitch button[aria-pressed=true]{background:#fff;box-shadow:0 1px 4px #13362412;color:var(--sea);font-weight:600}
    .at7 .nativeLaunch,.at7 .nativeFooter{display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap}
    .at7 .nativeLaunch .linebtn{font-size:12.5px;color:#4c6b60}
    .at7 .nativeFooter{border-top:1px solid var(--line);padding-top:14px;justify-content:space-between}
    .at7 .nativeFooter .botRow{margin:0;max-width:100%}
    .at7 .nativePage{display:flex;gap:12px;flex-direction:column;min-width:0;padding-bottom:10px}
    .at7 .nativePage h2{font-size:17px;font-weight:650}
    .at7 .nativePage h3,.at7 .nativePreview h3,.at7 .nativeResult h3{font-size:14px;font-weight:600}
    .at7 .nativeHeading{gap:10px;flex-wrap:wrap}
    .at7 .nativeHeading h2 .ico{color:var(--sea)}
    .at7 .nativeNote{font-size:12.5px;color:#687e76;line-height:1.6;overflow-wrap:anywhere}
    .at7 .nativeNote+.nativeNote{margin-top:-8px}
    .at7 .nativePage .atConflict{margin:0}
    .at7 .nativePage select,.at7 .nativePage textarea{display:block;font-size:13px;border:1px solid #dce6e1;padding:7px 9px;background:white;line-height:1.65;color:var(--text);border-radius:8px;max-width:100%}
    .at7 .nativePage textarea{width:100%;resize:vertical;min-height:59px}
    .at7 .nativePage select{padding:4px 7px;max-width:170px}
    .at7 .nativePage .concurrency,.at7 .nativePage .parentChoice{display:flex;gap:7px;align-items:center;font-size:12.5px;color:#6c7f76}
    .at7 .nativePage .concurrency select{color:var(--sea);min-width:48px}
    .at7 .orderNo{display:inline-grid;place-items:center;background:#edf4f1;color:#567668;font-size:11.5px;font-weight:550;border-radius:7px;min-width:23px;height:23px;padding:0 4px;flex:none}
    .at7 .treeRoot{display:flex;gap:10px;align-items:center;font-weight:550;margin:4px 0 12px}
    .at7 .treeRoot .fill{flex:0 1 auto}
    .at7 .treeRoot .avatar,.at7 .treeEntry .avatar,.at7 .nativeItem .avatar{--av:31px}
    .at7 .treeEntries{margin-left:15px;border-left:1px solid #d5e6de;padding-left:20px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
    .at7 .treeEntry{display:grid;gap:10px;position:relative;border:1px solid #e1e9e5;border-radius:13px;padding:13px;background:#fbfdfc;min-width:0;grid-template-columns:minmax(0,1fr)}
    .at7 .treeEntry:before{content:"";position:absolute;top:28px;left:-21px;width:21px;height:1px;background:#d5e6de}
    .at7 .treeEntry>.spread{gap:8px}
    .at7 .treeEntry>.spread .row:last-child{flex-shrink:0}
    .at7 .treeEntry>.spread .row:last-child button{width:23px;height:23px}
    .at7 .treeEntry .parentChoice{padding-left:31px}
    .at7 .treeEntry .parentChoice .ico{width:14px;height:14px}
    .at7 .treeEntry .parentChoice select{max-width:min(220px,70%);flex:0 1 auto}
    .at7 .treeBuilder .addRow{margin:12px 0 0 35px}
    .at7 .batchBuilder{display:flex;flex-direction:column;gap:10px}
    .at7 .workerPicks{display:flex;gap:7px;margin:1px 0 6px;flex-wrap:wrap}
    .at7 .workerPicks button{font-size:12.5px;border:1px solid #dfe7e3;border-radius:9px;padding:6px 9px;max-width:100%;background:#fff}
    .at7 .workerPicks button[aria-pressed=true]{border-color:#aedbc9;background:#f1faf6;color:var(--sea)}
    .at7 .workerPicks .orderNo{height:18px;min-width:18px;border-radius:50%;background:var(--sea);color:white;font-size:10.5px}
    .at7 .workerPicks .avatar,.at7 .previewRow .avatar{--av:23px}
    .at7 .previewRow{display:flex;align-items:center;gap:9px;font-size:13px;margin:10px 0;padding:4px 0}
    .at7 .assignment{display:grid;align-items:center;gap:9px;grid-template-columns:32px minmax(50px,20%) minmax(0,1fr);padding:9px 0;font-size:12.5px;border-bottom:1px solid var(--line)}
    .at7 .batchBuilder summary{font-size:13px;color:var(--sea);cursor:pointer}
    .at7 .stateFilter{margin:2px 0 0;gap:2px}
    .at7 .stateFilter button{padding:2px 6px;font-size:12px}
    .at7 .nativeItem{--indent:calc(var(--level,0)*15px);display:flex;gap:11px;align-items:flex-start;border:1px solid #e1e9e5;background:white;padding:13px;border-radius:13px;text-align:left;white-space:normal;margin-left:var(--indent);overflow-wrap:anywhere}
    .at7 .nativeItem.running{border-color:#c7dfd4}
    .at7 .nativeItem.failed{border-color:#f0cfc8}
    .at7 .nativeItem>.ico{align-self:center;width:16px;color:var(--muted)}
    .at7 .nameRow{display:flex;gap:5px 10px;align-items:center;flex-wrap:wrap}
    .at7 .nativeState{display:inline-flex;gap:6px;align-items:center;border-radius:6px;background:#f2f5f3;padding:2px 7px;font-size:11.5px;color:var(--muted);margin-left:auto}
    .at7 .running .nativeState{color:#2c6fad;background:#eaf3fc}
    .at7 .failed .nativeState{color:#a84436;background:#fff2ef}
    .at7 .done .nativeState{color:var(--sea);background:#e8f7f0}
    .at7 .nodeWork{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;line-height:1.7;font-size:13px;color:var(--text);margin-top:5px;white-space:pre-wrap}
    .at7 .nodeResult{font-size:12.5px;display:block;margin-top:8px;color:#687e76}
    .at7 .nativeResult{margin-top:18px}
    .at7 .boardConsent,.at7 .boardSync{font-size:13px;border:1px solid #dfe8e3;border-radius:10px;padding:10px 12px;display:grid;gap:4px}
    .at7 .boardSync{margin-top:13px}
    .at7 .boardConsent label{display:flex;align-items:center;gap:6px;font-weight:550;cursor:pointer}
    .at7 .boardConsent input[type=checkbox]{margin:0;accent-color:var(--sea);appearance:auto;width:15px;height:15px}
    .at7 .readOnlyNote{display:flex;align-items:flex-start;gap:7px;font-size:12px;padding:9px 11px;line-height:1.6;color:#496e62;background:#eef7f3;border-radius:9px}
    .at7 .readOnlyNote .ico{width:15px;height:15px;margin-top:2px}
    .at7 .pastAttempts{margin-top:15px;font-size:13px}
    .at7 .pastAttempts summary{color:var(--sea);cursor:pointer}
    .at7 .attemptRecord{border-bottom:1px solid var(--line);padding:11px 0}
    .at7 .finalDelivery{border:1px solid #cfe8de;padding:11px 14px;border-radius:11px;background:#f4faf7}
    .at7 .finalDelivery summary{cursor:pointer;color:var(--sea);font-size:13px;font-weight:600}
    .at7 .finalDelivery summary .s12{margin-left:10px;font-weight:400}
    .at7 .finalDelivery pre,.at7 .nativeResult pre{font:inherit;font-size:13px;padding:12px;white-space:pre-wrap;background:#f4f7f5;border-radius:9px;overflow-wrap:anywhere}
    .at7 .rootSession,.at7 .nativePreview .taskLine{margin-top:12px}
    @container at-team (max-width:1100px){.at7 .stateFilter button{font-size:11.5px}.at7 .nativeItem{--indent:calc(var(--level,0)*9px)}}
    @container at-team (max-width:590px){
      .at7 .treeEntries{padding-left:10px;margin-left:7px}.at7 .treeEntry{padding:10px}.at7 .treeEntry:before{width:11px;left:-11px}
      .at7 .treeEntry .parentChoice{padding-left:0}.at7 .treeEntry .row{gap:5px}.at7 .treeEntry select{font-size:12px}
      .at7 .treeBuilder .addRow{margin-left:17px}.at7 .nativeItem{gap:7px;padding:10px;--indent:calc(var(--level,0)*6px)}
      .at7 .nativeItem .avatar{--av:25px}.at7 .nativeItem>.ico{display:none}.at7 .nativeItem .nameRow{gap:5px}
      .at7 .nativeItem .nameRow .s12{order:2;width:100%}.at7 .nativePage h2{font-size:16px}
      .at7 .nativeFooter{padding-top:10px;gap:7px}.at7 .nativeFooter .row{flex-wrap:wrap}
    }
    @container at-team (max-width:385px){.at7 .treeEntry .avatar,.at7 .nativeItem .avatar{display:none}.at7 .nativePage .stateFilter button{font-size:11px;padding:2px 4px}.at7 .nativeLaunch{gap:6px}}
    `
    const iconPaths={
      image:'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
      plus:'M12 5v14M5 12h14',x:'M6 6l12 12M18 6 6 18',chev:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',arrow:'M4 12h16m-5-5 5 5-5 5',check:'m5 12 4.5 4.5L19 7',
      left:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16',
      right:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM15 4v16',
      grid:'M3 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2ZM14 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2ZM3 16q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2ZM14 16q0-2 2-2h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2Z',
      team:'M13.8 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 20v-1a5 5 0 0 1 5-5h3.5a5 5 0 0 1 5 5v1M17 4.6a3.8 3.8 0 0 1 0 7.2M18.5 14.8Q22 16 22 20',
      history:'M3.6 10a8.6 8.6 0 1 1 1.2 7M3 4.5V10h5.5M12 7.5V12l3.5 2',
      search:'M18 10.6a7.4 7.4 0 1 1-14.8 0 7.4 7.4 0 0 1 14.8 0Zm-2 5.2 5 5',
      folder:'M3 6a2 2 0 0 1 2-2h5l2.4 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
      chat:'M20.5 14.4C19.3 18 16 20 12 20c-1.7 0-3.1-.3-4.5-.8L3 20.5l1.3-4.1A8.4 8.4 0 0 1 3 12c0-4.8 4-8.4 9-8.4s9 3.6 9 8.4c0 .8-.2 1.7-.5 2.4ZM8 10h8M8 14h5',
      settings:'M12 3l2 .2.9 2.1 1.8.8 2.1-.7 2.1 3.3-1.5 1.7v3.1l1.5 1.8-2.1 3.3-2.1-.7-1.8.8-.9 2.1-4 .1-.9-2.2-1.8-.8-2.1.7-2.1-3.3 1.5-1.8v-3.1L3.1 8.7l2.1-3.3 2.1.7 1.8-.8.9-2.1ZM15.2 12a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0Z',
      pause:'M8 5v14M16 5v14',play:'M7 4.5 19 12 7 19.5Z',
      clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
      panel:'M7 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6q1 0 1 1v2q0 1-1 1H9q-1 0-1-1V4q0-1 1-1Zm-2 9 1.5 1.5 3-3m2.5 2h3M7 17h3m4 0h3',
      branch:'M3 12h3q3 0 3-3V7q0-2 2-2h10M9 12h12M6 12q3 0 3 3v2q0 2 2 2h10m-3-3 3 3-3 3M18 2l3 3-3 3m0 1 3 3-3 3',
      at:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 8v6q0 2.5 2.3 2.5c3.6 0 4-6.9.4-10.6A9 9 0 1 0 16 20',
      clip:'M20.4 11.2 11.6 20a5.6 5.6 0 0 1-8-8L13 2.9a3.8 3.8 0 0 1 5.4 5.4l-9.2 9.1a2 2 0 0 1-2.9-2.8l8.2-8.2',
      send:'M21 3 3 10.4l7.5 2.8 3 7.8L21 3ZM10.5 13.2 21 3',
      file:'M6 3h8l5 5v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM13 3v6h6M8 13h7m-7 4h5',
      sheet:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 9h18M3 15h18M10 9v12',
      download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
      step:'M5 5l10 7-10 7ZM19 5v14',reset:'M3.5 10a8.5 8.5 0 1 1 1.8 7.4M3 4v6h6',
      info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5M12 7.5h.01',
      stop:'M6 5h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1V6q0-1 1-1Z'
    };
    const artwork={
      lead:['#c7ebdc','<path d="M19 45Q4 45 6 31q6-2 12 7 0-11 7-13 6 11-1 19" fill="#248977"/><path d="M36 24q4-12 12-11l3 10" fill="#228677"/><path fill="#35ad92" d="M14 45Q13 24 41 21t31 22q0 21-29 22-24 0-29-20Z"/><path fill="#fff9db" stroke="none" d="M24 54Q47 38 70 49q-4 14-26 14-14 0-20-9Z"/><path d="M37 44q-10-8-16 0 3 9 14 6" fill="#268f81"/><path d="M46 38v3m15-4v3" stroke-width="3.5"/><path d="M50 44q3 5 7 0"/><path d="M42 45h3m17-1h3" stroke="#f39f8e" stroke-width="3.3"/><path stroke="#fff" d="M29 29q4-3 10-3"/><circle cx="65" cy="17" r="4" fill="#effefb" stroke="#65b7a4" stroke-width="1.6"/>'],
      gold:['#ffebb9','<path d="M22 38Q5 22 6 35q1 7 6 9-10 8-1 12 6 2 14-7" fill="#f39c43"/><path d="M31 23q8-16 19-8l-3 10" fill="#ee8c39"/><path d="M21 51C10 26 43 13 58 24Q77 36 65 53 47 73 21 51Z" fill="#ffca44"/><path stroke="none" fill="#fff1bf" d="M28 52q18-8 37-5-8 17-29 10Z"/><path d="M32 40q-6-3-10 3 3 7 10 4" fill="#eca040"/><path d="M42 35v3m16-3v3" stroke-width="3.7"/><path d="M48 41q3 5 6 0"/><path d="M37 42h4m19 0h4" stroke="#ff9674" stroke-width="3.8"/><path d="M29 30q3-3 8-4" stroke="white"/><path d="M64 9v11m-5-5h10" stroke="#e99e31" stroke-width="2.6"/>'],
      blue:['#cee6ff','<path d="M25 47Q16 53 11 44 4 45 6 34q7-1 11 5 1-9 8-9 3 6-1 12" fill="#5c95ed"/><path d="M18 50C31 46 24 25 46 23S73 40 68 52Q62 68 36 64 22 61 18 50Z" fill="#5c9deb"/><path d="M30 58q22-14 38-10-3 15-23 15-10 0-15-5Z" fill="#fff8e9" stroke="none"/><path d="M38 47q-10-3-10 4 2 9 11 4" fill="#4987d3"/><path d="M45 40v2m15-2v2" stroke-width="3.4"/><path d="M50 46q3 4 6 0"/><path d="M40 47h4m17-1h3" stroke="#ffaf9e" stroke-width="3.4"/><path d="M45 19q-1-10-9-7m10 7q2-11 10-8" stroke="#4b9cdf" stroke-width="3.4"/><path d="M33 35q2-4 6-5" stroke="white"/>'],
      pink:['#f9d9d4','<path fill="#ff9687" d="M18 40q-3-23 21-23 24 0 23 25 0 6 5 8 7 4 2 11-6 4-13-3-3 14-16 3-10 12-16-3-10 9-15 1-2-7 5-9 5-2 4-10Z"/><path d="M25 58v-4m15 7v-5m16 2v-5" fill="none"/><path d="M31 37v3m18-3v3" stroke-width="3.6"/><ellipse cx="40" cy="44" rx="4.7" ry="3.9" fill="#f3736e"/><path d="M25 43h4m22 0h4" stroke="#f3757d" stroke-width="4"/><path d="M25 31q2-5 7-6" stroke="#fff1de" stroke-width="3.2"/><path d="M52 20q2-12 11-7 5 6-7 10" fill="#ffe69a"/><path d="M52 20q-10-10-12-2-1 6 12 5" fill="#ffdf78"/>'],
      me:['#eee6d9','<path d="M13 83Q15 58 39 57t29 26" fill="#5a7066"/><path d="M20 44q-4-25 19-28Q64 18 61 44q8-4 6 5-1 6-8 5-7 12-19 12T21 54q-9 0-8-7 0-4 7-3Z" fill="#ffdbb7"/><path d="M17 44Q6 31 19 20q4-11 16-8Q49 6 53 15q18 3 10 28-8-4-10-17-4 9-21 9l3-5q-5 6-18 14Z" fill="#43403b"/><g stroke-width="2"><circle cx="30" cy="45" r="8" fill="#fff" fill-opacity=".43"/><circle cx="50" cy="45" r="8" fill="#fff" fill-opacity=".43"/><path d="M38 44h4M30 44v2m20-2v2M37 55q3 4 7 0"/></g>']
    };
    // Encode only the built-in illustrations. Uploaded avatars still use the validated JPEG path.
    const portraits=Object.fromEntries(Object.entries(artwork).map(([key,[bg,art]])=>[key,
      'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="'+bg+'"/><g stroke="#2b3837" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">'+art+'</g></svg>')]))
    const glyph=(name,cls='')=>h('svg',{className:'ico '+cls,viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:iconPaths[name],style:name==='pause'?{strokeWidth:3.2}:undefined}))
    const modes={agent:'我的智能体',team:'我的团队',log:'任务记录',usage:'用量与审计',qq:'QQ 接入'}
    const states={approval:'等待审批',recovering:'恢复中',rejected:'已拒绝',running:'运行中',done:'已完成',blocked:'待处理',interrupted:'已中断'}
    const route=m=>JSON.stringify([m.provider,m.model])
    const opts=(values,selected,onChange,label)=>h('select',{value:selected,onChange:e=>onChange(e.target.value),'aria-label':label},values.map(([id,name])=>h('option',{key:id,value:id},name)))
    const btn=(label,onClick,className='',disabled=false)=>h('button',{type:'button',className,onClick,disabled},label)
    const box=(cls,...children)=>h('div',{className:cls},...children)
    const row=(...kids)=>box('at-row',...kids)
    const line=(...kids)=>box('at-row at-between',...kids)
    const hint=text=>box('at-sub',text)
    const tag=(text,ok)=>h('span',{className:'at-tag'+(ok?' at-green':'')},text)
    const check=(label,value,set,disabled)=>h('label',null,h('input',{type:'checkbox',checked:!!value,onChange:e=>set(e.target.checked),disabled}),label)
    const field=(label,el)=>h('label',{className:'at-field'},label,el)
    const input=(value,set,placeholder,max=48,area=false)=>h(area?'textarea':'input',{value:value||'',onChange:e=>set(e.target.value),placeholder,maxLength:max,...area?{rows:4}:{}})
    const faces=['🐟','🐠','🐱','🐶','🦊','🐼','🐧','🐰','🐻','🤖']
    const tints=['#cdeaff','#fff0bd','#ffe0cf','#e9dbff','#ffdac8','#d5f0e1','#d3e2ff','#ffdeeb','#f2dec6','#c6eeee']
    function portrait(a){
      if(a.avatar?.startsWith('data:image/jpeg;base64,'))return {src:a.avatar}
      const label=a.name||''
      const hash=Array.from(label).reduce((n,c)=>(n*31+c.codePointAt(0))>>>0,0)
      if(a.avatar?.startsWith('face-')){
        const index=Number(a.avatar.slice(5))
        if(index===0||index===1)return {src:portraits[index?'gold':'lead']}
        if(faces[index])return {symbol:faces[index],tint:tints[index]}
      }
      if((a.channel==='qq'||/bot/i.test(label))&&!/鱼|鲸/.test(label))return {symbol:faces[9],tint:tints[9]}
      const selected=/黄鱼|金鱼/.test(label)?'gold':/章鱼|丸子/.test(label)?'pink':/鲸|蓝鱼/.test(label)?'blue':
        /鱼/.test(label)?'lead':['lead','gold','blue','pink'][hash%4]
      return {src:portraits[selected]}
    }
    function face(a,size=40){
      const p=portrait(a)
      const style={display:'inline-grid',placeItems:'center',flex:'none',width:size,height:size,fontSize:typeof size==='number'?Math.round(size*.62):'calc(var(--av,38px)*.62)',lineHeight:1,
        background:p.tint,borderRadius:typeof size==='number'?Math.round(size*.25):'inherit',objectFit:'cover',verticalAlign:'middle'}
      return p.src?h('img',{style,src:p.src,alt:a.name?a.name+'的头像':''}):h('span',{style,'aria-hidden':true},p.symbol)
    }
    function PortraitEditor({agent,change,report}){
      const picker=useRef(null),ticket=useRef(0)
      useEffect(()=>()=>{ticket.current++},[])
      const select=avatar=>{ticket.current++;change({avatar});report('')}
      async function choose(file){
        if(!file)return
        const id=++ticket.current
        let url
        try{
          if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>6*1024*1024)throw Error()
          url=URL.createObjectURL(file)
          const img=new Image()
          img.src=url
          await img.decode()
          if(id!==ticket.current)return
          const w=img.naturalWidth,h=img.naturalHeight,n=Math.min(w,h)
          if(!n||w*h>40000000)throw Error()
          const canvas=document.createElement('canvas')
          canvas.width=canvas.height=160
          const ctx=canvas.getContext('2d')
          ctx.fillStyle='#fff';ctx.fillRect(0,0,160,160)
          ctx.drawImage(img,(w-n)/2,(h-n)/2,n,n,0,0,160,160)
          select(canvas.toDataURL('image/jpeg',.87))
        }catch{if(id===ticket.current)report('请使用 6 MB 以内的 PNG、JPEG 或 WebP 头像')}
        finally{if(url)URL.revokeObjectURL(url)}
      }
      return box('at-stack',row(face(agent,56),h('strong',null,'智能体头像'),
        h('input',{type:'file',hidden:true,accept:'image/png,image/jpeg,image/webp',ref:picker,onChange:e=>{choose(e.target.files[0]);e.target.value=''}}),
        btn('上传头像',()=>picker.current?.click(),'border'),btn('恢复默认',()=>select(''))),
        row(...faces.map((f,i)=>h('button',{type:'button',key:i,className:'at-choose','aria-label':'使用头像 '+f,'aria-pressed':agent.avatar==='face-'+i,onClick:()=>select('face-'+i)},face({avatar:'face-'+i},32)))))
    }
    function addressed(text,people){
      if(!/^\s*[@＠]/.test(text))return
      const rest=text.trimStart().slice(1)
      return [...people].sort((a,b)=>b.name.length-a.name.length).find(a=>rest.startsWith(a.name))
    }
    function MentionBox({value,set,people,send,disabled,editor,menu,setMenu,placeholder,recipient,setRecipient,maxLength=16000}){
      const [index,focus]=useState(0),[hide,dismiss]=useState(false)
      const hit=value.match(/^\s*[@＠]([^\s，,：:、]*)$/u)
      const items=(menu||hit&&!hide)?people.filter(a=>a.enabled!==false&&(menu||a.name.toLowerCase().includes(hit[1].toLowerCase()))):[]
      const current=items[index]||items[0]
      const pick=a=>{
        const old=addressed(value,people)
        const body=hit&&!menu?'':old?value.trimStart().slice(old.name.length+1).trimStart():value.replace(/^\s*[@＠]/,'')
        set('@'+a.name+' '+body);setRecipient(a);setMenu(false);dismiss(false);focus(0)
        requestAnimationFrame(()=>editor.current?.focus())
      }
      return box('at-entry',
        !!items.length&&h('div',{className:'at-suggest',role:'listbox','aria-label':'选择团队成员'},
          hint('团队成员 · 选择一位直接派发'),
          items.map(a=>h('button',{type:'button',role:'option',key:a.id,'aria-selected':current===a,
            onMouseDown:e=>e.preventDefault(),onClick:()=>pick(a)},face(a,29),h('strong',null,a.name),a.isLeader&&tag('负责人',true),hint(a.model)))),
        h('textarea',{ref:editor,rows:2,disabled,placeholder,value,maxLength,'aria-label':placeholder,
          onChange:e=>{
            const next=e.target.value
            if(recipient&&!next.trimStart().startsWith('@'+recipient.name+' '))setRecipient(null)
            setMenu(false);set(next);focus(0);dismiss(false)
          },onKeyDown:e=>{
            if(e.nativeEvent.isComposing||e.keyCode===229)return
            if(items.length){
              if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setMenu(false);dismiss(true);return}
              if(['ArrowDown','ArrowUp'].includes(e.key)){
                e.preventDefault();focus((items.indexOf(current)+(e.key==='ArrowDown'?1:-1)+items.length)%items.length)
                const root=e.currentTarget.parentElement
                requestAnimationFrame(()=>root.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}));return
              }
              if(e.key==='Tab'||(e.key==='Enter'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey)){e.preventDefault();pick(current);return}
            }
            if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}
          }}))
    }
    const format=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
    function WorkDialog({title,onClose,children}){
      const ref=useRef(null)
      useEffect(()=>{
        const el=ref.current
        if(!el)return
        el.showModal()
        return ()=>el.close()
      },[])
      return h('dialog',{ref,'aria-label':title,onCancel:e=>{e.preventDefault();e.stopPropagation();onClose()},
        onClick:e=>{if(e.target===ref.current)onClose()}},
        box('modalHead spread',h('h2',null,title),h('button',{type:'button',className:'icoBtn',onClick:onClose,'aria-label':'关闭'},glyph('x'))),
        children)
    }
    const currentRun=status=>['running','approval','recovering'].includes(status)
    const bytes=n=>!Number.isFinite(n)?'大小未知':n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?(n/1024).toFixed(1)+' KB':n+' B'
    const stepState=n=>n.waitingForCapacity?'等待名额':n.native&&n.state==='failed'?'失败':n.claimed===false?'待认领':n.held&&n.state!=='running'?'已暂停':({
      pending:'等待中',running:n.held?'暂停中':'执行中',done:'已完成',failed:'未完成',invalid:'格式错误',blocked:'已阻塞'
    }[n.state]||states[n.state]||'等待中')
    const tick=t=>t?new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}):''
    const stamp=t=>t?new Date(t).toLocaleDateString('zh-CN',{year:'numeric',month:'numeric',day:'numeric'}):''
    const span=(className,...children)=>h('span',{className},...children)
    const dot=(tone='')=>h('i',{className:'dot '+tone,'aria-hidden':true})
    const iconButton=(label,icon,onClick,className='',disabled=false)=>h('button',{
      type:'button',className:'icoBtn '+className,onClick,disabled,title:label,'aria-label':label},glyph(icon))
    const workButton=(label,icon,onClick,className='linebtn',disabled=false)=>h('button',{
      type:'button',className,onClick,disabled,title:label,'aria-label':label},icon&&glyph(icon),span('globaltext',label))
    const miniature=(person,tone)=>span('avatar',person?
      face(person,'100%'):h('img',{src:portraits.me,alt:'我'}),tone!=null&&dot(tone))
    const runBars=()=>span('eq',h('i'),h('i'),h('i'),h('i'))
    function elapsed(ms){
      if(!Number.isFinite(ms)||ms<0)return ''
      if(ms<1000)return Math.floor(ms)+' 毫秒'
      const seconds=Math.floor(ms/1000),m=Math.floor(seconds/60),h=Math.floor(m/60)
      return h?h+' 小时 '+m%60+' 分':m?m+' 分 '+seconds%60+' 秒':seconds+' 秒'
    }
    const tokensLabel=value=>Number.isFinite(value)?value.toLocaleString('zh-CN')+' Token':''
    const metrics=node=>[elapsed(node.stats?.elapsedMs),tokensLabel(node.stats?.tokens)].filter(Boolean).join(' · ')
    const failureOf=node=>node.stats?.error||node.error||''
    const nativeMode=m=>m==='tree'||m==='batch'
    const projectModes=[['work','协作执行'],['room','群聊讨论'],['tree','原生任务树'],['batch','批量任务']]
    const cleanRows=value=>value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
    const controlOps={release:'释放',claim:'认领',assign:'改派',scopes:'写入范围'}
    const powerNames={busy:'工作中',awake:'已唤醒',asleep:'休眠中'}
    const readAttachment=f=>new Promise((ok,fail)=>{
      const reader=new FileReader()
      reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=()=>fail(Error('文件读取失败'))
      reader.readAsDataURL(f)
    })
    // A retry after a lost response must keep the same identity for the same message.
    function newMessageId(){
      if(globalThis.crypto?.randomUUID)return crypto.randomUUID()
      const bytes=globalThis.crypto?.getRandomValues(new Uint8Array(16))
      if(!bytes)throw Error('浏览器无法安全生成投递编号，请在本机或 HTTPS 打开 DSH。')
      bytes[6]=bytes[6]&15|64;bytes[8]=bytes[8]&63|128
      return [...bytes].map((x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('')
    }
    const workspaceStyle=`
    .at-home .at10-manager{padding:18px 20px;border:1px solid var(--line);border-radius:17px;margin:0 0 24px;background:linear-gradient(115deg,color-mix(in srgb,#159878 5%,transparent),transparent 68%)}
    .at-home .at10-top,.at-home .at10-buttons,.at-home .at10-bound,.at-home .at10-path,.at-home .at10-confirmRow{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
    .at-home .at10-top,.at-home .at10-bound,.at-home .at10-confirmRow{justify-content:space-between}
    .at-home .at10-top h2{font-size:17px;margin:0}
    .at-home .at10-head{font-size:16px;font-weight:600;margin:0 0 13px}
    .at-home .at10-form{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:13px 16px;margin:15px 0 0;padding:15px;border-radius:12px;border:1px solid var(--line);background:color-mix(in srgb,Canvas 90%,transparent)}
    .at-home .at10-form label{display:grid;gap:6px;min-width:0;font-size:13px}
    .at-home .at10-form select{width:100%;min-width:0}
    .at-home .at10-note,.at-home .at10-confirmRow,.at-home .at10-form .at10-switch{grid-column:1/-1}
    .at-home .at10-form .at10-switch{display:flex;align-items:flex-start;color:light-dark(#8d520d,#ecbb7c);gap:7px;cursor:pointer}
    .at-home .at10-switch input{width:15px;margin:3px 0;accent-color:#107960}
    .at-home .at10-bound{border-top:1px solid var(--line);padding:14px 0 0;margin:14px 0 0}
    .at-home .at10-path{gap:5px;color:var(--muted);font-size:12px;overflow-wrap:anywhere;line-height:1.6}
    .at-home .at10-path .ico,.at-home .at10-buttons .ico{display:block;flex:none;width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
    .at-home .at10-note{padding:10px 13px;background:var(--wash);border-radius:10px;display:grid;gap:4px;overflow-wrap:anywhere;font-size:12.5px}
    .at-home .at10-path+.at10-path{margin-top:3px}
    .at-home .at10-bound .at-fill{min-width:155px}
    .at-home .at10-bound .at-tag{margin-inline-start:7px}
    .at-home .at10-quick{color:light-dark(#0d745f,#7edabe);font-size:12.5px}
    .at-home .at10-manager button{font-size:13px}
    .at-home .at10-summary{margin-top:12px;font-size:12.5px;color:var(--muted)}
    @media(max-width:740px){.at-home .at10-manager{padding:14px}.at-home .at10-form{grid-template-columns:minmax(0,1fr);padding:12px}.at-home .at10-buttons{gap:6px}.at-home .at10-buttons button{padding:6px 9px}}
    `
    const attentionStyle=`
      .at16{--sea:light-dark(#106e5e,#73d7be);--line:color-mix(in srgb,currentColor 12%,transparent);--sub:color-mix(in srgb,currentColor 66%,transparent);--tint:color-mix(in srgb,var(--sea) 7%,transparent);margin:12px 0 6px;min-width:0;color:inherit;font:13px/1.55 system-ui,"Microsoft YaHei",sans-serif}
      .at16 .at16-row,.at16 .at16-tabs,.at16 .at16-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
      .at16 .at16-head{width:100%;padding:9px 11px;border-radius:10px;background:var(--tint);font-weight:600;color:var(--sea);border:0;text-align:start}
      .at16 .at16-head svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.7}
      .at16 .at16-fill{flex:1;min-width:0;overflow-wrap:anywhere}
      .at16 small{font:12px/1.6 system-ui;color:var(--sub);overflow-wrap:anywhere}
      .at16 .at16-badge{background:var(--sea);color:light-dark(white,#113b34);border-radius:18px;min-width:20px;padding:1px 6px;text-align:center;font-size:11px}
      .at16 button,.at16 select{font:inherit;color:inherit;max-width:100%;padding:4px 7px;border:1px solid transparent;background:transparent;border-radius:7px;cursor:pointer}
      .at16 select{border-color:var(--line);min-width:0}.at16 option{background:Canvas;color:CanvasText}
      .at16 button:hover,.at16 .at16-tabs button[aria-pressed=true]{background:var(--tint);color:var(--sea)}
      .at16 button:disabled{cursor:default;opacity:.58}
      .at16 .at16-body{padding:10px 2px 5px;display:flex;flex-direction:column;gap:9px}
      .at16 .at16-tabs{gap:2px;font-size:12px}
      .at16 .at16-title{display:block;font-size:14px;font-weight:600;color:inherit;white-space:normal;text-align:start;padding:1px 0;overflow-wrap:anywhere}
      .at16 .at16-entry{padding:10px 2px;border-top:1px solid var(--line)}
      .at16 .at16-entry .at16-kind{font-size:12px;font-weight:600;color:var(--sea)}
      .at16 .at16-entry[data-priority=high] .at16-kind{color:light-dark(#a34c0b,#fdbe81)}
      .at16 .at16-note{border-left:3px solid var(--sea);padding:5px 10px;background:var(--tint);overflow-wrap:anywhere}
      .at16 .at16-day{padding:8px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
      .at16 .at16-ack,.at16 .at16-refresh{color:var(--sea);font-size:12px;padding-block:2px}
      .at16 div.at16-settings{display:grid;gap:11px;padding:5px}
      .at16 .at16-settings label{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
      .at16 .at16-seen{opacity:.8}.at16 .at16-error{color:light-dark(#ab3737,#ffadad)}
      .at16 .at16-list{max-height:min(56vh,600px);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
      .at9 .at16 .at16-list{max-height:none;overflow:visible}
      .at16 :is(select,button):focus-visible{outline:2px solid var(--sea);outline-offset:1px}
    `
    // A team root and a private assistant own independent inboxes. The home
    // view combines team roots only. Private data requires choosing that source.
    function AttentionCenter({sources,open,native=false,changed}){
      const [expanded,expand]=useState(false),[filter,choose]=useState(''),[tab,view]=useState('alerts')
      const [result,publish]=useState(null),[issue,report]=useState(''),[busy,wait]=useState(false)
      const [day,pickDay]=useState(0),[onlyUnread,unreadOnly]=useState(false)
      const mounted=useRef(false),seq=useRef(0),lock=useRef(false)
      const available=sources.filter(s=>s.session)
      const selected=available.filter(s=>native||(!filter?!s.private:s.session===filter))
      const signature=JSON.stringify(selected.map(s=>[s.session,s.bindingId]))
      const rows=signature===result?.key?result.rows:[]
      const known=selected.reduce((n,s)=>n+(s.unread||0),0)
      const unread=expanded&&rows.length?rows.reduce((n,s)=>n+s.unread,0):known
      const link=(s,extra={})=>({session:s.session,bindingId:s.bindingId,...extra})
      const load=async(quiet=false)=>{
        if(lock.current||!mounted.current||quiet&&document.hidden)return
        const task=++seq.current
        if(!quiet)wait(true)
        try{
          const results=await Promise.allSettled(selected.map(async s=>{
            const r=await api('attention',link(s))
            if(r.session!==s.session||!r.settings||!Array.isArray(r.alerts)||!Array.isArray(r.daily))throw Error('当前会话已改变，请重新打开。')
            return {...r,source:s}
          }))
          if(!mounted.current||task!==seq.current)return
          const problem=results.find(r=>r.status==='rejected')
          report(problem?.reason?.message||'')
          const fresh=results.filter(r=>r.status==='fulfilled').map(r=>r.value)
          publish({key:signature,rows:fresh})
          if(fresh.some(r=>(r.settings.interval?r.unread:0)!==(r.source.unread||0)))changed?.()
        }finally{if(mounted.current&&task===seq.current)wait(false)}
      }
      useEffect(()=>{
        mounted.current=true
        if(expanded)load()
        return ()=>{mounted.current=false;seq.current++}
      },[signature,expanded])
      // Refresh one open panel after the native count changes. Never start
      // background scans for a source where the user switched them off.
      const stamp=JSON.stringify(selected.map(s=>s.unread||0))
      const lastStamp=useRef(stamp)
      useEffect(()=>{
        if(lastStamp.current!==stamp&&expanded&&!busy)load(true)
        lastStamp.current=stamp
      },[stamp])
      const act=async(row,action,extra)=>{
        if(lock.current||busy)return
        const current=++seq.current
        lock.current=true;wait(true);report('')
        try{
          const r=await api(action,link(row.source,extra))
          if(!mounted.current||current!==seq.current)return
          if(action==='attentionOpen'){
            if(r.task?.sourceSession!==row.session||r.task?.bindingId!==row.source.bindingId||
               r.thread!==extra.thread||r.run!==extra.run)throw Error('任务已变化，请刷新。')
            changed?.()
            await open(r)
          }else{
            if(r.session!==row.session)throw Error('工作区已变更，请刷新。')
            changed?.()
            publish({key:signature,rows:rows.map(a=>a.session===row.session?{...r,source:a.source}:a)})
          }
        }catch(e){if(mounted.current&&current===seq.current)report(e.message)}
        finally{lock.current=false;if(mounted.current&&current===seq.current)wait(false)}
      }
      if(!available.length)return null
      const alerts=rows.flatMap(r=>r.alerts.map(a=>({...a,row:r}))).sort((a,b)=>Number(a.seen)-Number(b.seen)||
        Number(['done','code'].includes(a.kind))-Number(['done','code'].includes(b.kind))||b.since-a.since)
      const items=alerts.filter(a=>!onlyUnread||!a.seen)
      const count=name=>rows.reduce((sum,r)=>sum+(r.counts?.[name]||0),0)
      const option=(value,name)=>h('option',{key:value,value},name)
      const tabBtn=(id,label)=>h('button',{type:'button',className:'at16-'+id,'aria-pressed':tab===id,onClick:()=>view(id)},label)
      const line=(a,i)=>{
        const call=action=>act(a.row,action,{token:a.token,thread:a.thread,run:a.run})
        return h('div',{key:a.token,className:'at16-entry'+(a.seen?' at16-seen':''),'data-priority':['blocked','approval','stalled','stopped'].includes(a.kind)?'high':'normal'},
          box('at16-row',h('span',{className:'at16-kind'},a.label),h('small',{className:'at16-fill'},native?'':a.row.source.label),
            h('small',null,format(a.since)),a.seen?h('small',null,'已读'):btn('标为已读',()=>call('attentionRead'),'at16-ack',busy)),
          btn(a.title+' ›',()=>call('attentionOpen'),'at16-title',busy),h('small',null,a.suggestion))
      }
      const setup=r=>{
        const settings=r.settings
        const select=(name,label,choices)=>h('label',null,label,h('select',{'aria-label':label,value:settings[name],disabled:busy,
          onChange:e=>act(r,'watchSettings',{revision:settings.revision,interval:settings.interval,slow:settings.slow,[name]:Number(e.target.value)})},
          ...choices.map(n=>option(n,n?n+' 分钟':'关闭自动巡检'))))
        return h('div',{key:r.session,className:'at16-settings'},!native&&h('strong',null,r.source.label),
          select('interval','巡检间隔',[0,1,5,15,30]),select('slow','执行较久提醒',[1,5,10,15,30,60]),
          h('small',null,'仅检查本会话创建的任务。关闭后可手动刷新。上次检查 '+format(settings.checked)))
      }
      const daily=r=>{
        const d=r.daily[day]
        if(!d)return null
        const status={interrupted:'中断',rejected:'驳回',blocked:'受阻',done:'交付'}
        return h('section',{key:r.session,className:'at16-day'},
          !native&&h('strong',null,r.source.label),
          box('at16-row',h('strong',null,d.deliveries.length+' 次交付'),h('small',null,d.problems.length+' 次中断或异常')),
          ...[...d.deliveries,...d.problems].sort((a,b)=>b.created-a.created).map((a,i)=>h('div',{key:i},
            h('small',null,format(a.created).split(' ').at(-1)+' · '+status[a.status]+' · '),a.title,
            h('small',null,a.round>1?' · 第 '+a.round+' 轮':'',a.archived?' · 已归档':''))),
          !d.deliveries.length&&!d.problems.length&&h('small',null,'当日没有交付或异常记录。'))
      }
      return h('section',{className:'at16','aria-label':'待处理中心'},
        h('style',null,attentionStyle),
        h('button',{type:'button',className:'at16-head','aria-expanded':expanded,disabled:busy,
          onClick:()=>{expand(!expanded);report('')}},
          h('svg',{viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:'M5 16v-6a7 7 0 0 1 14 0v6l2 2H3zM10 21h4'})),
          box('at16-fill','待处理中心'),unread>0&&h('span',{className:'at16-badge'},unread+' 未读'),
          h('small',null,expanded?'收起':'提醒与日报')),
        expanded&&box('at16-body',
          !native&&h('select',{'aria-label':'提醒来源',disabled:busy,value:filter,onChange:e=>{choose(e.target.value);report('')}},
            option('','全部工作区 · 团队会话'),...available.map(s=>option(s.session,s.label))),
          box('at16-row',box('at16-fill at16-tabs',tabBtn('alerts','提醒'),tabBtn('report','日报'),tabBtn('settings','巡检设置')),
            btn(busy?'检查中…':'刷新',()=>load(),'at16-refresh',busy)),
          issue&&h('div',{className:'at16-error',role:'alert'},issue),
          !selected.length&&h('small',null,'请先选择有效的会话。'),
          rows.length>0&&tab!=='settings'&&box('at16-row',h('small',{className:'at16-fill'},
            '当前执行 '+count('active')+' · 排队 '+count('queued')+' · 暂停 '+count('paused')+' · 待审批 '+count('approval')),
            tab==='alerts'&&h('label',null,h('input',{type:'checkbox',checked:onlyUnread,onChange:e=>unreadOnly(e.target.checked)}),' 只看未读')),
          rows.length>0&&tab==='alerts'&&box('at16-list',...items.map(line),!items.length&&h('small',null,onlyUnread?'已全部阅读。':'当前没有待处理的提醒。')),
          rows.length>0&&tab==='report'&&h(React.Fragment,null,
            h('select',{'aria-label':'日报日期',value:day,onChange:e=>pickDay(Number(e.target.value))},
              ...rows[0].daily.map((d,i)=>option(i,d.day+(i===0?' · 今天':i===1?' · 昨天':'')))),
            box('at16-list',...rows.map(daily)),box('at16-note','下一步建议 · ',alerts.find(a=>!a.seen)?.suggestion||rows[0].next)),
          tab==='settings'&&box('at16-list',...rows.map(setup),
            h('small',null,'本机自动巡检不调用模型，不发送外部通知。团队与私聊的设置分开保存。'))))
    }
    function WorkspaceManager({profiles,renderFactorySlot,open,createTeam}){
      const [data,setData]=useState(null),[error,report]=useState(''),[busy,setBusy]=useState(false)
      const [mode,show]=useState(''),[picker,pick]=useState(false),[workspaceId,choose]=useState('')
      const [team,select]=useState(''),[ack,confirm]=useState(false)
      const anchor=useRef(null),epoch=useRef(0),alive=useRef(true),lock=useRef(false)
      const teams=profiles.filter(p=>p.kind==='team'),spaces=data?.workspaces||[]
      const bindings=(data?.bindings||[]).filter(b=>b.active)
      const profile=id=>profiles.find(p=>p.id===id)
      const entry=spaces.find(w=>w.id===workspaceId)
      const previous=bindings.find(b=>b.workspaceId===workspaceId)
      const target=profile(team)
      const switching=!!previous&&!!team&&previous.team!==team
      const load=async(chosen='')=>{
        const ticket=++epoch.current
        try{
          const next=await api('workspaceInfo')
          if(!alive.current||ticket!==epoch.current)return
          setData(next);report('');confirm(false)
          if(chosen){
            if(!next.workspaces?.some(w=>w.id===chosen))throw Error('DSH 工作区列表已变化，请刷新后重新选择。')
            choose(chosen);confirm(false)
            const bound=next.bindings?.find(b=>b.workspaceId===chosen&&b.active)
            if(bound)select(bound.team)
          }
        }catch(e){if(alive.current&&ticket===epoch.current)report(e.message)}
      }
      useEffect(()=>{
        alive.current=true;load()
        return ()=>{alive.current=false;epoch.current++}
      },[profiles])
      useEffect(()=>{
        if(mode||!bindings.length)return
        const timer=setInterval(()=>{if(!document.hidden&&!lock.current)load()},30000)
        return ()=>clearInterval(timer)
      },[mode,bindings.length])
      const start=(kind,wid='',id='')=>{
        report('');show(kind);pick(kind==='new');confirm(false);choose(wid)
        select(id||teams[0]?.id&&teams.length===1&&teams[0].id||'')
        if(kind==='existing')load()
      }
      const run=async fn=>{
        if(lock.current)return
        lock.current=true;setBusy(true);report('')
        try{
          const destination=await fn()
          if(!alive.current)return
          const sid=destination?.sessionId||destination?.session
          if(!sid)throw Error('未能打开工作区会话，请刷新后重试。')
          fire('entered',{session:sid});open(sid)
        }catch(e){
          if(alive.current){await load();report(e.message)}
        }finally{lock.current=false;if(alive.current)setBusy(false)}
      }
      const go=(id,kind)=>run(()=>{
        const b=bindings.find(v=>v.workspaceId===id)
        if(!b)throw Error('工作区已变化，请重新选择。')
        return api('openWorkspace',{workspaceId:id,kind,team:b.team,revision:b.revision,bindingId:b.id})
      })
      const bind=()=>run(async()=>{
        if(!entry||!target||switching&&!ack)throw Error('请确认工作区和团队。')
        const result=await api('bindWorkspace',{workspaceId,team,...(previous?{revision:previous.revision}:{})})
        fire('profiles',{});return result
      })
      const canPick=typeof renderFactorySlot==='function'
      const pickerView=canPick&&renderFactorySlot('workspace.picker',{
        open:picker,anchorRef:anchor,selectedId:workspaceId||undefined,
        onPick:id=>{pick(false);show('new');choose('');load(id)},onClose:()=>pick(false)
      },{fallback:picker?box('at10-summary','当前 DSH 未加载目录选择器。可以绑定下方已有工作区，或先在 DSH 侧栏添加目录。'):null})
      return h('section',{className:'at10-manager','aria-label':'团队工作区'},
        h('style',null,workspaceStyle),
        box('at10-top',
          box('at-fill',h('h2',null,'团队工作区'),hint('同一个团队可用于不同目录。会话和任务按工作区分开。')),
          box('at10-buttons',
            h('button',{type:'button',ref:anchor,className:'primary at10-create',disabled:busy,onClick:()=>start('new')},'新建团队工作区'),
            btn('绑定已有工作区',()=>start('existing'),'border at10-bind',busy))),
        pickerView,
        mode&&box('at10-form',
          h('label',null,'DSH 工作区',opts([['','选择工作区'],...spaces.map(w=>[w.id,w.name+' · '+w.path])],workspaceId,id=>{
            choose(id);confirm(false);report('')
            const b=bindings.find(v=>v.workspaceId===id)
            if(b)select(b.team)
          },'选择工作区')),
          h('label',null,'固定团队',opts([['','选择团队'],...teams.map(t=>[t.id,t.name])],team,id=>{select(id);confirm(false)},'选择团队')),
          box('at10-note',
            entry?box('at10-path',glyph('folder'),entry.path):box('at10-path',canPick?'可从 DSH 选取目录或选择已登记的工作区。':'请先在 DSH 侧栏添加目录，再刷新工作区。'),
            target&&box('at10-path',glyph('team'),target.name+' · '+(profile(target.leader)?.name||'负责人')+' 负责 · '+target.members.length+' 人'),
            target?.assistant&&box('at10-path','私聊助手 · '+(profile(target.assistant)?.name||'档案不可用')),
            box('at10-path','沿用 DSH 与成员的工具权限。任务各自保存资料和产物，绑定不会授予额外写入权限。'),
            !teams.length&&btn('先新建团队',createTeam,'at10-quick'),
            canPick&&btn('从 DSH 选择或添加目录',()=>pick(true),'at10-quick')),
          switching&&h('label',{className:'at10-switch'},h('input',{type:'checkbox',checked:ack,onChange:e=>confirm(e.target.checked)}),
            '确认把此工作区从「'+(profile(previous.team)?.name||'原团队')+'」切换到「'+target?.name+'」。旧会话将保留。'),
          box('at10-confirmRow',btn('刷新工作区',()=>load(),'at10-quick',busy),
            box('at10-buttons',btn('取消',()=>{show('');pick(false);report('')},'border',busy),
              btn(previous&&!switching?'打开团队会话':switching?'确认切换团队':'确认绑定并打开',
                previous&&!switching?()=>go(workspaceId,'team'):bind,'primary at10-confirm',busy||!entry||!target||switching&&!ack)))),
        error&&h('div',{role:'alert',className:'at-error'},error),
        !data&&!error&&box('at10-summary','正在读取工作区…'),
        !!bindings.length&&!mode&&h(AttentionCenter,{key:bindings.map(b=>[b.id,b.session,b.assistantSession].join('/')).join('|'),
          changed:()=>load(),sources:bindings.flatMap(b=>{
            const label=(spaces.find(w=>w.id===b.workspaceId)?.name||'工作区')+' · '+b.name
            return [{session:b.session,bindingId:b.id,label,unread:b.unread},
              {session:b.assistantSession,bindingId:b.id,private:true,label:label+' · 私聊',unread:b.privateUnread}]
          }),
          open:async res=>{
            const session=res.sessionId||res.session||res.task.sourceSession
            fire('entered',{session})
            await open(session)
          }}),
        data&&!bindings.length&&!mode&&box('at10-summary','还没有绑定的工作区。选择目录和团队后即可打开团队会话。'),
        ...bindings.map(b=>{
          const w=spaces.find(v=>v.id===b.workspaceId),name=w?.name||b.name||'工作区',p=profile(b.team)
          return h('article',{key:b.id,className:'at10-bound'},
            box('at-fill',h('strong',null,name),tag(p?.name||'原团队',true),box('at10-path',glyph('folder'),w?.path||b.workspace),
              box('at10-path',p?'负责人 · '+(profile(p.leader)?.name||'已停用')+'　助手 · '+
                (b.assistantEnabled===false?'已停用':b.assistantName||profile(p.assistant||p.leader)?.name||'不可用'):'原团队不可用，请重新选择。')),
            box('at10-buttons',
              btn('团队会话',()=>go(b.workspaceId,'team'),'border at10-group',busy||!p),
              btn('私聊助手',()=>go(b.workspaceId,'assistant'),'border at10-private',busy||!p||b.assistantEnabled===false),
              btn('更换团队',()=>start('existing',b.workspaceId,b.team),'at10-quick',busy)))
        }))
    }
    function Panel({open,openWorkspace,enterNative,renderFactorySlot,initialView,routeSession,initialRoom,initialMember,initialMenu,initialProject,initialTeam,close}) {
      const [data,setData]=useState({profiles:[],models:[],threads:[],peers:[]})
      const [view,setView]=useState(initialView||'agent'),[draft,setDraft]=useState(null),[chat,setChat]=useState(null)
      const [recipient,setRecipient]=useState(null),[menu,setMenu]=useState(false)
      const teamEditor=useRef(null),stream=useRef(null),follow=useRef(true)
      const [room,setRoom]=useState(null),[teamText,setTeamText]=useState('')
      const [error,setError]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false)
      const [text,setText]=useState(''),[image,setImage]=useState(null),[target,setTarget]=useState('')
      const [query,setQuery]=useState(''),[confirm,setConfirm]=useState(false)
      const bottom=useRef(null),files=useRef(null),docs=useRef(null)
      const [file,setFile]=useState(null)
      const [mode,setMode]=useState('work'),[approval,setApproval]=useState(false)
      const [note,setNote]=useState(null),[rate,setRate]=useState({}),[pin,setPin]=useState(''),[link,setLink]=useState('')
      const [extra,setExtra]=useState(''),[feedback,setFeedback]=useState(''),[focus,setFocus]=useState('all'),[qqText,setQqText]=useState('')
      const [qqFile,setQqFile]=useState(''),[peer,setPeer]=useState(''),[preview,setPreview]=useState(null)
      const [tab,setTab]=useState('all'),[search,setSearch]=useState(null),[sheet,setSheet]=useState(null)
      const [reason,setReason]=useState(''),[drawer,setDrawer]=useState(''),[collapsed,setCollapsed]=useState({})
      const [approvalMemo,setApprovalMemo]=useState('')
      const [treeRows,setTreeRows]=useState([]),[batchText,setBatchText]=useState(''),[workers,setWorkers]=useState([])
      const [parallel,setParallel]=useState(3),[taskFilter,setTaskFilter]=useState('all')
      const [nativeBoard,setNativeBoard]=useState(false)
      const pendingDirect=useRef(null),nextRow=useRef(0)
      const workRef=useRef(null),revision=useRef(0),pageUpload=useRef(null)
      const inTeam=!draft&&!!(room||chat?.snapshot?.kind==='team'&&chat.origin!=='QQ')
      const closeSheet=()=>{setSheet(null);setReason('')}
      const resetWorkspace=()=>{
        closeSheet();setDrawer('');setSearch(null);setTab('all');setApprovalMemo('')
        setTreeRows([]);setBatchText('');setWorkers([]);setParallel(3);setNativeBoard(false);setTaskFilter('all');pendingDirect.current=null
      }
      useEffect(()=>{
        if(!inTeam||!feedback||sheet)return
        const timer=setTimeout(()=>setFeedback(''),5500)
        return ()=>clearTimeout(timer)
      },[inTeam,feedback,sheet])
      useEffect(()=>{
        if(!inTeam||!stream.current)return
        follow.current=(tab==='all'||tab==='peer')&&!search&&!nativeMode(mode)
        stream.current.scrollTop=follow.current?stream.current.scrollHeight:0
      },[inTeam,tab,search,chat?.id,room?.id,mode])
      const {profiles,threads,models}=data
      const find=id=>profiles.find(p=>p.id===id)
      const avatar=(a,size=40)=>a.kind==='team'?box('at-avatar group',h(Icon,{size:22})):face({...a,avatar:find(a.id)?.avatar},size)
      const agents=profiles.filter(p=>p.kind==='agent')
      const modelOf=a=>models.find(m=>route(m)===route(a))
      // A bound task can only be inspected or changed through its own DSH
      // session (or its verified source). Do not carry that route into legacy chats.
      const bound=!!routeSession&&chat?.id===initialProject
      const quick=bound&&!chat?.window,archived=bound&&!!chat?.window?.archived
      const detailOf=id=>api('detail',{id,...(routeSession&&id===initialProject?{session:routeSession}:{})})
      const windowParams=()=>bound?{session:routeSession,run:chat.run,windowRevision:chat.window?.windowRevision??chat.window?.revision}:{}
      const reload=async()=>{const list=await api('list');setData(list);setReady(true);return list}
      const action=async fn=>{
        if(busy)return
        revision.current++
        setBusy(true);setError('')
        try{await fn()}catch(e){setError(e.message)}finally{revision.current++;setBusy(false)}
      }
      useEffect(()=>{action(async()=>{
        if(initialTeam){
          setView('team')
          const list=await reload()
          const item=list.profiles.find(a=>a.kind==='team'&&a.id===initialTeam)
          if(!item)throw Error('未找到该团队。')
          edit(item);return
        }
        if(initialProject){
          setView('log')
          const d=await detailOf(initialProject)
          setChat(d)
          if(d.native){setTab('tasks');follow.current=false}
        }else if(initialRoom){
          setView('team')
          setRoom(await api('team',{id:initialRoom}))
          if(initialMember){setRecipient(initialMember);setTeamText('@'+initialMember.name+' ')}
          if(initialMenu)setMenu(true)
        }
        await reload()
      })},[])
      useEffect(()=>{
        if(stream.current&&follow.current)stream.current.scrollTop=stream.current.scrollHeight
      },[room?.id,room?.messages?.length,room?.status,chat?.id,chat?.messages?.length,chat?.status])
      useEffect(()=>{
        if(!currentRun(chat?.status)||busy)return
        let closed=false,timer
        const poll=async()=>{
          try{
            const token=revision.current,d=await detailOf(chat.id)
            if(closed||token!==revision.current)return
            setChat(d)
            if(!['running','approval','recovering'].includes(d.status)){await reload();return}
          } catch(e){if(!closed)setError(e.message)}
          if(!closed)timer=setTimeout(poll,1200)
        }
        timer=setTimeout(poll,650)
        return ()=>{closed=true;clearTimeout(timer)}
      },[chat?.id,chat?.status,busy])
      useEffect(()=>{
        if(!room?.id||busy)return
        let closed=false,timer
        const poll=async()=>{
          try{
            const token=revision.current,d=await api('team',{id:room.id})
            if(closed||token!==revision.current)return
            setRoom(d)
          }catch(e){if(!closed)setError(e.message)}
          if(!closed)timer=setTimeout(poll,2000)
        }
        timer=setTimeout(poll,2000)
        return ()=>{closed=true;clearTimeout(timer)}
      },[room?.id,busy])
      // Refresh sleeping sessions on idle projects too, without polling inactive browser tabs.
      useEffect(()=>{
        if(!inTeam||busy||!chat?.id||currentRun(chat.status)||!chat.links?.some(l=>l.power))return
        let closed=false,loading=false
        const refresh=async()=>{
          if(loading||document.hidden)return
          loading=true
          const token=revision.current
          try{
            const d=await detailOf(chat.id)
            if(!closed&&token===revision.current)setChat(d)
          }catch{/* Users can refresh explicitly if a background refresh failed. */}
          finally{loading=false}
        }
        const handle=setInterval(refresh,60000)
        document.addEventListener('visibilitychange',refresh)
        return ()=>{closed=true;clearInterval(handle);document.removeEventListener('visibilitychange',refresh)}
      },[inTeam,busy,chat?.id,chat?.status,!!chat?.links?.some(l=>l.power)])
      useEffect(()=>{setApprovalMemo('')},[chat?.waiting?.slot,room?.waiting?.slot])
      useEffect(()=>{if(chat?.messages?.length)bottom.current?.scrollIntoView({block:'nearest'})},[chat?.messages?.length,chat?.id])
      const reset=()=>{resetWorkspace();setMenu(false);setRecipient(null);follow.current=true;setMode('work');setNote(null);setExtra('');setFeedback('');setFocus('all');setApproval(false);setText('');setImage(null);setFile(null);setTarget('');setConfirm(false);setError('');setQuery('');setQqText('');setQqFile('');setTeamText('');setPeer('');setPreview(null)}
      const back=next=>{reset();setRoom(null);setDraft(null);setChat(null);setView(next);action(reload)}
      const edit=p=>{reset();setDraft(p)}
      const create=kind=>edit(kind==='team'?{kind,name:'',members:[],leader:'',role:''}:{kind:'agent',name:'',role:'',provider:'',model:'',effort:'',enabled:true,channel:'web'})
      const change=patch=>setDraft(d=>({...d,...patch}))
      const newChat=p=>{
        reset()
        setRoom(null)
        const group=p.kind==='team'
        const members=group?p.members.map(m=>({...find(m.id),duty:m.duty})):[p]
        setChat({owner:p.id,messages:[],links:[],snapshot:{...p,agents:members,leader:group?p.leader:p.id}})
      }
      const openTeam=p=>action(async()=>{const d=await api('team',{id:p.id});reset();setChat(null);setRoom(d)})
      const sendTeam=()=>action(async()=>{
        if(!teamText.trim()||['running','approval','recovering'].includes(room.status))return
        await api('teamchat',{id:room.id,text:teamText,target:recipient?.id,targetName:recipient?.name,image,file})
        follow.current=true;setTab('all');setSearch(null);setRecipient(null);setMenu(false);setTeamText('');setImage(null);setFile(null)
        requestAnimationFrame(()=>teamEditor.current?.focus())
        setRoom(await api('team',{id:room.id}))
      })
      const roomAction=(name,params={})=>action(async()=>{
        await api(name,{id:room.thread,run:room.run,slot:room.waiting?.slot,...params})
        setExtra('');setApprovalMemo('');closeSheet()
        setRoom(await api('team',{id:room.id}))
        await reload()
      })
      const resume=id=>action(async()=>{
        const d=await detailOf(id);reset();setRoom(null);setChat(d)
        if(d.native){setTab('tasks');follow.current=false}
      })
      const save=()=>action(async()=>{await api('save',{profile:draft});changes.dispatchEvent(new Event('profiles'));await reload();setView(draft.kind);setDraft(null)})
      const remove=()=>action(async()=>{await api('remove',{profile:draft});changes.dispatchEvent(new Event('profiles'));await reload();setDraft(null);setConfirm(false)})
      const send=(plan=null)=>action(async()=>{
        if(!text.trim()||currentRun(chat.status))return
        const special=nativeMode(mode)
        if(special&&(!plan||chat.id||chat.snapshot.kind!=='team'))throw Error('请在新建团队任务中配置执行模式。')
        const {id}=await api('start',{owner:chat.owner,thread:chat.id,text,file,mode,approval,
          ...(special?plan:{image,target:recipient?.id||target,targetName:recipient?.name})})
        if(recipient)setTarget('')
        if(inTeam){setApprovalMemo('');setExtra('')}
        follow.current=!special;setTab(special?'tasks':'all');setSearch(null)
        if(special){setMode('work');setTreeRows([]);setWorkers([]);setBatchText('');setParallel(3);setNativeBoard(false)}
        setRecipient(null);setMenu(false);setText('');setImage(null);setFile(null)
        setChat(await detailOf(id))
        await reload()
      })
      const attach=file=>action(async()=>{
        if(!file)return
        if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type)||file.size>6291456)return setError('请选择 6 MB 以内的 PNG、JPEG、WebP 或 GIF 图片')
        const data=await readAttachment(file)
        setImage({mediaType:file.type,name:file.name,data})
      })
      const alert=error&&h('div',{role:'alert',className:'at-error'},error)
      const uploads=useRef(null)
      const number=(label,v,onChange,placeholder='0 表示不限')=>field(label,h('input',{type:'number',inputMode:'decimal',value:v??'',min:0,placeholder,onChange:e=>onChange(e.target.value)}))
      const section=(title,...body)=>h('details',{className:'at-section'},h('summary',null,title),box('at-stack',...body))
      const saveRate=()=>action(async()=>{await api('price',rate);await reload();setFeedback('计价与预算已更新')})
      const update=(name,p={})=>action(async()=>{
        const body={id:chat.id,run:chat.run,slot:chat.waiting?.slot,round:chat.collab?.round,revision:chat.collab?.revision,...p,...windowParams()}
        if(name==='direct'||bound&&name==='intervene'){
          const key=JSON.stringify([body.id,body.run,body.round,body.agent,body.text])
          if(pendingDirect.current?.key!==key)pendingDirect.current={key,id:newMessageId()}
          body.requestId=pendingDirect.current.id
        }
        try{
          if(archived)throw Error('本任务已归档，请在来源会话中恢复。')
          if(bound&&!quick&&(name==='direct'||name==='intervene')){
            await api('followTask',{...body,thread:chat.id,target:body.agent})
          }else await api(name,body)
        }
        catch(e){
          if(['control','direct','approve','rework','hold','retryNative'].includes(name)){
            try{setChat(await detailOf(chat.id))}catch{/* Preserve the original operation error. */}
          }
          throw e
        }
        if(name==='direct'||bound&&name==='intervene')pendingDirect.current=null
        if(['direct','intervene','approve'].includes(name)){
          if(inTeam&&chat.waiting)setApprovalMemo('')
          else {setExtra('');setRecipient(null)}
          setMenu(false);setSearch(null);setTab('all');follow.current=true
        }
        if(['stop','resume','rework','hold','control','retryNative'].includes(name))closeSheet()
        if(name==='approve'&&chat.native){setTab('tasks');follow.current=false}
        if(name==='direct')setFeedback('已提交补充，可在消息下方查看投递进度。')
        if(name==='control'){
          setFeedback(p.op==='scopes'?'写入范围已更新':'任务分工已更新')
          setApprovalMemo('')
        }
        if(name==='retryNative'){setFeedback('已提交重试');setTaskFilter('all');setTab('tasks');setSearch(null)}
        if(name==='rework')setFeedback('已提交返工，将重新执行受影响的步骤')
        if(name==='hold')setFeedback(p.paused?'已请求暂停，正在进行的调用会先完成':'已解除暂停')
        const d=await detailOf(chat.id);setChat(d)
        if(name==='memo'){setNote(null);setFeedback('项目记忆已保存')}
        if(name==='intervene')setFeedback(bound?'已提交到本任务。':'已记录补充，下个步骤将读取')
        await reload()
      })
      const power=(session,op)=>action(async()=>{
        await api('power',{session,op})
        if(room)setRoom(await api('team',{id:room.id}))
        else setChat(await detailOf(chat.id))
        setFeedback(op==='wake'?'会话已唤醒':'会话已休眠，收到任务时会自动唤醒。')
      })
      const uploadFile=(f,first=false)=>action(async()=>{
        if(!f)return
        if(f.size>6291456)throw Error('单个上传文件不能超过 6 MB')
        const data=await readAttachment(f)
        if(first){setFile({name:f.name,data});return}
        const result=await api('upload',{id:room?.thread||chat.id,file:{name:f.name,data},...windowParams()})
        if(room)setRoom(await api('team',{id:room.id}))
        else setChat(await detailOf(chat.id))
        setFeedback('已上传至 '+result.name)
      })
      const download=path=>action(async()=>{
        const file=await api('download',{id:room?.thread||chat.id,path,...windowParams()})
        const el=document.createElement('a')
        const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}))
        el.href=url;el.download=file.name;el.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
      })
      function events(rows){
        return rows?.length?box('at-scroll',rows.map(r=>h('div',{key:r.id,className:'at-item'},line(row(tag(r.action),hint(find(r.actor)?.name||r.actor)),hint(format(r.ts))),r.detail&&hint(r.detail),r.thread&&threads.some(t=>t.id===r.thread)&&!chat&&btn('查看任务',()=>resume(r.thread),'border')))):hint('暂无操作记录')
      }
      function budget(){
        const {usage:u}=data
        const group=(title,values)=>box('at-box',h('h3',null,title),
          !values.length&&hint('模型回报 Token 用量后，这里会开始统计。'),
          values.map(v=>h('div',{className:'at-item',key:v.id||route(v)},
            h('strong',null,v.id?find(v.id)?.name||'已删除档案':v.provider+' / '+v.model),
            line(tag(v.tokens.toLocaleString()+' tokens',true),hint(v.calls+' 次 · '+(v.unpriced?'含未计价请求':'已计价')+' ¥'+Number(v.fee||0).toFixed(5))),
            hint('输入 '+v.input+' · 输出 '+v.output))))
        return box('at-stack',
          box('at-grid',group('按智能体',u.agents),group('按团队',u.owners.filter(v=>find(v.id)?.kind==='team')),group('按模型',u.models)),
          box('at-box at-stack',h('h2',null,'模型计价与累计预算'),
            hint('按每百万 Token 录入人民币单价。未录入时只统计用量。新单价仅影响之后的请求，缓存按输入计。预算在下一次调用前检查，已发出的请求可能超出限额。'),
            opts([['','选择要配置的模型'],...models.map(m=>[route(m),m.providerName+' / '+m.name])],rate.model?route(rate):'',v=>{
              const m=models.find(x=>route(x)===v)
              setRate(m?{model:m.model,provider:m.provider,...u.prices.find(x=>route(x)===v)}:{});setFeedback('')
            },'选择要配置的模型'),
            rate.model&&box('at-split',...[['输入单价','inRate'],['输出单价','outRate'],['累计 Token 上限','budget'],['累计费用上限（元）','costLimit']].map(([label,key])=>number(label,rate[key],v=>setRate({...rate,[key]:v}),key.endsWith('Rate')?'未计价':'0 表示不限'))),
            rate.model&&row(btn('保存计价与预算',saveRate,'primary',busy),hint(feedback))),
          section('操作审计 · 最近 200 条',events(u.events)))
      }
      function qqPage(){
        return box('at-stack',
          box('at-box at-stack',line(h('h2',null,'绑定 QQ 会话'),tag(data.bridge?'QQ 转接已加载':'QQ 转接未加载',data.bridge)),
            !data.bridge&&hint('请检查 QQ 机器人是否启用，以及本地转接脚本是否安装。'),
            h('p',null,'使用已获机器人授权的 QQ 账号，发送「!团队 配对」。群内请先 @机器人。输入收到的 10 位配对码，选择一位 QQ 机器人智能体、智能体或团队。'),
            hint('选择「QQ 机器人」类型的智能体后，直接在 QQ 里发消息即可对话，回复会自动发回 QQ，不需要 !团队 前缀；普通智能体和团队继续使用下方 !团队 指令。'),
            hint('只为你信任的账号配对。此授权允许调用所选档案的模型和工具，群内回复对群成员可见。请确认该档案的长期记忆适合分享。'),
            box('at-split',field('一次性配对码',input(pin,setPin,'5 分钟内有效',10)),
              field('授权范围',opts([['','请选择'],...profiles.filter(p=>p.enabled!==false).map(p=>[p.id,(p.kind==='team'?'团队 · ':p.channel==='qq'?'QQ 机器人 · ':'智能体 · ')+p.name])],link,setLink,'授权范围'))),
            row(btn('确认授权',()=>action(async()=>{const d=await api('bind',{code:pin,owner:link});setFeedback('已绑定 '+d.alias);setPin('');await reload()}),'primary',busy||pin.length!==10||!link),hint(feedback))),
          box('at-box',h('h3',null,'已绑定会话'),!data.peers.length&&hint('尚未向 QQ 授权任何档案。'),
            data.peers.map(p=>h('div',{key:p.peer,className:'at-item'},line(box('at-fill',h('strong',null,p.alias),hint(p.owners.map(id=>find(id)?.name).join('、'))),
              p.thread&&btn('查看 QQ 会话',()=>resume(p.thread),'border',busy),
              btn('解除授权',()=>action(async()=>{await api('unlink',{peer:p.peer});setFeedback('已解除授权');await reload()}),'danger',busy))))),
          box('at-box at-stack',h('h3',null,'QQ 指令'),...['!团队 列表','!团队 使用 研发组','!团队 新建 识别截图并修复问题','!团队 继续 补充测试','!团队 讨论 给出可选方案','!团队 @开发 检查接口','!团队 补充 不修改数据库','!团队 进度','!团队 批准 编号','!团队 拒绝 编号','!团队 停止','!团队 恢复','!团队 解绑'].map(x=>h('code',null,x))))
      }
      function grants(a){
        const tokens=(key,label,placeholder,picks)=>box('at-stack',
          field(label,input(Array.isArray(a[key])?a[key].join(', '):a[key]||'',v=>change({[key]:v}),placeholder,3000)),
          box('at-row',...picks.slice(0,48).map(name=>{
            const list=String(a[key]||'').split(/[\s,，]+/).filter(Boolean)
            const on=list.includes(name)
            return btn((on?'✓ ':'＋ ')+name,()=>change({[key]:on?list.filter(x=>x!==name):[...list,name]}),on?'at-green':'border')
          })))
        return box('at-box at-stack',h('h3',null,'工具和技能权限'),
          opts([['none','仅对话和图片'],['read','基础只读工具'],['custom','自定义工具清单'],['inherit','沿用 DSH 工具权限']],a.policy||'read',policy=>change({policy}),'工具权限'),
          check('担任负责人时允许委派成员',a.policy!=='none'&&(a.allowDelegate??(a.policy==='inherit')),allowDelegate=>change({allowDelegate}),a.policy==='none'),
          hint('团队委派会生成独立任务。托管会话禁用原生 QQ 发送工具，外发文字须在 Web 预览确认。'),
          hint('权限实时生效。只读模式允许读取任务文件、搜索和项目内成员问答。开放终端或继承 DSH 时，工具可能访问任务目录外的文件。'),
          a.policy==='custom'&&tokens('tools','允许的工具','工具名，用逗号分隔',[...new Set(['read','read_image','glob','grep','edit','write','pwsh','bash','web_search','web_fetch','team_send','team_inbox','team_reply',...(data.tools||[]).filter(t=>!t.startsWith('mcp__')&&t!=='skill'&&t!=='run_code')])]),
          a.policy!=='none'&&section('Skills 与 MCP',
            check('允许 DSH 已启用的全部技能',a.skillMode==='inherit',v=>change({skillMode:v?'inherit':'selected'})),
            a.skillMode!=='inherit'&&tokens('skills','允许的技能','填写 DSH 技能名称，空白表示不允许',data.skills||[]),
            check('允许 DSH 已启用的全部 MCP 工具',a.mcpMode==='inherit',v=>change({mcpMode:v?'inherit':'selected'})),
            a.mcpMode!=='inherit'&&tokens('mcp','允许的 MCP 服务或具体工具','服务名或 mcp__服务名__工具名',(data.tools||[]).filter(x=>x.startsWith('mcp__')))))
      }
      function workflow(){
        const nodes=chat.stages||[]
        const done=nodes.filter(n=>n.state==='done').length
        const pending=chat.status==='approval',running=chat.status==='running'
        return box('at-stack',
          box('at-box at-stack',
            line(h('h3',null,'本轮工作流'),row(tag(chat.origin),tag(done+' / '+nodes.length+' 步'),btn('更新',()=>resume(chat.id),'border',busy))),
            nodes.length>0&&h('progress',{value:done,max:nodes.length,'aria-label':'执行进度'}),
            running&&chat.heartbeat&&hint('最近心跳 · '+format(chat.heartbeat)),
            nodes.map((n,i)=>h('div',{key:n.slot,className:'at-node'},line(row(tag((i+1)+' · '+n.phase),
              h('strong',null,n.claimed===false?'待认领':n.name),hint(n.model)),tag(stepState(n),n.state==='done')),
              n.todo&&hint(n.todo),n.after?.length>0&&hint('依赖 '+n.after.join('、')),n.attempt>1&&hint('尝试 '+n.attempt+' 次'),
              metrics(n)&&hint(metrics(n)),failureOf(n)&&hint(failureOf(n)))),
            !archived&&chat.resumable&&!chat.native?.canRetry&&row(btn('从未完成步骤恢复',()=>update('resume'),'border',busy),hint('请先检查上次失败步骤有无已执行的写入操作。'))),
          section('项目记忆与文件 · '+(chat.files?.length||0),
            field('项目记忆',input(note??chat.memory,setNote,'仅在这个任务中共享',12000,true)),
            row(btn('保存记忆',()=>update('memo',{text:note}),'border',busy||archived||note===null),hint(feedback)),
            hint(chat.cwd),h('input',{type:'file',ref:uploads,hidden:true,onChange:e=>{uploadFile(e.target.files[0]);e.target.value=''}}),
            row(btn('上传到共享目录',()=>uploads.current.click(),'border',busy||archived),hint('单个文件最大 6 MB，不覆盖同名文件。')),
            chat.files?.map(f=>h('div',{key:f.path},line(box('at-fill',f.path,hint(Math.ceil(f.size/1024)+' KB')),btn('下载',()=>download(f.path),'border',busy||f.size>16777216))))),
          section('执行与工具审计',events(chat.audit)),
          !inTeam&&(pending||running)&&box('at-box at-stack',
            h('h3',null,pending?chat.waiting?.title:'人工介入'),
            hint('补充会在下一个模型步骤加入。若需改变正在执行的操作，请先停止。'),
            input(extra,setExtra,pending?'审批备注或补充要求':'补充本轮要求',3000,true),
            row(btn('补充要求',()=>update('intervene',{text:extra}),'border',busy||!extra.trim()),
              pending&&btn('批准',()=>update('approve',{yes:true,note:extra}),'primary',busy),
              pending&&btn('拒绝',()=>update('approve',{yes:false,note:extra}),'danger',busy),hint(feedback))))
      }
      function editor(){
        const a=draft,team=a.kind==='team',info=modelOf(a),label=team?'团队':'智能体'
        const roster=team?a.members:[]
        const affected=profiles.filter(p=>p.members?.some(m=>m.id===a.id))
        const assisting=profiles.filter(p=>p.kind==='team'&&p.assistant&&p.assistant===a.id)
        const assistant=team&&agents.find(p=>p.id===(a.assistant||a.leader))
        const toggle=(p,yes)=>{
          const members=yes?[...roster,{id:p.id,duty:''}]:roster.filter(m=>m.id!==p.id)
          change({members,leader:members.some(m=>m.id===a.leader)?a.leader:(members[0]?.id||'')})
        }
        return box('at-form',
          line(h('h1',null,(a.id?'编辑':'新建')+label),btn('取消',()=>back(view),'border',busy)),
          !team&&h(PortraitEditor,{agent:a,change,report:setError}),
          field(label+'名称',input(a.name,name=>change({name}),team?'例如，产品研发组':'例如，视觉分析师')),
          field(team?'团队职责（可选）':'角色与工作要求（可选）',input(a.role,role=>change({role}),'说明擅长的工作、交付要求或需要注意的事项',team?3000:5000,true)),
          !team&&field('接入渠道',opts([['web','普通智能体（Web）'],['qq','QQ 机器人']],a.channel==='web'||!a.channel?'web':a.channel,v=>change({channel:v}),'接入渠道')),
          !team&&a.channel==='qq'&&hint('保存后到「QQ 接入」用配对码绑定到这位智能体。绑定后 QQ 消息直接进入对话并自动回复，无需 !团队 前缀；在对话里还可以把文字发送到 QQ。'),
          team?box('at-box',line(h('h2',null,'固定成员'),tag(roster.length+' 人')),
            hint('勾选成员，指定一位负责人。成员沿用自己的模型。'),
            agents.map(p=>{
              const member=roster.find(m=>m.id===p.id)
              return h('div',{className:'at-item',key:p.id},
                line(check(p.name,member,yes=>toggle(p,yes),!p.enabled&&!member),tag(p.enabled?p.model:'已停用'),member&&h('label',null,h('input',{type:'radio',name:'lead',checked:a.leader===p.id,onChange:()=>change({leader:p.id})}),'负责人')),
                member&&input(member.duty,duty=>change({members:roster.map(m=>m.id===p.id?{...m,duty}:m)}),'团队内分工（可选）',500))
            }),!agents.length&&hint('请先创建智能体。')):h(React.Fragment,null,
              field('绑定 DSH 模型',opts([['','请选择模型'],...models.map(m=>[route(m),m.providerName+' / '+m.name+(m.image?' · 支持图片':'')])],info?route(info):'',v=>{
                const m=models.find(x=>route(x)===v)
                change({provider:m?.provider||'',model:m?.model||'',vision:!!m?.image && a.vision,effort:''})
              },'绑定模型')),
              a.model&&!info&&hint('原模型 '+a.model+' 不可用，请在 DSH 设置中检查提供商。'),
              info&&row(tag(info.model),tag(info.image?'可接收图片':'未声明图片能力',info.image)),
              info?.efforts.length>0&&field('推理强度',opts([['','模型默认'],...info.efforts.map(e=>[e.id,e.name])],a.effort,v=>change({effort:v}),'推理强度')),
              check('优先交给这位成员识别团队图片',a.vision,v=>change({vision:v}),!info?.image),
              check('启用智能体',a.enabled,enabled=>change({enabled})),
              affected.length>0&&hint('所在团队：'+affected.map(p=>p.name).join('、')),
              assisting.length>0&&hint('担任私聊助手的团队有 '+assisting.map(p=>p.name).join('、'))),
          team&&box('at-box at-stack',
            field('私聊助手',opts([['','沿用团队负责人'],...agents.filter(p=>p.enabled||p.id===a.assistant)
              .map(p=>[p.id,p.name+' · '+(p.enabled?p.model:'已停用')]),
              ...a.assistant&&!assistant?[[a.assistant,'原档案不可用']]:[]],
              a.assistant||'',assistant=>change({assistant}),'私聊助手档案')),
            assistant&&row(face(assistant,34),box('at-fill',h('strong',null,assistant.name),
              hint([assistant.provider,assistant.model].filter(Boolean).join(' / '))),
              tag(assistant.id===a.leader?'负责人':roster.some(m=>m.id===assistant.id)?'团队成员':'团队外助手',true)),
            a.assistant&&!assistant?.enabled?box('at-error','助手档案不可用，请重新选择或沿用负责人。'):
              hint('可选择团队外的智能体。私聊沿用所选档案的模型和头像，转交任务前由你确认内容。')),
          team?check('分工执行前和最终交付前由我审批',a.approval,approval=>change({approval})):grants(a),
          section(team?'团队长期记忆':'个人长期记忆',input(a.memory,memory=>change({memory}),team?'该团队所有新任务可用，适合存放团队规范':'个人独立对话共用，不自动带入团队',12000,true)),
          section('预算、超时与重试',box('at-split',
            number('累计 Token 上限',a.budget,budget=>change({budget})),
            number('累计费用上限（元）',a.costLimit,costLimit=>change({costLimit})),
            number('单步超时（秒）',a.timeout??900,timeout=>change({timeout}),'最短 15 秒'),
            number('暂时性错误重试次数',a.retries??1,retries=>change({retries}),'0 至 3 次')),
            hint('团队和成员同时设置时取较小值。费用上限需先在用量页填写模型单价。')),
          a.id&&hint('已有任务保留原模型和分工。工具权限、长期记忆和预算在后续调用时更新。'),
          alert,
          confirm?box('at-box',h('p',null,'确认删除“'+a.name+'”？历史任务保留为只读记录。'),row(btn('返回',()=>setConfirm(false),'border'),btn('确认删除',remove,'danger',busy))):
          line(a.id?btn('删除'+label,()=>setConfirm(true),'danger',busy):hint('模型凭证由 DSH 管理'),btn('保存'+label,save,'primary',busy||!a.name.trim()||(team?!a.leader||!!a.assistant&&!assistant?.enabled:(!info&&a.enabled)))))
      }
      function logs(list) {
        return list.map(t=>h('button',{className:'at-log',key:t.id,onClick:()=>resume(t.id),disabled:busy},
          box('at-fill',box('at-truncate',t.title),hint((find(t.owner)?.name||'已删除的档案')+' · '+format(t.updated))),
          tag(states[t.status],t.status==='done'),' ›'))
      }
      function conversation(toolsOnly=false) {
        const s=chat.snapshot,group=s.kind==='team',profile=find(chat.owner),running=chat.status==='running'
        const targets=(data.peers||[]).filter(p=>p.owner===chat.owner&&p.reachable&&(chat.origin!=='QQ'||p.thread===chat.id))
        const destination=chat.origin==='QQ'?(targets[0]?.peer||''):peer
        const hist=threads.filter(t=>t.owner===s.id)
        const total=chat.messages.reduce((n,m)=>n+(m.tokens || 0),0)
        const members=s.agents.map(a=>h('div',{key:a.id,className:'at-item'},
          line(row(avatar(a),box('at-fill',h('h3',null,a.name),hint(a.provider+' / '+a.model)),
            group&&s.leader===a.id&&tag('负责人',true),a.duty&&tag(a.duty)),
            chat.links.some(l=>l.agent===a.id)&&btn('打开 DSH 会话 ↗',()=>open(chat.links.find(l=>l.agent===a.id).session),'border'))))
        const variants=chat.messages.filter(m=>m.kind!=='receipt'&&m.kind!=='step')
        const phase=chat.messages.filter(m=>m.kind==='step').at(-1)
        const tools=box('at-stack',
          chat.id&&workflow(),
          profile&&(targets.length>0||profile.channel==='qq')&&chat.id&&section('发送到 QQ',
            hint(targets.length?'每次只发送一段文字或一个已交付文件，确认有效期两分钟。':'请在 QQ 接入中绑定并从 QQ 发来一条消息。'),
            opts([['','选择唯一收件会话'],...targets.map(p=>[p.peer,p.alias])],destination,v=>{setPeer(v);setPreview(null);setFeedback('')},'QQ 收件人'),
            chat.status==='done'&&chat.files?.length>0&&opts([['','发送文字'],...chat.files.filter(f=>f.size<=16777216).map(f=>[f.path,'文件 · '+f.path])],qqFile,v=>{setQqFile(v);setPreview(null);setFeedback('')},'发送内容'),
            !qqFile&&input(qqText,v=>{setQqText(v);setPreview(null);setFeedback('')},'输入要发送到 QQ 的文字',1700,true),
            preview?box('at-item at-stack',h('strong',null,preview.from+' → '+preview.label),
              preview.group&&hint('这是群聊，所有群成员可见。'),
              h('div',{style:{whiteSpace:'pre-wrap'}},preview.text),
              row(btn('取消',()=>setPreview(null),'border',busy),btn('确认发送',()=>action(async()=>{
                setPreview(null);setFeedback('')
                await api('sendqq',{ticket:preview.ticket})
                setQqText('');setQqFile('');setFeedback('已提交给 QQ · '+preview.label)
              }),'primary',busy))):
              btn('预览发送内容',()=>action(async()=>{
                setFeedback('');setPreview(await api('previewqq',{id:profile.id,thread:chat.id,peer:destination,text:qqText,path:qqFile}))
              }),'border',busy||!destination||(!qqFile&&!qqText.trim())),
            hint(feedback)))
        if(toolsOnly)return tools
        return box('',
          line(btn('‹ 返回',()=>back(view),'border',busy),profile&&chat.id&&btn(group?'＋ 新任务':'＋ 新对话',()=>newChat(profile),'border',busy)),
          box('at-item',line(row(avatar(s),box('at-fill',h('h2',null,s.name),hint(group?s.agents.length+' 名成员 · '+s.agents.find(a=>a.id===s.leader)?.name+' 负责':s.agents[0].model))),chat.status&&tag(states[chat.status],chat.status==='done')),
            h('details',{style:{marginTop:12}},h('summary',{style:{cursor:'pointer',fontSize:13}},group?'成员与原始会话':'模型与原始会话'),members,
              chat.cwd&&hint('任务目录 · '+chat.cwd),total>0&&hint('已记录的模型用量 · '+total.toLocaleString()+' tokens'))),
          tools,
          chat.id?box('at-transcript',variants.map(m=>message(m,s.agents,group?s.leader:null)),running&&box('at-wait',line(phase?phase.name+' · '+phase.phase+'…':'正在启动…',btn('停止',()=>action(()=>api('stop',{id:chat.id})),'border',busy)),hint('如需审批或查看工具进度，请展开上方的原始会话。')),
          h('div',{ref:bottom})):box('at-transcript',hint(group?'发送任务后，团队将按此名单协作。也可以只向指定成员提问。':'开始独立对话，消息不会自动分享给所在团队。')),
          alert,
          chat.origin==='QQ'?hint('QQ 历史仅供查阅。请在 QQ 继续，或新建 Web 对话。'):
          profile?['running','approval','recovering'].includes(chat.status)?null:box('at-compose',
            group&&row(opts([['work','协作执行'],['room','群聊讨论']],mode,setMode,'协作模式'),
              check('人工审批',s.approval||approval,setApproval,!!s.approval)),
            mode==='room'&&hint('全员依次发言，支持成员间 @ 追问。指定个人时仅该成员回复。'),
            group?h(MentionBox,{value:text,set:setText,people:s.agents.map(a=>({...a,isLeader:a.id===s.leader,avatar:find(a.id)?.avatar})),
              send,disabled:busy,editor:teamEditor,menu,setMenu,recipient,setRecipient:a=>{setRecipient(a);setTarget(a?.id||'')},placeholder:'输入 @ 选择成员，或描述团队任务…'}):
            h('textarea',{rows:3,placeholder:'输入消息…',value:text,maxLength:16000,onChange:e=>setText(e.target.value),onKeyDown:e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}),
            image&&row(tag(image.name),btn('移除图片',()=>setImage(null))),
            file&&row(tag(file.name),btn('移除文件',()=>setFile(null))),
            h('input',{type:'file',hidden:true,ref:docs,onChange:e=>{uploadFile(e.target.files[0],true);e.target.value=''}}),
            line(row(group&&opts([['','团队协作'],...s.agents.map(a=>[a.id,'@ '+a.name])],target,v=>{
                if(recipient)setText(text.trimStart().slice(recipient.name.length+1).trimStart())
                setRecipient(null);setTarget(v)
              },'发送给'),
              h('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/gif',hidden:true,ref:files,onChange:e=>{attach(e.target.files[0]);e.target.value=''}}),
              btn('＋ 图片',()=>files.current?.click(),'border',busy||running),btn('＋ 文件',()=>docs.current?.click(),'border',busy||running)),
              btn(running?'运行中':'发送 ↑',send,'primary',busy||running||!text.trim()))):
            hint('档案已删除，历史记录只供查看。'),
          !chat.id&&hist.length>0&&box('at-transcript',h('h3',null,'继续上次的工作'),logs(hist.slice(0,8))))
      }
      function message(m,people,leader,onMention){
        if(m.kind==='notice')return h('div',{key:m.seq,className:'at-center'},m.text)
        if(m.kind!=='reply'&&m.kind!=='user')return h('div',{key:m.seq,className:'at-center'},m.phase||m.name,' · ',m.text)
        const mine=m.kind==='user'
        const member=people.find(a=>m.agentId?a.id===m.agentId:a.name===m.name)
        const sender={name:m.name||'未知成员',id:member?.id}
        const canMention=member?.enabled!==false&&member&&onMention
        return h('div',{key:m.seq,className:'at-message'+(mine?' mine':'')},
          mine?h('span',{className:'at-avatar'},'我'):canMention?
            h('button',{type:'button',className:'at-choose',title:'@'+member.name,onClick:()=>onMention(member)},avatar(sender)):avatar(sender),
          box('at-body',row(!mine&&h('strong',null,sender.name),
            !mine&&(m.isLeader??(!!leader&&member?.id===leader))&&tag('负责人',true),
            !mine&&m.phase&&!['负责人','成员回复','直接对话'].includes(m.phase)&&tag(m.phase),
            !mine&&m.model&&hint(m.model),hint(format(m.time))),
            box('at-bubble',mine&&m.to&&h('b',null,'@'+m.to+' '),m.attachment&&hint('图片 · '+m.attachment),m.file&&hint('文件 · shared/'+m.file),m.text)))
      }
      function workspace(){
        const item=room||chat,s=room||chat.snapshot,profile=find(s.id),project=!!chat,blank=project&&!chat.id
        const {messages,status,waiting}=item,docsHere=item.files||[],nodes=chat?.stages||[]
        const collab=!archived&&chat?.collab?.enabled?chat.collab:{}
        const working=currentRun(status),running=status==='running',adding=project&&(bound||['running','approval'].includes(status))
        const tasks=nodes.filter(n=>n.phase==='执行任务'),executing=tasks.filter(n=>n.state==='running')
        const people=(room?.members||s.agents).map(a=>{
          const link=chat?.links?.find(l=>l.agent===a.id)
          return {...a,isLeader:s.leader===a.id,avatar:find(a.id)?.avatar||a.avatar,
            enabled:a.enabled!==false&&(!ready||!!find(a.id)?.enabled),
            session:a.session||link?.session,power:a.power||link?.power,
            canSleep:a.canSleep??link?.canSleep,canWake:a.canWake??link?.canWake}
        }).sort((a,b)=>Number(b.isLeader)-Number(a.isLeader))
        const person=(id,name)=>people.find(a=>id?a.id===id:a.name===name)
        const lead=person(s.leader),leadName=lead?.name||'负责人',multi=people.length>2
        const native=chat?.native,draftNative=blank&&nativeMode(mode),caps=data.native||{}
        const treeMode=(native?.mode||mode)==='tree'
        const taskTitle=treeMode?'原生任务树':'批量任务'
        const roster=people.filter(a=>a.enabled&&!a.isLeader)
        const cap=Math.min(8,Math.max(1,caps.maxActive||8))
        const workerIds=new Set(roster.map(a=>a.id))
        const free=roster.filter(a=>!treeRows.some(t=>t.agent===a.id))
        const batch=cleanRows(batchText)
        const nativeNodes=nodes.filter(n=>n.native)
        const finalDelivery=native&&messages.findLast(m=>m.kind==='reply'&&m.phase==='项目汇总'&&m.run===item.run)
        const dept=new Map([[s.leader,0]])
        for(const t of treeRows)dept.set(t.agent,(dept.get(t.parent)||0)+1)
        const depth=Math.max(...dept.values())
        const flattened=treeMode&&(native?native.logical:depth>caps.maxDepth||depth>caps.maxActive||depth>parallel)
        const planIssue=!draftNative?'':caps.available===false||caps.maxDepth===0||caps.maxActive===0?
          '当前 DSH 暂不能创建原生子会话。请检查子代理服务、深度与并发设置。':
          !lead?.enabled?'团队负责人已停用，请先启用或更换负责人。':
          !roster.length?'请先在团队中添加一名可用的执行成员。':
          /^\s*[@＠]/.test(text)?'此模式请直接填写总体要求，无需点名。':
          image?'请移除图片后再创建任务。':
          parallel>cap?'并发上限已改变，请重新选择。':
          treeMode?(!treeRows.length?'请添加执行成员。':
            treeRows.some(t=>!workerIds.has(t.agent))?'部分成员已停用，请更换成员。':
            treeRows.some(t=>!t.text.trim())?'请填写每位成员的任务。':''):
            !batch.length?'请填写任务清单，每行一项。':
            batch.length>100?'单次最多提交 100 项任务。':
            batch.some(v=>v.length>4000)?'第 '+(1+batch.findIndex(v=>v.length>4000))+' 项超过 4000 字。':
            !workers.length?'请至少选择一名执行成员。':
            workers.some(id=>!workerIds.has(id))?'部分成员已停用，请重新选择执行成员。':''
        const newRow=(agent,parent=s.leader)=>({key:++nextRow.current,agent,parent,text:''})
        const chooseMode=value=>{
          if(busy||native||!blank&&nativeMode(value))return
          if(nativeMode(value)){
            if(image||/^\s*[@＠]/.test(text))return setError('请先移除图片或开头的点名，再切换到此模式。')
            if(value==='tree'&&!treeRows.length&&roster.length)setTreeRows([newRow(roster[0].id)])
            if(value==='batch'&&!workers.length)setWorkers(roster.slice(0,19).map(a=>a.id))
            setParallel(old=>Math.min(old,cap))
            setRecipient(null);setTarget('')
          }
          setError('');setFeedback('');setMode(value);goTab('all')
        }
        const openNative=n=>action(async()=>{
          if(!n?.session||!n.parentSession)return
          closeSheet()
          await open({parentSessionId:n.parentSession,childSessionId:n.session,mode:'continuable'})
        })
        const openRoot=()=>action(async()=>{closeSheet();await open(native.rootSession)})
        const live=people.filter(a=>room?a.state==='running':nodes.some(n=>n.agent===a.id&&n.state==='running'))
        const recent=threads.filter(t=>t.owner===s.id)
        const directory=room?.workspace||chat?.cwd
        const muted=collab.paused||status==='approval'
        const title=room?s.name:chat.title||'发起任务'
        const statusText=bound&&chat.window?.archived?'已归档':bound&&chat.window?.queued?'排队中'+(chat.window.position?' · 第 '+chat.window.position+' 位':''):collab.paused&&running?(live.length?'暂停中':'已暂停'):room&&status==='done'?'空闲':
          running&&collab.enabled?'协作中':states[status]||status
        const ownPeers=messages.filter(m=>m.kind==='peer')
        const canWrite=!!profile&&!archived&&!quick&&!native&&!waiting&&status!=='recovering'&&!(room&&working)
        const toWhom=native||draftNative?[]:bound&&!working?people:adding?people.filter(a=>collab.canMessage&&tasks.some(n=>n.agent===a.id&&n.claimed!==false)&&!tasks.some(n=>n.after?.includes(a.name)&&n.state!=='pending')):people
        const draftValue=room?teamText:adding?extra:text
        const setDraftValue=room?setTeamText:adding?setExtra:setText
        const selected=draftNative||native?null:addressed(draftValue,people)
        const canPick=a=>a?.enabled&&canWrite&&toWhom.some(x=>x.id===a.id)
        const onAction=room?roomAction:update
        const historyItem=(t,key=t.id)=>{
          const active=chat?.id===t.id,st=active?status:t.status
          return h('button',{type:'button',key,className:'pItem'+(active?' on':''),title:t.title+' · '+(states[st]||st),
            onClick:()=>active?(setDrawer(''),setTab('all'),setSearch(null)):resume(t.id),disabled:busy},
            currentRun(st)?dot(st==='approval'||active&&collab.paused?'pause':''):glyph('chat'),
            span('ell',t.title||'未命名项目'),st==='approval'?h('small',null,'待审批'):!active&&t.updated?h('small',null,
              stamp(t.updated)===stamp(Date.now())?tick(t.updated):new Date(t.updated).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})):null)
        }
        const show=(type,details={})=>{
          setMenu(false);setDrawer('');setReason('');setSheet({type,run:item.run,round:collab.round,revision:collab.revision,...details})
        }
        const showPerson=a=>show('person',{id:a.id})
        const showTask=n=>show('node',{slot:n.slot})
        const editTask=(n,op)=>show('control',{slot:n.slot,op,target:'',paths:(n.writeScopes||[]).join('\n')})
        const isFree=n=>n?.claimed===false
        const canHold=n=>collab.canPause&&n?.phase==='执行任务'&&!isFree(n)&&(n.state!=='done'||n.held)
        const conflicts=tasks.filter(n=>n.conflicts?.length)
        const unclaimed=tasks.filter(isFree)
        const liveOwner=a=>a?.enabled!==false&&live.some(t=>t.id===a?.id)
        const powerControl=a=>a?.session&&(
          a.canWake?workButton('唤醒会话','play',()=>power(a.session,'wake'),'linebtn',busy):
          a.canSleep?workButton('休眠会话','pause',()=>power(a.session,'sleep'),'linebtn',busy||liveOwner(a)):null)
        const statusOf=a=>!a.enabled?'停用':liveOwner(a)?'执行中':powerNames[a.power]||states[a.state]||'空闲'
        const statistics=n=>metrics(n)&&span('atMetrics',metrics(n))
        const issue=n=>failureOf(n)&&span('atFailure',failureOf(n))
        const collision=n=>n.conflicts?.length>0&&box('atConflict',
          span('row',glyph('info'),'写入范围重叠'),...n.conflicts.map(value=>span('scopeLine',value)))
        function memberStats(a){
          const entries=nodes.filter(n=>n.agent===a.id&&!isFree(n))
          const attempts=entries.flatMap(n=>[...(n.previous||[]),n])
          const durations=attempts.filter(n=>Number.isFinite(n.stats?.elapsedMs))
          const usage=attempts.filter(n=>Number.isFinite(n.stats?.tokens))
          if(!entries.length)return null
          const total=durations.reduce((sum,n)=>sum+n.stats.elapsedMs,0)
          const tokens=usage.reduce((sum,n)=>sum+n.stats.tokens,0)
          return box('memberStats',
            box('miniTitle spread','本轮工作记录',span('s12',entries.length+' 步')),
            attempts.length>entries.length&&box('s12','合计包括上次尝试的已记录用量。'),
            box('runInfo',durations.length?'累计 '+elapsed(total):'暂无耗时',usage.length?'已记录 '+tokensLabel(tokens):'暂无用量'),
            ...entries.map(n=>h('button',{type:'button',className:'historyLine',key:n.slot,onClick:()=>showTask(n)},
              span('fill',span('ell',n.todo||n.phase),statistics(n),issue(n)),span('indicator',stepState(n)),glyph('chev'))))
        }
        function manage(n,modal){
          const {op,target,paths}=sheet
          const setForm=patch=>setSheet(prev=>prev&&({...prev,...patch}))
          const actions=isFree(n)?['claim','scopes']:['assign','release','scopes']
          const other=id=>tasks.find(t=>t.slot!==n.slot&&t.agent===id&&!isFree(t))
          const choices=(n.candidates||[]).map(id=>person(id)).filter(a=>a?.enabled&&
            (op==='claim'?!other(a.id):a.id!==n.agent))
          const changeOwner=op==='assign'||op==='claim'
          const swapped=op==='assign'&&target&&other(target)
          const lines=cleanRows(paths)
          const pathIssue=lines.length>16?'最多可填 16 项。':lines.some(p=>p.length>300)?'每项最多 300 字。':
            lines.some(p=>/^[/\\~]|[<>:"|?*\x00-\x1f]/.test(p)||p.split(/[/\\]/).some(part=>part!=='.'&&
              (/[. ]$/.test(part)||/^(?:con|nul|aux|prn|com\d|lpt\d)(?:\.|$)/i.test(part))))?
              '请输入有效的项目相对路径，不支持上级目录、绝对路径或通配符。':''
          const submitChange=()=>{
            const params={op,slot:n.slot,round:sheet.round,revision:sheet.revision}
            if(changeOwner)params.target=target
            if(op==='scopes')params.writeScopes=lines
            update('control',params)
          }
          const unavailable=!n.canAssign||!actions.includes(op)
          const disabled=unavailable||busy||(changeOwner&&!choices.some(a=>a.id===target))||(op==='scopes'&&!!pathIssue)
          return modal('调整任务',box('taskSetup',
            box('s13',isFree(n)?'待认领 · 上次分配给 '+n.name:'当前成员 · '+n.name),
            h('p',null,n.todo||n.phase),
            box('modeSwitch',...actions.map(id=>h('button',{type:'button',key:id,'aria-pressed':op===id,onClick:()=>setForm({op:id,target:''}),disabled:busy},controlOps[id]))),
            unavailable?box('atConflict','当前状态不允许修改这项任务。'):
            changeOwner?box('',
              h('label',null,'执行成员',opts([['','请选择成员'],...choices.map(a=>[a.id,a.name+(other(a.id)?' · 互换任务':'')])],
                target,value=>setForm({target:value}),'执行成员')),
              !choices.length&&box('hint',op==='claim'?'没有可认领的空闲成员。请先释放其他待办。':'没有可以接手的成员。'),
              swapped?box('atConflict','将与 '+swapped.name+' 互换任务。'+n.name+' 将接手「'+(swapped.todo||swapped.phase)+'」。'):
              box('hint',op==='claim'?'认领后，满足依赖的任务可继续执行。':'改派后将由所选成员执行。')):
            op==='release'?box('atConflict','释放后该任务会等待认领，依赖它的下游步骤也会等待。'):
            box('',h('label',null,'计划写入的文件或目录，每行一项',
              h('textarea',{rows:5,value:paths,'aria-label':'写入范围',placeholder:'shared/清单.csv\ndeliverables/说明',onChange:e=>setForm({paths:e.target.value})})),
              box('s12',lines.length+' / 16 项 · 每项最多 300 字，留空可清除。'),
              pathIssue&&box('atConflict',pathIssue),collision(n),
              box('hint','同项目中声明了重叠路径的任务会错开执行。此设置不会锁住文件，也不会授予写入权限。')),
            waiting&&box('hint','变更分工后，请重新核对审批内容。')),
            btn('取消',closeSheet,'linebtn',busy),
            btn(swapped?'确认互换':op==='scopes'?'保存范围':'确认'+controlOps[op],submitChange,'primary',disabled))
        }
        const goTab=page=>{setDrawer('');setTab(page);setSearch(null);setMenu(false)}
        const toggle=side=>{
          const width=workRef.current?.clientWidth||0
          if(width<=(side==='side'?780:1000))setDrawer(drawer===side?'':side)
          else setCollapsed(v=>({...v,[side]:!v[side]}))
        }
        const newProject=()=>{
          if(!profile||busy)return
          if(blank){goTab('all');teamEditor.current?.focus();return}
          newChat(profile)
        }
        const enterRoom=()=>bound?close?.():profile&&openTeam(profile)
        const refresh=()=>action(async()=>{
          if(room)setRoom(await api('team',{id:room.id}))
          else if(chat.id)setChat(await detailOf(chat.id))
          await reload()
        })
        const openMember=a=>action(async()=>{
          const sid=a.session||(room&&(await api('teamsession',{id:room.id,agent:a.id})).sessionId)
          if(sid){closeSheet();open(sid)}
        })
        const pick=a=>{
          if(!canPick(a))return
          const old=addressed(draftValue,people)
          const rest=old?draftValue.trimStart().slice(old.name.length+1).trimStart():draftValue.replace(/^\s*[@＠][^\s]*\s*/,'')
          setRecipient(a);setDraftValue('@'+a.name+' '+rest);setError('')
          closeSheet();goTab('all');requestAnimationFrame(()=>teamEditor.current?.focus())
        }
        const submit=()=>{
          if(busy||!canWrite||!draftValue.trim())return
          if(draftNative){
            if(planIssue)return setError(planIssue)
            const common={limit:parallel,...(caps.boardAvailable&&nativeBoard?{nativeBoard:true}:{})}
            return send(treeMode?{...common,tree:treeRows.map(({agent,parent,text})=>({agent,parent,text:text.trim()}))}:
              {...common,batch,workers})
          }
          const at=/^\s*[@＠]/.test(draftValue)
          if(at&&selected&&adding&&(!bound||working)&&tasks.some(n=>n.after?.includes(selected.name)&&n.state!=='pending'))
            return setError('下游任务已经开始，暂不能给 '+selected.name+' 追加要求。请在验收后申请返工。')
          if(at&&!canPick(selected))return setError(adding?'本轮仅可点名正在分工的成员，请从 @ 列表中选择。':'请选择可用的团队成员。')
          if(!adding)return room?sendTeam():send()
          if(!at)return update('intervene',{text:extra})
          const body=extra.trimStart().slice(selected.name.length+1).replace(/^[\s，,：:、]+/u,'')
          if(!body)return setError('请填写给 '+selected.name+' 的补充要求。')
          if(people.some(a=>body.includes('@'+a.name)||body.includes('＠'+a.name)))return setError('一次只能点名一位成员，请分开发送。')
          if(recipient&&recipient.id!==selected.id)return setError('收件人已变更，请重新点名。')
          update('direct',{agent:selected.id,slot:tasks.find(n=>n.agent===selected.id&&n.claimed!==false)?.slot,text:body})
        }
        const hold=n=>update('hold',n?{agent:n.agent,slot:n.slot,paused:!n.held}:{paused:!collab.paused})
        const sideState=a=>!a.enabled?'idle':collab.paused||tasks.some(t=>t.agent===a.id&&t.held&&!isFree(t))?'pause':
          live.some(x=>x.id===a.id)?'':'idle'
        const memberLine=a=>h('button',{type:'button',key:a.id,className:'person',onClick:()=>showPerson(a),title:a.name+' · '+(a.duty||a.role||a.model)},
          miniature(a,sideState(a)),span('fill',span('row',span('name ell',a.name),span(a.isLeader?'leader':'role ell',a.isLeader?'负责人':a.duty||a.role||'成员')),
            span('ell model',a.enabled?[a.power==='asleep'?'休眠':a.power==='busy'?'工作中':'',a.model].filter(Boolean).join(' · '):'已停用')),span('atMark',glyph('chev')))
        function sidebar(){
          const history=chat?.id?[chat,...recent.filter(t=>t.id!==chat.id)]:recent
          return h('aside',{className:'side','aria-label':'项目和团队成员'},
            box('brand spread',box('brandLogo',span('logo',h('svg',{viewBox:'0 0 30 30',width:27,height:27,fill:'none',strokeWidth:2.7,strokeLinecap:'round',strokeLinejoin:'round'},
              h('path',{d:'m6.5 8 7 7-7 7',stroke:'#fff'}),h('path',{d:'M16 22h8',stroke:'#73e1b6'}))),
              h('strong',null,'DSH'),span('brandText','智能体与团队')),iconButton('收起导航','left',()=>toggle('side'))),
            box('sideIn scroller',
              bound?box('',
                workButton('返回原会话','left',close,'menu',busy),
                box('navLabel spread','当前任务'),historyItem(chat)):
              h(React.Fragment,null,
              profile&&workButton(blank?'填写任务':'发起任务','plus',newProject,'primary launch',busy),
              workButton('我的团队','team',()=>back('team'),'menu',busy),
              workButton('任务记录','history',()=>back('log'),'menu',busy),
              project&&profile&&workButton('团队群聊','chat',enterRoom,'menu',busy),
              box('navLabel spread','最近项目',iconButton('查看全部任务','search',()=>back('log'),'',busy)),
              history.length?history.slice(0,4).map(t=>historyItem(t)):box('navEmpty s12','发起任务后，项目会保存在这里。')),
              box('rule'),box('navLabel spread','团队成员  '+people.length,iconButton('成员与分工','team',()=>show('members'))),
              people.map(memberLine)),
            box('sideFoot',miniature(null),box('fill',h('strong',null,'我的工作区'),box('s12 ell',s.name)),
              iconButton('工作区与设置','settings',()=>show('settings'))))
        }
        function header(){
          return h('header',{className:'top spread'},
            box('row crumb fill',iconButton('展开导航','left',()=>toggle('side'),'revealSide'),
              project&&profile&&h('button',{className:'crumbGroup plain',title:bound?'返回任务会话':'进入团队群聊',type:'button',onClick:enterRoom,disabled:busy},glyph('team'),span('ell',s.name)),
              project&&profile&&glyph('chev','sep'),h('h1',{title},title),
              statusText&&span('tag '+(muted?'hold':working?'':'end'),dot(muted?'pause':working?'':'idle'),statusText)),
            box('row actions',
              close?workButton('原会话','x',close,'linebtn',busy):workButton('返回','left',()=>back(view),'linebtn backAction',busy),
              collab.canPause&&workButton(collab.paused?'继续任务':'暂停任务',collab.paused?'play':'pause',()=>hold(),'linebtn',busy),
              working&&status!=='recovering'&&iconButton('停止任务','stop',()=>show('stop'),'dangerBtn',busy),
              !archived&&item.resumable&&!native?.canRetry&&workButton('恢复任务','play',()=>show('resume'),'linebtn',busy),
              room&&profile&&workButton('发起任务','plus',newProject,'linebtn startAction',busy),
              iconButton('切换任务看板','right',()=>toggle('board'),'righttoggle')))
        }
        const needle=search?.trim().toLowerCase()||''
        const matches=(...args)=>!needle||args.filter(Boolean).join(' ').toLowerCase().includes(needle)
        const shared=[...docsHere].sort((a,b)=>(b.time||0)-(a.time||0))
        function fileCard(f,attached=false){
          const path=f.path,name=path.split('/').at(-1),dir=path.slice(0,-name.length)
          const sheet=/\.(?:xlsx?|csv|tsv)$/i.test(name),long=f.size>16777216
          const detail=bytes(f.size)+(long?' · 超过 16 MB，需从目录查看':attached?' · 已共享':(dir?' · '+dir:'')+(f.time?' · '+format(f.time):''))
          return h('button',{key:path,type:'button',className:'filebox'+(attached?' attachment':''),title:long?path+' · '+detail:'下载 '+path,
            onClick:()=>download(path),disabled:busy||long},
            span('fticon '+(sheet?'':/\.md$/i.test(name)?'md':'misc'),glyph(sheet?'sheet':'file')),
            span('fill',span('ell fileName',name),span('filemeta ell',detail)),!long&&glyph('download'))
        }
        function filePage(){
          const shown=shared.filter(f=>matches(f.path))
          return box('filePage',
            box('spread',h('h2',null,room?'团队文件':'项目文件'),box('row',!blank&&iconButton('刷新文件','reset',refresh,'',busy),
              h('input',{type:'file',ref:pageUpload,hidden:true,onChange:e=>{uploadFile(e.target.files[0],blank);e.target.value='';if(blank)goTab('all')}}),
              profile&&!archived&&workButton(blank?'随任务附上':'上传文件','plus',()=>pageUpload.current?.click(),'subtle',busy))),
            h('p',null,blank?'首次发送时，附件将保存到新项目的共享目录。':'上传限 6 MB，不覆盖同名文件。点击文件下载，超过 16 MB 请从工作目录查看。'),
            shown.length?shown.map(f=>fileCard(f)):box('empty',glyph('folder'),needle?'没有匹配的文件':'还没有共享文件'),
            directory&&box('hint',directory),room?.workspaceId&&workButton('打开工作区','folder',()=>action(()=>openWorkspace(room.workspaceId)),'linebtn',busy))
        }
        function emptyChat(){
          if(needle)return box('empty',glyph('search'),'没有找到相关内容',btn('清除搜索',()=>setSearch(''),'subtle'))
          if(tab==='peer')return box('empty',glyph('branch'),h('strong',null,'还没有成员互发消息'),
            h('p',null,room?'请发起协作任务。在对应项目中，可以查看成员互发的消息和回复。':'成员在协作执行中向同事提问或答复后，记录会出现在这里。'),
            room&&profile&&workButton('发起任务','plus',newProject,'subtle',busy))
          return box('welcome',
            box('welcomers',people.slice(0,6).map(a=>h('button',{type:'button',key:a.id,className:'avaBtn',title:'查看 '+a.name,onClick:()=>showPerson(a)},miniature(a)))),
            h('h2',null,room?s.name+' · 团队群聊':s.name+' · 新任务'),
            h('p',null,room?'发消息给 '+leadName+'，或输入 @ 直接点名。需要多位成员一起工作时，发起协作任务。':
              mode==='room'?'成员将依次发言，由负责人汇总。输入 @ 可以只向一位成员提问。':
              people.length===1?'描述任务和交付要求，由 '+leadName+' 负责执行。':
              '描述目标、交付物和限制，'+leadName+' 将安排分工并验收。'+(multi?'独立步骤可以并行执行。':'')),
            profile&&box('row',room?workButton('发起任务','plus',newProject,'primary',busy):
              workButton('填写任务','chat',()=>teamEditor.current?.focus(),'subtle',busy),
              workButton('点名成员','at',()=>{setMenu(true);teamEditor.current?.focus()},'linebtn',busy||!toWhom.some(a=>a.enabled))),
            blank&&box('nativeLaunch',workButton('原生任务树','branch',()=>chooseMode('tree'),'linebtn',busy),
              workButton('批量任务','grid',()=>chooseMode('batch'),'linebtn',busy)),
            !room&&recent.length>0&&box('continue',box('s12','继续最近的工作'),recent.slice(0,3).map(t=>historyItem(t))))
        }
        function renderMessage(m){
          if(m.kind==='step'&&m.child)return h('button',{type:'button',className:'filebox delegated',onClick:()=>resume(m.child),disabled:busy},
            miniature(person(m.agentId,m.name)||{name:m.name}),span('fill',span('fileName',m.name+' 收到委派'),span('filemeta ell',m.todo||m.text)),
            span('s12',states[m.status]||'查看'),glyph('chev'))
          if(m.kind==='notice')return box('event',glyph('info'),span('eventText',m.text))
          if(m.kind==='approval')return h('details',{className:'decision',open:m.updatedPlan||undefined},
            h('summary',null,m.phase||m.name,m.updatedPlan?' · 本轮最新审批版':'',' · ',tick(m.time)),
            h('pre',{style:m.updatedPlan?{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}:undefined},m.text))
          const mine=m.kind==='user'||m.kind==='intervention'&&m.name==='Web'
          const plan=m.kind==='plan',peerMsg=m.kind==='peer'
          const a=plan?lead:person(m.agentId,m.name)
          const sender=a||{name:m.name||m.phase||'团队'}
          const dest=person(m.toId,m.to),time=h('time',{title:m.time?format(m.time):undefined},tick(m.time))
          const attachment=m.file&&shared.find(f=>f.path==='shared/'+m.file)
          const leadBadge=!mine&&(m.isLeader??a?.isLeader)
          const phase=plan?'任务分工':m.kind==='intervention'?'补充要求':m.phase
          const body=box('bubble',mine&&m.to&&span('mention','@'+m.to+' '),
            m.attachment&&box('s12','图片 · '+m.attachment),m.file&&!attachment&&box('s12','文件 · shared/'+m.file),m.text)
          return box('msg'+(mine?' mine':''),
            mine?miniature(null):a?h('button',{type:'button',className:'avaBtn',title:canPick(a)?'@'+a.name:'查看 '+a.name,
              onClick:()=>canPick(a)?pick(a):showPerson(a)},miniature(a)):miniature(sender),
            box('msgstack',
              box('byline',mine?time:null,mine?'我':a?btn(sender.name,()=>showPerson(a),'plain'):h('strong',null,sender.name),
                leadBadge&&span('leader','负责人'),
                peerMsg&&span('peer',glyph('arrow'),dest&&miniature(dest),dest?btn(dest.name,()=>showPerson(dest),'plain'):m.to),
                phase&&!peerMsg&&!['负责人','成员回复','直接对话','执行任务'].includes(phase)&&span('phase',phase),
                !mine&&time),
              body,attachment&&fileCard(attachment,true),
              (peerMsg||m.delivery||m.deliveryReason)&&h('div',{className:'delivery','aria-live':'polite'},
                box('row',m.delivery&&dot(/失败|拒绝|取消|异常/.test(m.delivery)?'error':/待|排队|投递中|入收件箱/.test(m.delivery)?'pause':''),
                  [m.replyTo?'答复':'',m.delivery].filter(Boolean).join(' · ')),
                m.deliveryReason&&span('deliveryReason',m.deliveryReason))))
        }
        function projectMessages(){
          if(!collab.enabled||!item.run)return messages
          // Approval records have no round field. Each collaboration round starts
          // with one plan marker, even when rework keeps the original run id.
          let round=0,start=-1
          const revisions=[]
          for(let i=0;i<messages.length;i++){
            const m=messages[i]
            if(m.run!==item.run)continue
            if(m.kind==='plan'){round++;start=i;revisions.length=0}
            else if(m.kind==='approval'&&m.phase==='批准分工后执行')revisions.push(i)
          }
          if(start<0||round!==collab.round||revisions.length<2)return messages
          const latest=revisions.pop()
          const hidden=new Set([start,...revisions])
          // Project first, then search. Superseded text cannot resurface as a hit.
          return messages.flatMap((m,i)=>hidden.has(i)?[]:i===latest?[{...m,updatedPlan:true}]:[m])
        }
        function hierarchyHint(){
          if(!treeMode)return null
          return flattened?box('atConflict',span('row',glyph('branch'),'按分工层级传递结果'),
            '分工层级超出 DSH 深度或并发限制。子会话由项目根直接创建，结果仍按下级到上级汇总。'):
            box('nativeNote','上级接收下级的结果，再向负责人汇总。')
        }
        function builder(){
          const addRow=()=>{
            if(!free.length||treeRows.length>=19)return
            const entry=newRow(free[0].id)
            setTreeRows(prev=>[...prev,entry])
            requestAnimationFrame(()=>stream.current?.querySelector('.treeEntry:last-of-type textarea')?.focus())
          }
          const editRow=(row,patch)=>setTreeRows(prev=>prev.map(t=>t.key===row.key?{...t,...patch}:
            patch.agent&&t.parent===row.agent?{...t,parent:patch.agent}:t))
          const removeRow=row=>setTreeRows(prev=>prev.filter(t=>t.key!==row.key).map(t=>t.parent===row.agent?{...t,parent:row.parent}:t))
          const renderRow=(t,i)=>{
            const a=person(t.agent),parents=[s.leader,...treeRows.slice(0,i).map(r=>r.agent)]
            const options=roster.filter(a=>a.id===t.agent||free.includes(a)).map(a=>[a.id,a.name])
            if(!workerIds.has(t.agent))options.unshift([t.agent,'已停用，请更换'])
            const sub=treeRows.filter(k=>k.parent===t.agent)
            return h('div',{className:'treeEntry',key:t.key},
              box('spread',box('row',span('orderNo',i+1),miniature(a),
                opts(options,t.agent,agent=>editRow(t,{agent}),'第 '+(i+1)+' 项执行成员')),
                box('row',span('s12','第 '+dept.get(t.agent)+' 层'),
                  iconButton('移除第 '+(i+1)+' 项','x',()=>removeRow(t),'tiny',busy))),
              h('label',{className:'parentChoice'},glyph('branch'),'上级',
                opts(parents.map(id=>[id,id===s.leader?leadName+' · 负责人':person(id)?.name||'已停用']),t.parent,
                  parent=>editRow(t,{parent}),'第 '+(i+1)+' 项上级成员')),
              h('textarea',{value:t.text,disabled:busy,'aria-label':'第 '+(i+1)+' 项任务',rows:2,maxLength:4000,
                placeholder:'分配给 '+(a?.name||'该成员')+' 的任务和交付要求',onChange:e=>editRow(t,{text:e.target.value})}),
              sub.length>0&&box('s12','下级 · '+sub.map(k=>person(k.agent)?.name).join('、')+'，移除此项后将转交给上级。'))
          }
          return box('nativePage',
            box('nativeHeading spread',h('h2',{className:'row'},glyph(treeMode?'branch':'grid'),taskTitle),
              h('label',{className:'concurrency'},'并发上限',
                opts(Array.from({length:cap},(_,i)=>[String(i+1),String(i+1)]),String(parallel),
                  val=>setParallel(Number(val)),'并发上限'))),
            box('nativeNote',treeMode?'从负责人开始，按先上级、后下级的顺序添加成员。每人负责一项任务。':
              '每行一项，按所选成员的顺序轮流分配。每项有独立的执行记录。'),
            treeMode&&flattened&&hierarchyHint(),
            box('readOnlyNote',glyph('info'),'此模式仅读取授权资料，以文字交付。需要写入文件时，请选择协作执行。'),
            caps.boardAvailable&&box('boardConsent',
              check('同步到 DSH 原生任务板',nativeBoard,setNativeBoard,busy),
              box('s12','仅在本项目根会话启用。单向同步进度，执行与重试仍由固定团队管理。')),
            treeMode?box('treeBuilder',
              box('treeRoot',miniature(lead),span('fill ell',leadName),span('leader','负责人')),
              box('treeEntries',...treeRows.map(renderRow)),
              free.length>0&&treeRows.length<19&&workButton('添加执行成员','plus',addRow,'subtle addRow',busy)):
            box('batchBuilder',
              box('spread',h('h3',null,'执行成员'),span('s12',workers.length+' 人 · 按编号轮换')),
              box('workerPicks',...roster.map(a=>{
                const index=workers.indexOf(a.id),selected=index!==-1
                return h('button',{type:'button',key:a.id,'aria-pressed':selected,disabled:busy||!selected&&workers.length>=19,
                  onClick:()=>setWorkers(prev=>selected?prev.filter(id=>id!==a.id):[...prev,a.id])},
                  miniature(a),span('ell',a.name),selected&&span('orderNo',index+1))
              })),
              box('spread',h('h3',null,'任务清单'),span('s12',batch.length+' / 100 项')),
              h('textarea',{'aria-label':'任务清单',value:batchText,disabled:busy,rows:8,maxLength:400100,
                placeholder:'每行一个任务，空行会自动忽略。\n例如，核对第一季度报表\n核对第二季度报表',
                onChange:e=>setBatchText(e.target.value)}),
              box('s12','单项最多 4000 字。每位成员收到总体要求和自己负责的任务。'),
              batch.length>0&&workers.length>0&&h('details',null,
                h('summary',null,'预览分配 · '+batch.length+' 项'),
                ...batch.slice(0,100).map((v,i)=>h('div',{key:i,className:'assignment'},span('orderNo',i+1),
                  span('ell',person(workers[i%workers.length])?.name),h('span',{title:v,className:'ell'},v))))),
            planIssue&&h('div',{className:'atConflict',role:'status'},planIssue),
            !planIssue&&box('nativeNote','在下方填写总体要求后即可创建任务。'))
        }
        function planPreview(){
          const total=treeMode?treeRows.length:batch.length
          const preview=treeMode?treeRows:workers.map((id,index)=>({agent:id,key:id,
            text:'分配 '+Math.max(0,Math.ceil((batch.length-index)/workers.length))+' 项'}))
          return box('nativePreview',
            box('spread',h('h3',null,'分工预览'),span('s12',total+' 项 · 并发上限 '+parallel)),
            box('runInfo',treeMode?'分工 '+depth+' 层':'按序轮换',span('faintSep'),'负责人 '+leadName),
            ...preview.map((t,i)=>{
              const a=person(t.agent)
              return h('div',{key:t.key,className:'previewRow'},span('orderNo',i+1),miniature(a),
                span('fill',span('ell',a?.name||'已停用',treeMode&&span('s12',' · 上级 '+(person(t.parent)?.name||leadName))),
                  span('s12 ell',t.text||'待填写任务')))
            }),
            !preview.length&&box('hint','请选择执行成员。'),
            box('hint','当前 DSH 深度上限 '+(caps.maxDepth??'未知')+'，活动子会话上限 '+(caps.maxActive??'未知')+'。'))
        }
        function nativeDetails(){
          const rows=nativeNodes.filter(n=>(taskFilter==='all'||taskFilter===n.state)&&
            matches(n.name,n.todo,n.parentName,n.result,failureOf(n),String(n.index)))
          const options=[['all','全部'],['running','执行中'],['pending','等待中'],['failed','失败'],['done','已完成']]
          return box('nativePage',
            box('nativeHeading spread',h('h2',{className:'row'},glyph(treeMode?'branch':'grid'),taskTitle),
              span('s12','已完成 '+native.done+' / '+native.total)),
            box('nativeNote','负责人 '+leadName+' · 并发上限 '+native.limit+
              (native.running?' · '+native.running+' 项执行中':'')+(native.failed?' · '+native.failed+' 项失败':'')),
            hierarchyHint(),
            finalDelivery&&status==='done'&&h('details',{className:'finalDelivery'},
              h('summary',null,leadName+' · 项目汇总',span('s12','展开查看交付')),
              h('pre',null,finalDelivery.text)),
            running&&native.total>0&&native.done===native.total&&box('nativeNote','成员任务已完成，等待负责人汇总。'),
            nativeNodes.some(n=>n.waitingForCapacity)&&box('atConflict','DSH 子会话名额已满，等待中的任务会在出现空位后继续。'),
            box('modeSwitch stateFilter',...options.map(([value,label])=>{
              const count=value==='all'?native.total:nativeNodes.filter(n=>n.state===value).length
              return h('button',{key:value,type:'button','aria-pressed':taskFilter===value,onClick:()=>setTaskFilter(value)},label,' ',count)
            })),
            ...rows.map(n=>{
              const a=person(n.agent)||{name:n.name}
              return h('button',{type:'button',key:n.slot,className:'nativeItem '+n.state,onClick:()=>showTask(n),
                title:'查看第 '+n.index+' 项 · '+n.name,
                style:{'--level':treeMode?Math.min(5,Math.max(0,n.depth-1)):0}},
                span('orderNo',n.index),miniature(a),
                span('fill',span('nameRow',h('strong',null,n.name),
                  treeMode&&span('s12','上级 '+(n.parentName||leadName)),span('nativeState',n.state==='running'&&runBars(),stepState(n))),
                  span('nodeWork',n.todo),statistics(n),issue(n),
                  n.result&&span('nodeResult ell','结果 · '+n.result)),glyph('chev'))
            }),
            !rows.length&&box('empty',glyph('panel'),'没有匹配的任务',btn('查看全部',()=>{setTaskFilter('all');setSearch(null)},'subtle')))
        }
        function boardSync(){
          const b=native?.board
          if(!b?.requested)return null
          const labels={off:'关闭',pending:'待启动',syncing:'同步中',synced:'已同步',partial:'部分同步',
            conflict:'存在冲突',disabled:'已停用',unauthorized:'未获授权',unavailable:'不可用',uncertain:'待核对',error:'同步失败'}
          return box('boardSync',
            box('spread',h('strong',null,'DSH 原生任务板'),span('s12',labels[b.state]||'待核对')),
            box('s12','已同步 '+b.synced+' / '+b.total+' 项'+(b.conflicts?' · '+b.conflicts+' 项冲突':'')),
            b.error&&box('atConflict',b.error),
            (b.rootSession||native.rootSession)&&box('s12','打开项目根会话后，可在右上角的会话面板查看任务。'))
        }
        function nativeOverview(edge){
          const percent=native.total?Math.floor(native.done*100/native.total):0
          const checkout=nodes.filter(n=>!n.native)
          const stages=nativeNodes.filter(n=>n.state==='running'||n.state==='failed')
          const preview=(stages.length?stages:nativeNodes).slice(0,4)
          return box('nativePreview',
            box('spread',span('summaryTitle',taskTitle+'进度'),h('strong',{className:'summaryPct'},percent,span('','%'))),
            h('div',{className:'meter',role:'progressbar','aria-label':'执行成员完成进度','aria-valuenow':percent,'aria-valuemin':0,'aria-valuemax':100},
              h('span',{style:{width:percent+'%'}})),
            box('runInfo','已完成 '+native.done+' / '+native.total+' 项',span('faintSep'),native.running+' 项进行中'),
            boardSync(),
            native.failed>0&&box('atConflict',native.failed+' 项失败。请查看下方任务详情。'),
            native.logical&&hierarchyHint(),
            box('miniTitle spread',stages.length?'当前工作':'任务明细',btn('查看全部',()=>{setTaskFilter('all');goTab('tasks')},'plain')),
            ...preview.map(n=>h('button',{type:'button',key:n.slot,className:'historyLine',onClick:()=>showTask(n)},
              span('orderNo',n.index),span('fill',span('ell',n.name+' · '+n.todo),statistics(n),issue(n)),span('indicator',stepState(n)))),
            ...checkout.map(edge),
            native.rootSession&&workButton('打开 DSH 根会话','chat',openRoot,'linebtn rootSession',busy))
        }
        function feed(){
          if(tab==='files')return filePage()
          if(draftNative)return builder()
          if(native&&tab==='tasks')return nativeDetails()
          const rows=(tab==='peer'?ownPeers:projectMessages()).filter(m=>m.kind!=='receipt'&&(m.kind!=='step'||m.child)&&
            matches(m.text,m.name,m.to,m.phase,m.attachment,m.file,m.todo,m.delivery,m.deliveryReason))
          if(!rows.length&&native&&!needle)return box('empty',glyph('panel'),'当前还没有项目记录。',btn('查看任务',()=>goTab('tasks'),'subtle'))
          if(!rows.length)return emptyChat()
          let date=''
          return rows.map(m=>{
            const day=stamp(m.time),changed=day!==date
            date=day
            return h(React.Fragment,{key:m.seq},changed&&day&&box('date',day===stamp(Date.now())?'今天':day),renderMessage(m))
          })
        }
        function chatPane(){
          return h('main',{className:'chat'},
            h('nav',{className:'tabs','aria-label':'项目内容'},
              (draftNative?[['all','任务配置'],['files','共享文件',shared.length]]:
               native?[['all','项目记录'],['tasks',treeMode?'任务树':'批量明细',native.total],['files','共享文件',shared.length]]:
               [['all',room?'团队群聊':'项目群聊'],['peer','成员互发',ownPeers.length],['files','共享文件',shared.length]]).map(([id,name,count])=>
                h('button',{key:id,type:'button',className:'tab'+(id===tab?' active':''),'aria-pressed':id===tab,onClick:()=>goTab(id)},name,
                  count!=null&&h('small',null,count))),
              (!draftNative||tab==='files')&&iconButton(search===null?'搜索':'关闭搜索','search',()=>setSearch(search===null?'':null))),
            search!==null&&box('searchstrip',glyph('search'),h('input',{type:'search',className:'fill',autoFocus:true,'aria-label':'搜索当前内容',
              value:search,onChange:e=>setSearch(e.target.value),onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();setSearch(null)}},
              placeholder:tab==='files'?'搜索文件路径':tab==='tasks'?'搜索成员、任务或结果':'搜索消息、姓名或附件'}),iconButton('关闭搜索','x',()=>setSearch(null),'tiny')),
            h('div',{className:'stream scroller',role:'region','aria-label':tab==='files'?'文件列表':draftNative?'任务配置':tab==='tasks'?'任务明细':'消息记录',ref:stream,tabIndex:0,
              onScroll:e=>{const el=e.currentTarget;follow.current=!draftNative&&(tab==='all'||tab==='peer')&&!needle&&el.scrollHeight-el.clientHeight-el.scrollTop<80}},
              box('feed',feed())),
            composer())
        }
        function composer(){
          const placeholder=bound&&!working?'继续本任务，输入 @ 指定成员…':draftNative?'总体要求（必填），说明交付物、格式和验收标准…':room?'输入 @ 点名成员，或与 '+leadName+' 对话…':adding?
            (toWhom.length?'补充本轮要求，输入 @ 给执行成员发消息…':'补充本轮要求，后续步骤会读取…'):
            mode==='room'?'发起群聊讨论，输入 @ 点名…':blank?'描述要交给团队的任务，输入 @ 只交给一人…':'继续项目，输入 @ 点名成员…'
          const enforced=!!(s.approval||profile?.approval)
          const feedbackBar=error?h('div',{role:'alert',className:'flash failure'},span('fill',error),iconButton('关闭提示','x',()=>setError(''),'tiny')):
            feedback&&h('div',{role:'status',className:'flash'},span('fill',feedback),iconButton('关闭提示','x',()=>setFeedback(''),'tiny'))
          const picker=(ref,fn,accept)=>h('input',{type:'file',hidden:true,ref,accept,onChange:e=>{fn(e.target.files[0]);e.target.value=''}})
          const attached=(f,remove)=>f&&box('draftFile row',glyph('clip'),span('ell',f.name),iconButton('移除 '+f.name,'x',remove,'tiny'))
          const liveStatus=live.length?box('botRow',
            runBars(),box('stacked',...live.slice(0,4).map(a=>miniature(a))),
            span('ell',live.map(a=>a.name).join('、')),span('theCount',collab.paused?'正在结束当前调用':'正在执行工作')):
            working&&box('botRow',muted?dot('pause'):runBars(),statusText,collab.paused?' · 恢复后将调度后续步骤':'')
          return h('footer',{className:'composer'},feedbackBar,
            archived?box('hint','本任务已归档，恢复后可继续。'):
            quick&&!waiting?box('hint','这是单次提问或委派。请返回原会话继续提问。'):
            waiting?box('approvalBox',
              h('details',{open:true,key:waiting.slot},h('summary',null,waiting.title),h('pre',null,waiting.details)),
              input(approvalMemo,setApprovalMemo,'审批备注（可选）',3000),
              box('row',btn('批准',()=>onAction('approve',{yes:true,note:approvalMemo}),'primary',busy),
                btn('拒绝',()=>onAction('approve',{yes:false,note:approvalMemo}),'linebtn dangerBtn',busy),
                project&&!native&&!quick&&!(bound&&waiting.slot?.startsWith('final'))&&btn('补充要求',()=>/^\s*[@＠]/.test(approvalMemo)?setError('审批期间不能点名，请在执行阶段发送。'):update('intervene',{text:approvalMemo}),'linebtn',busy||!approvalMemo.trim()))):
            !profile?box('hint','档案已删除，历史记录只供查看。'):
            native?box('nativeFooter',liveStatus||box('s13',taskTitle+' · '+statusText),
              box('row',native.canRetry&&workButton('重试失败项','reset',()=>show('retryNative'),'primary',busy),
                !working&&profile&&workButton('新建任务','plus',newProject,'linebtn',busy),
                working&&tab!=='tasks'&&workButton('查看任务','panel',()=>goTab('tasks'),'linebtn'))):
            !canWrite?liveStatus||box('hint','当前暂不可发送。'):
            h(React.Fragment,null,
              liveStatus,
              project&&!adding&&extra.trim()&&box('flash',span('fill ell','上轮未发送 · '+extra),
                !text&&btn('放入输入框',()=>{setText(extra);setExtra('');setRecipient(null);teamEditor.current?.focus()},'plain'),
                iconButton('丢弃补充草稿','x',()=>{setExtra('');setRecipient(null)},'tiny')),
              !adding&&project&&box('modes row',opts(blank?projectModes:projectModes.slice(0,2),mode,chooseMode,'协作模式'),
                check('人工审批',enforced||approval,setApproval,enforced),
                span('s12 ell',draftNative?'仅限读取授权资料，以文字交付':selected?'只发给 '+selected.name:people.length===1?'负责人独立执行':mode==='work'?(multi?'负责人分工，独立步骤并行':'负责人分工并验收'):'成员依次发言，再由负责人汇总')),
              box('compose',
                !adding&&attached(image,()=>setImage(null)),!adding&&attached(file,()=>setFile(null)),
                h(MentionBox,{value:draftValue,set:setDraftValue,people:toWhom,send:submit,disabled:busy,editor:teamEditor,
                  menu,setMenu,recipient,setRecipient,placeholder,maxLength:adding&&(!bound||working)?4000:16000}),
                box('composeActions spread',
                  box('row',
                    toWhom.some(a=>a.enabled)&&iconButton('点名成员','at',()=>{setMenu(!menu);teamEditor.current?.focus()},'',busy),
                    !adding&&picker(docs,f=>uploadFile(f,true)),!adding&&iconButton('附加文件','clip',()=>docs.current?.click(),'',busy),
                    !draftNative&&!adding&&picker(files,attach,'image/png,image/jpeg,image/webp,image/gif'),
                    !draftNative&&!adding&&iconButton('附加图片','image',()=>files.current?.click(),'',busy),
                    selected&&span('leader ell','@'+selected.name)),
                  box('row',h('small',null,'Enter 发送，Shift + Enter 换行'),
                    h('button',{type:'button',className:'send primary',onClick:submit,disabled:busy||!draftValue.trim()||!!planIssue},
                      bound&&!working?'继续任务':draftNative?'创建任务':adding&&!selected?'补充要求':'发送',glyph('send')))))))
        }
        function board(){
          const main=collab.enabled&&tasks.length?tasks:nodes
          const completed=main.filter(n=>n.state==='done').length
          const percent=main.length?Math.floor(completed*100/main.length):0
          const group=tasks.length&&collab.enabled
          const edge=n=>h('button',{type:'button',key:n.slot,className:'taskLine '+(n.state==='done'?'done':n.state==='running'?'ready':''),
            onClick:()=>showTask(n)},span('stateico',glyph(n.state==='done'?'check':n.state==='running'?'play':'clock')),
            span('fill',span('ttl',n.phase),span('sub ell',n.name+' · '+(person(n.agent)?.isLeader?'负责人':n.model||'成员')),statistics(n),issue(n)),
            span('indicator',stepState(n)))
          const connector=()=>box('connector',h('svg',{viewBox:'0 0 20 24',fill:'none',stroke:'currentColor',strokeWidth:1.5},
            h('path',{d:'M10 0v20m-5-5 5 5 5-5'})))
          const tile=n=>{
            const a=person(n.agent,n.name)||{name:n.name},done=n.state==='done',paused=n.held||collab.paused
            const released=isFree(n)
            return h('div',{key:n.slot,className:'work taskTile'+(done?' done':paused?' paused':'')+(released?' released':'')},
              box('row taskTop',
                released?span('vacant',glyph('team')):miniature(a),
                h('button',{type:'button',className:'brief',title:n.todo||n.phase,onClick:()=>showTask(n)},
                  span('title',n.todo||n.phase),span('agent',released?'上次分配给 '+n.name:n.name,n.version>1?' · 第 '+n.version+' 版':''),
                  n.after?.length>0&&span('deps','依赖 '+n.after.join('、')),statistics(n)),
                span('tinyPct',n.state==='running'&&runBars(),collab.paused&&!done&&n.state!=='running'&&!released?'已暂停':stepState(n)),
                canHold(n)&&iconButton((n.held?'继续':'暂停')+n.name,n.held?'play':'pause',()=>hold(n),'',busy),
                done&&collab.canRework&&iconButton('返工 '+n.name,'reset',()=>show('rework',{slot:n.slot}),'',busy)),
              issue(n),
              n.writeScopes?.length>0&&h('button',{type:'button',className:'pathSummary',title:n.writeScopes.join('\n'),onClick:()=>showTask(n)},
                glyph('folder'),span('ell',n.writeScopes[0]),n.writeScopes.length>1&&span('s12','+'+(n.writeScopes.length-1))),
              collision(n),
              n.canAssign&&box('taskActions',
                ...[...(released?['claim']:['assign','release']),'scopes'].map(op=>
                  h('button',{type:'button',className:'plain',title:controlOps[op]+' · '+n.name,disabled:busy,key:op,onClick:()=>editTask(n,op)},controlOps[op]))))
          }
          const pre=nodes.filter(n=>n.phase!=='执行任务'&&n.phase!=='验收'&&n.phase!=='成员答疑'&&n.phase!=='整合答复'&&n.phase!=='处理补充')
          const post=nodes.filter(n=>n.phase!=='执行任务'&&!pre.includes(n))
          const delegated=room?messages.filter(m=>m.child&&m.kind==='step').slice(-4).reverse():[]
          const summary=native?nativeOverview(edge):draftNative?planPreview():nodes.length?box('',
            box('spread',span('summaryTitle',group?'执行分工进度':'本轮步骤进度'),h('strong',{className:'summaryPct'},percent,span('','%'))),
            h('div',{className:'meter',role:'progressbar','aria-label':'按已完成步骤计算','aria-valuenow':percent,'aria-valuemin':0,'aria-valuemax':100},
              h('span',{style:{width:percent+'%'}})),
            box('runInfo','已完成 '+completed+' / '+main.length+' 项',span('faintSep'),
              main.filter(n=>n.state==='running').length+' 项进行中',collab.round>1&&span('','第 '+collab.round+' 轮')),
            conflicts.length>0&&box('atConflict',glyph('info'),conflicts.length+' 项写入范围重叠，将错开执行。'),
            unclaimed.length>0&&box('atConflict',unclaimed.length+' 项等待认领，依赖它们的任务将等待。'),
            box('flow',...(group?[
              ...pre.map(edge),pre.length?connector():null,
              box('parallel'+(collab.paused?' hold':''),
                box('parallelHead',span('row',glyph('branch'),'并行分工'),span('',executing.length+' 人执行中 · 上限 '+collab.limit)),
                ...tasks.map(tile)),connector(),...post.map(edge),
              !post.some(n=>n.phase==='验收')&&box('taskLine',span('stateico',glyph('clock')),span('fill',
                span('ttl','汇总方案并验收'),span('sub ell',leadName+' · 负责人')),span('indicator','待开始'))
            ]:nodes.map(edge)))):null
          return h('aside',{className:'board','aria-label':'任务看板'},
            box('boardHead spread',h('h2',{className:'row'},glyph('panel'),'任务看板'),
              box('row',iconButton('看板说明','info',()=>show('info'),'tiny'),iconButton('收起看板','x',()=>setDrawer(''),'mobileOnly'))),
            box('scroller boardBody',summary||box('',
              box('hint',room?'常驻群聊由负责人接收消息。发起任务后可查看并行分工和交付结果。':
                blank?(people.length===1?'当前只有一位成员。添加更多成员后，可由负责人分工协作。':'选择「协作执行」，直接描述需求，负责人会安排成员。点名时只交给指定成员。'):
                running?'正在准备本轮任务，执行步骤会显示在这里。':'本轮没有可展示的执行步骤。'),
              box('miniTitle spread',room?'成员动态':'成员分工',span('s12',people.length+' 人')),
              ...people.map(a=>h('button',{key:a.id,type:'button',className:'taskLine',onClick:()=>showPerson(a)},
                miniature(a),span('fill',span('ttl ell',a.name),span('sub ell',a.activity||(a.isLeader&&a.duty==='负责人'?a.model:a.duty)||a.role||a.model)),
                span('indicator',!a.enabled?'停用':room?statusOf(a):a.isLeader?'负责人':'成员')))),
            delegated.length>0&&box('miniTitle spread','最近委派'),
            ...delegated.map(m=>h('div',{key:m.seq,className:'delegation'},renderMessage(m))),
            box('miniTitle spread',span('',room?'团队文件 ':'项目文件 ',span('s12',shared.length)),btn(span('row','查看全部',glyph('chev')),()=>goTab('files'),'plain')),
            box('miniFiles',shared.length?shared.slice(0,2).map(f=>fileCard(f)):span('s12','还没有共享文件'))),
            box('boardFoot',chat?.id?workButton('项目详情与审计','panel',()=>show('tools'),'subtle'):
              room&&profile?workButton('发起任务','plus',newProject,'subtle',busy):workButton('成员与分工','team',()=>show('members'),'subtle'),
              iconButton('刷新','reset',refresh,'',busy)))
        }
        function dialog(){
          if(!sheet)return null
          const a=person(sheet.id),n=nodes.find(n=>n.slot===sheet.slot)
          const modal=(title,body,...buttons)=>h(WorkDialog,{title,onClose:closeSheet,key:sheet.type},
            h('div',{className:'modalBody'},body,error&&h('div',{role:'alert',className:'flash failure'},error)),
            buttons.some(Boolean)&&box('modalFoot',...buttons))
          const info=rows=>h('dl',null,rows.filter(([,v])=>v!==null&&v!==undefined&&v!=='').map(([k,v])=>
            h(React.Fragment,{key:k},h('dt',null,k),h('dd',null,v))))
          const talk=a=>canPick(a)&&workButton('点名 '+a.name,'at',()=>pick(a),'primary',busy)
          const original=a=>a&&native?
            a.isLeader&&native.rootSession&&workButton('打开 DSH 根会话','chat',openRoot,'linebtn',busy):
            a&&(a.session||room&&a.enabled)&&workButton('打开 DSH 会话','chat',()=>openMember(a),'linebtn',busy)
          const rework=n=>n?.phase==='执行任务'&&n.state==='done'&&collab.canRework&&
            workButton('申请返工','reset',()=>show('rework',{slot:n.slot,round:collab.round}),'linebtn',busy)
          if(sheet.type==='person'&&a)return modal('成员详情',box('',
            box('modalPerson',miniature(a),box('fill',box('row',h('strong',null,a.name),a.isLeader&&span('leader','负责人')),box('s13',a.model))),
            info([['分工',a.duty||a.role||'团队成员'],['模型来源',a.provider],['状态',statusOf(a)],
              ['当前工作',a.activity||tasks.find(t=>t.agent===a.id&&!isFree(t))?.todo]]),
            a.power&&box('hint','会话空闲 15 分钟后自动休眠。历史记录保留，收到新任务时自动唤醒。'),
            memberStats(a)),
            powerControl(a),original(a),talk(a))
          if(sheet.type==='members')return modal('成员与分工',box('',people.map(memberLine),directory&&box('hint',directory)),
            room?.workspaceId&&workButton('打开工作区','folder',()=>action(()=>openWorkspace(room.workspaceId)),'subtle',busy))
          if(sheet.type==='settings')return modal('工作区与设置',box('',
            directory&&box('hint',directory),
            room?.workspaceId&&workButton('打开工作区','folder',()=>action(()=>openWorkspace(room.workspaceId)),'menu',busy),
            workButton('成员与原始会话','team',()=>show('members'),'menu'),
            chat?.id&&workButton('项目详情与审计','panel',()=>show('tools'),'menu'),
            ...Object.entries(bound?{}:modes).map(([key,label],i)=>workButton(label,['grid','team','history','panel','chat'][i],()=>back(key),'menu',busy))))
          if(sheet.type==='tools'&&chat?.id)return modal('项目详情与审计',box('at-home',
            info([['项目名称',chat.title],['工作目录',directory],['已记录的回复用量',messages.some(m=>Number.isFinite(m.tokens))?
              tokensLabel(messages.reduce((n,m)=>n+(m.tokens||0),0)):'暂无记录']]),
            conversation(true)))
          if(sheet.type==='info'&&(draftNative||native))return modal('关于'+taskTitle,box('',
            h('p',null,treeMode?'按照上级和下级拆分工作。上级会接收下级交付的结果。':'任务按所选成员的顺序轮流分配，每项都有自己的子会话和状态。'),
            h('p',null,'进度只计算执行成员的任务。全部执行完毕后，负责人再汇总结果。'),
            h('p',null,'原生项目只读，使用文字交付。可从任务明细打开 DSH 子会话。执行中不能追加点名或更换分工，失败后可按提示重试。')))
          if(sheet.type==='info')return modal('关于任务看板',box('',
            h('p',null,'进度按本轮已完成的执行分工计算。没有并行分工时，按已记录步骤计算。模型执行中只显示状态。'),
            h('p',null,'没有依赖的任务可以同时执行。成员可在项目内互发消息，等待回复和整合后再安排下游工作。'),
            h('p',null,'暂停会阻止后续调度，当前请求正常结束。暂停单个成员也会让依赖它的任务等待。'),
            h('p',null,'可在待执行的任务上调整分工、声明写入范围。释放的任务需要重新认领。'),
            h('p',null,'耗时和用量采用已记录的实际调用数据，缺失时不会按零计入。'),
            h('p',null,'项目完成后，在已交付的执行步骤上选择返工，提交修改意见。')))
          if(sheet.run!==item.run)return modal('进度已变更',h('p',null,'本轮任务已经切换，请关闭后重新选择。'))
          if(['control','node','rework'].includes(sheet.type)&&(sheet.round!==collab.round||sheet.revision!==collab.revision))
            return modal('任务版本已更新',box('hint','其他操作改变了本轮分工。旧表单没有提交，请核对最新版本。'),
              n&&btn('查看最新任务',()=>showTask(n),'primary'))
          if(sheet.type==='control'&&n)return manage(n,modal)
          if(sheet.type==='stop'&&working)return modal('停止任务',h('p',null,'停止会中断当前请求，已经完成的文件写入等操作不会撤销。'),
            btn('取消',closeSheet,'linebtn'),btn('确认停止',()=>onAction('stop'),'primary destructive',busy))
          if(sheet.type==='resume'&&item.resumable)return modal('恢复未完成步骤',h('p',null,native?'将保留已完成的任务，继续未完成的任务和汇总，可能产生新的模型用量。':'请先检查上一次失败的步骤是否执行过写入操作，避免重复修改。'),
            btn('取消',closeSheet,'linebtn'),btn('确认恢复',()=>onAction('resume'),'primary',busy))
          if(sheet.type==='retryNative'&&native?.canRetry)return modal('重试失败项',box('',
            h('p',null,'已完成的任务将保留。系统会重新执行失败项，并继续未完成的任务和汇总，可能产生新的模型用量。'),
            native.failed>0&&box('atConflict',native.failed+' 项失败，请核对任务明细中的原因。')),
            btn('取消',closeSheet,'linebtn',busy),btn('确认重试',()=>update('retryNative'),'primary',busy))
          if(sheet.type==='node'&&n?.native)return modal('第 '+n.index+' 项 · '+n.name,box('',
            info([['状态',stepState(n)],['任务',n.todo],['执行成员',n.name],['模型',n.model],
              ['上级成员',treeMode?n.parentName:null],['分工层级',treeMode?n.depth:null],['会话深度',n.nativeDepth],
              ['原生任务板',n.board?({pending:'待执行',in_progress:'执行中',completed:'已完成'})[n.board.status]||'待同步':null],
              ['同步提示',n.board?.error],
              ['开始时间',n.stats?.started?format(n.stats.started):null],['耗时',elapsed(n.stats?.elapsedMs)],
              ['已用 Token',tokensLabel(n.stats?.tokens)],['尝试次数',n.attempt||null]]),
            n.waitingForCapacity&&box('hint','DSH 子会话名额已满，出现空位后会自动继续。'),
            issue(n),
            n.previous?.length>0&&h('details',{className:'pastAttempts'},
              h('summary',null,'历史尝试 · '+n.previous.length+' 次'),
              ...n.previous.map((attempt,i)=>h('div',{key:attempt.session||i,className:'attemptRecord'},
                box('spread',h('strong',null,'第 '+(i+1)+' 次'),
                  attempt.session&&attempt.parentSession&&workButton('查看原会话','chat',()=>openNative(attempt),'linebtn',busy)),
                statistics(attempt),issue(attempt)))),
            n.result&&box('nativeResult',h('h3',null,'执行结果'),h('pre',null,n.result))),
            n.session&&n.parentSession&&workButton('打开 DSH 子会话','chat',()=>openNative(n),'linebtn',busy),
            n.state==='failed'&&native?.canRetry&&btn('重试全部失败项',()=>show('retryNative'),'primary',busy))
          if(sheet.type==='node'&&n){
            const owner=isFree(n)?null:person(n.agent,n.name)
            return modal(n.phase,box('',info([['执行成员',isFree(n)?'待认领':n.name],['使用模型',n.model],['状态',stepState(n)],
              ['任务要求',n.todo],['依赖成员',n.after?.join('、')],['写入范围',n.writeScopes?.join('\n')],
              ['交付版本',n.version],['任务修订',n.revision],['尝试次数',n.attempt||null],
              ['开始时间',n.stats?.started?format(n.stats.started):null],['实际耗时',elapsed(n.stats?.elapsedMs)],
              ['已用 Token',tokensLabel(n.stats?.tokens)],['最近更新',n.ts?format(n.ts):null]]),
              issue(n),collision(n),
              n.slot==='project-summary'&&finalDelivery&&box('nativeResult',h('h3',null,'汇总内容'),h('pre',null,finalDelivery.text)),
              !isFree(n)&&n.held&&box('hint','该成员已暂停，当前请求正常结束。依赖它的任务会等待。')),
              n.canAssign&&btn(isFree(n)?'认领任务':'调整分工',()=>editTask(n,isFree(n)?'claim':'assign'),'subtle',busy),
              original(owner),talk(owner),rework(n),
              canHold(n)&&workButton(n.held?'继续执行':'暂停执行',n.held?'play':'pause',()=>hold(n),'linebtn',busy))
          }
          if(sheet.type==='rework'&&n&&collab.canRework&&sheet.round===collab.round&&n.state==='done'){
            const affected=new Set([n.name])
            for(let i=0;i<tasks.length;i++)for(const t of tasks)if(t.after?.some(name=>affected.has(name)))affected.add(t.name)
            return modal('申请返工 · '+n.name,box('',
              h('p',null,n.todo),box('hint','将重新执行 '+[...affected].join('、')+' 的分工并重新验收，会产生新的模型调用。'),
              field('需要修改什么？',input(reason,setReason,'说明问题、修改要求和验收标准',4000,true))),
              btn('取消',closeSheet,'linebtn'),btn('提交返工',()=>update('rework',{agent:n.agent,slot:n.slot,text:reason.trim(),round:sheet.round,revision:sheet.revision}),'primary',busy||!reason.trim()))
          }
          return modal('状态已更新',h('p',null,'当前操作已不可用，请关闭后查看最新进度。'))
        }
        const classes=['workbench',collapsed.side&&'hideSide',collapsed.board&&'hideBoard',drawer==='side'&&'openSide',drawer==='board'&&'openBoard'].filter(Boolean).join(' ')
        return h('div',{className:classes,ref:workRef,onKeyDown:e=>{
          if(e.key==='Escape'&&drawer){e.preventDefault();e.stopPropagation();setDrawer('')}
        }},sidebar(),header(),chatPane(),board(),h('div',{className:'backdrop',onClick:()=>setDrawer('')}),dialog())
      }
      function library() {
        const team=view==='team',history=view==='log'
        const filtered=profiles.filter(a=>a.kind===view)
        const list=(history?threads:filtered).filter(p=>[p.name,p.title,p.role,find(p.owner)?.name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
        const add=()=>team&&!agents.length?create('agent'):create(view)
        const addText=team&&agents.length?'＋ 新建团队':'＋ 新建智能体'
        return box('',
          line(box('at-fill',h('h1',null,'智能体与团队'),hint('使用 DSH 中的模型，单独对话或交给固定团队。')),
            btn('刷新',()=>action(reload),'border',busy),['agent','team'].includes(view)&&btn(addText,add,'primary',busy||!ready)),
          box('at-nav',...Object.entries(modes).map(([key,name])=>btn(name+(['usage','qq'].includes(key)?'':' '+(key==='log'?threads.length:profiles.filter(a=>a.kind===key).length)),()=>back(key),view===key?'on':'',busy))),
          alert,
          !ready?hint('正在读取 DSH 模型和本地档案…'):view==='usage'?budget():view==='qq'?qqPage():h(React.Fragment,null,
            team&&enterNative&&h(WorkspaceManager,{profiles,renderFactorySlot,open,createTeam:add}),
            team&&enterNative&&h('h2',{className:'at10-head'},'固定团队'),
            history&&box('at-item',row(...[['all','全部'],['running','运行中'],['approval','待审批'],['blocked','待处理'],['done','已完成']].map(([key,name])=>btn(name,()=>setFocus(key),key===focus?'primary':'border')))),
            (history?threads:filtered).length>4&&h('div',{style:{marginBottom:16}},input(query,setQuery,history?'搜索任务或智能体':'搜索名称或职责',120)),
            !list.length?box('at-empty',box('at-avatar',h(Icon,{size:30})),h('h2',null,query?'没有匹配项':history?'还没有任务记录':team?'组建固定团队':'创建第一位智能体'),
              h('p',null,query?'试试其他关键词。':history?'单聊和团队任务将在这里保存。':team?'选择已有智能体和负责人。保存后，下一次只需输入任务。':'为它选择擅长的工作和模型。保存后可立即对话，也能加入多个团队。'),
              !query&&!history&&btn(addText,add,'primary',busy)):history?logs(list.filter(t=>focus==='all'||t.status===focus)):
            box('at-grid',list.map(p=>{
              const members=team?p.members.map(m=>find(m.id)):[p]
              const unavailable=members.find(a=>!a?.enabled || !modelOf(a))
              const recent=threads.find(t=>t.owner===p.id)
              return h('article',{className:'at-card',key:p.id},
                line(row(avatar(p),box('at-fill',h('h2',null,p.name),hint(team?p.members.length+' 人 · '+find(p.leader)?.name+' 负责':modelOf(p)?.providerName || p.provider))),btn('编辑',()=>edit(p),'border',busy)),
                row(team?members.map(a=>h('span',{key:a.id,className:'at-tag'},a.name)):tag(p.model),team&&p.assistant&&tag('私聊助手 · '+(find(p.assistant)?.name||'不可用'),true),!team&&p.channel==='qq'&&tag('QQ 机器人',true),!team&&modelOf(p)?.image&&tag('支持图片',true)),
                box('at-desc',p.role|| (team?'已保存成员与分工':'独立智能体')),
                unavailable&&hint(unavailable.name+(!unavailable.enabled?' 已停用':' 的模型不可用')),
                line(team&&btn('发起任务',()=>newChat(p),'border',busy||!!unavailable),
                  team&&enterNative&&btn('高级工作台',()=>openTeam(p),'border',busy),
                  btn(team?'进入团队':'独立对话',()=>team?(enterNative?action(()=>enterNative(p.id)):openTeam(p)):newChat(p),'primary',busy||(!team&&!!unavailable)),
                  recent&&btn(recent.status==='approval'?'待审批 ›':recent.status==='running'?'查看进度 ›':'继续上次 ›',()=>resume(recent.id),'',busy)))
            }))))
      }
      if(inTeam)return h('div',{className:'at7 notranslate',lang:'zh-CN',translate:'no'},h('style',null,style+workStyle),workspace())
      return h('div',{className:'at-home notranslate',lang:'zh-CN',translate:'no'},h('style',null,style),box('at-wrap',close&&btn('‹ 原会话',close,'border'),draft?editor():chat?conversation():library()))
    }
    // Keep DSH's own markdown, tool cards, file picker and input state intact.
    // Its assistant renderer is a single keyed slot with no prefix extension.
    function decorate(root,speaker,mention){
      const selector='[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"])'
      const badge=()=>{
        const node=document.createElement(mention?'button':'div')
        node.className='at-native-sender'
        if(mention){node.type='button';node.title='@'+speaker.name;node.onclick=mention}
        const p=portrait(speaker)
        const img=document.createElement(p.src?'img':'span')
        if(p.src){img.src=p.src;img.alt=''}else{img.textContent=p.symbol;img.style.background=p.tint}
        node.append(img,document.createTextNode(speaker.name))
        if(speaker.isLeader){
          const role=document.createElement('small')
          role.textContent='负责人';node.append(role)
        }
        return node
      }
      const mark=row=>{
        if(row.closest('[data-conversation-content]')!==root||row.querySelector(':scope > .at-native-sender'))return
        row.prepend(badge())
      }
      const observer=new MutationObserver(changes=>{
        for(const change of changes)for(const el of change.addedNodes){
          if(el.nodeType!==1||el.classList.contains('at-native-sender'))continue
          if(el.matches(selector))mark(el)
          else el.querySelectorAll(selector).forEach(mark)
        }
      })
      root.querySelectorAll(selector).forEach(mark)
      observer.observe(root,{childList:true,subtree:true})
      return ()=>{observer.disconnect();root.querySelectorAll('.at-native-sender').forEach(n=>{
        if(n.closest('[data-conversation-content]')===root)n.remove()
      })}
    }
    const nativeStyle=`
      .at18-feed{margin-block:18px 4px;padding:0;display:flex;flex-direction:column;gap:12px;text-align:start;align-self:stretch}
      .at18-line{padding:5px 0;align-self:stretch}
      .at18-line .at9-byline{display:flex;flex-wrap:wrap;align-items:center;margin-bottom:4px}
      .at18-line .at9-byline strong{font-size:14px}
      .at18-order{font-size:15px;line-height:1.7;white-space:pre-wrap}
      .at18-tag,.at18-more,.at18-palette button,.at18-badge{border:0;cursor:pointer;border-radius:6px;padding:2px 6px;font:inherit;color:var(--at9-sea);background:var(--at9-pale)}
      .at18-tag{font-weight:550;margin-inline-end:6px}
      .at18-own{gap:9px;align-items:center;margin-bottom:6px}
      .at18-progress{display:flex;flex-wrap:wrap;align-items:center;gap:5px 10px;color:var(--at9-dim);font-size:12.5px;padding-inline-start:47px;line-height:1.6}
      .at18-check{font-weight:600;color:var(--at9-sea)}
      .at18-tools,.at18-native{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}
      .at18-tools .at18-more{font-size:12px;letter-spacing:1px;line-height:22px;min-width:28px;display:inline-grid;place-items:center;color:var(--at9-dim);background:transparent}
      .at18-tools .at18-more:hover,.at18-tools .at18-more[aria-expanded=true]{background:var(--at9-wash);color:inherit}
      .at18-tools .at18-badge{font-size:12px}
      .at18-menu{position:fixed;z-index:2147483500;width:min(214px,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain;box-sizing:border-box;padding:6px;border-radius:13px;border:1px solid var(--at9-border);box-shadow:0 8px 32px #1112,0 1px 4px #1111;color:light-dark(#222629,#eee);background:light-dark(#fff,#252629);text-align:start}
      .at18-menu.form{width:min(350px,calc(100vw - 16px));padding:15px;display:grid;gap:10px}
      .at18-menu textarea,.at18-menu select{box-sizing:border-box;background:var(--at9-wash);border:1px solid var(--at9-border);border-radius:8px;width:100%;color:inherit;font:inherit;padding:8px;min-width:0;resize:vertical}
      .at18-menu option{background:light-dark(white,#252629);color:inherit}
      .at18-menu hr{margin:5px 4px;border:0;border-block-start:1px solid var(--at9-border)}
      .at18-menu .at18-choice{display:block;padding:7px 12px;font:inherit;font-size:14px;text-align:start;border:0;background:none;color:inherit;cursor:pointer;width:100%;border-radius:7px}
      .at18-menu .at18-choice:hover,.at18-menu .at18-choice:focus-visible{background:var(--at9-wash)}
      .at18-menu .at18-choice.danger{color:var(--at9-warn)}
      .at18-quote{border-inline-start:3px solid var(--at9-sea);padding-inline-start:9px;max-height:8em;overflow:auto;color:var(--at9-dim);white-space:pre-wrap}
      .at18-palette{display:flex;justify-content:space-around;gap:1px}
      .at18-palette button{font-size:17px;padding:3px;background:none}
      .at18-palette button:hover,.at18-palette button[aria-pressed=true]{background:var(--at9-pale)}
      .at18-removed{color:var(--at9-dim);font-size:12px;text-align:center;margin:10px auto}
      [data-at18-hidden]>[data-slot="conversation.chat.node"],[data-at18-hidden]>.at-native-sender{display:none!important}
      .at18-board{border-top:1px solid var(--at9-border);padding:10px 0 5px;margin-top:14px}
      .at19-tree{--rail:color-mix(in srgb,var(--at9-sea) 32%,var(--at9-border));--branch:33px;border-top:none;margin-top:0;min-width:0}
      .at19-tree .at19-head{display:flex;align-items:center;gap:7px;min-height:30px;margin-bottom:6px}
      .at19-tree .at19-head strong{font-size:14px;font-weight:620}
      .at19-tree svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.8;flex:none}
      .at19-head>svg{color:var(--at9-sea);width:17px;height:17px}
      .at19-tree .at19-chain{margin:0 0 9px;border:1px solid var(--at9-border);border-radius:12px;overflow:hidden}
      .at19-tree .at19-chain.live{border-color:color-mix(in srgb,var(--at9-sea) 36%,var(--at9-border))}
      .at19-tree .at19-call,.at19-tree .at19-root,.at19-tree .at19-captain{display:flex;width:100%;min-width:0;text-align:start;align-items:flex-start;gap:9px;padding:9px 8px;background:none;font:inherit;color:inherit;border:none}
      .at19-tree .at19-root{padding:11px 12px;background:var(--at9-wash)}
      .at19-tree button.at19-call,.at19-tree button.at19-root{cursor:pointer;white-space:normal;transition:background .14s}
      .at19-tree button.at19-call:hover,.at19-tree button.at19-root:hover{background:color-mix(in srgb,currentColor 7%,transparent)}
      .at19-tree button.at19-call:focus-visible,.at19-tree button.at19-root:focus-visible{outline:2px solid var(--at9-sea);outline-offset:-2px}
      .at19-tree button.at19-call.active{background:var(--at9-pale)}
      .at19-root>img,.at19-call>img,.at19-captain>img{margin-top:1px}
      .at19-tree .at19-body{display:block;min-width:0;flex:1;line-height:1.5}
      .at19-tree .at19-line{display:flex;align-items:center;gap:6px;min-width:0;min-height:21px}
      .at19-line strong{font-size:13.5px;font-weight:600}
      .at19-line .at9-role{flex:none}
      .at19-tree .at19-stamp{font-size:11.5px;color:var(--at9-dim);flex:none}
      .at19-tree .at19-caption,.at19-tree .at19-message{display:block;font-size:12.5px;margin-top:2px;line-height:1.55}
      .at19-tree .at19-caption{color:var(--at9-dim)}
      .at19-tree .at19-message{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:13px}
      .at19-root[aria-expanded=false] .at19-message{-webkit-line-clamp:1}
      .at19-tree .at19-line>.ico{color:var(--at9-dim);height:13px;width:13px}
      .at19-tree .at19-summary{margin-inline-start:auto;display:flex;align-items:center;gap:6px;font-size:11.5px;white-space:nowrap;color:var(--at9-dim)}
      .at19-tree .at19-summary svg{width:14px;height:14px}
      .at19-tree .at19-list,.at19-tree .at19-list li{list-style:none;padding:0;margin:0;min-width:0;position:relative}
      .at19-tree .at19-main{padding:5px 7px 6px 5px}
      .at19-tree .at19-list>li{padding-inline-start:var(--branch)}
      @container at-native (max-width:360px){
        .at19-tree .at19-list .at19-list .at19-list{--branch:21px}
        .at19-tree .at19-list .at19-list .at19-list .at19-line{flex-wrap:wrap}
        .at19-tree .at19-list .at19-list .at19-list .at19-name{min-width:min(100%,70px)}
      }
      .at19-tree .at19-list>li:before,.at19-tree .at19-list>li:after{content:"";position:absolute;inset-inline-start:21px;border-inline-start:1.5px solid var(--rail);pointer-events:none}
      .at19-tree .at19-list>li:before{top:0;bottom:0}
      .at19-tree .at19-list>li:last-child:before{display:none}
      .at19-tree .at19-list>li:after{top:0;height:23px;width:calc(var(--branch) - 18px);border-end-start-radius:9px;border-bottom:1.5px solid var(--rail)}
      .at19-tree .at19-main>li:first-child:after,.at19-tree .at19-main>li:first-child:before{top:-5px}
      .at19-tree .at19-main>li:first-child:after{height:28px}
      .at19-tree .at19-list>li:has(> .at19-list)>.at19-call:after,.at19-tree .at19-captain:after{content:"";position:absolute;inset-inline-start:21px;top:41px;bottom:0;border-inline-start:1.5px solid var(--rail);pointer-events:none}
      .at19-tree .at19-call,.at19-tree .at19-captain{position:relative;border-radius:8px}
      .at19-tree .at19-captain{padding-block:9px 10px;align-items:center}
      .at19-tree .at19-name{min-width:0}
      .at19-tree .at19-status{display:inline-flex;align-items:center;gap:5px;flex:none;font-size:11.5px;line-height:1.6;margin-inline-start:auto;white-space:nowrap;color:var(--at9-dim)}
      .at19-tree .at19-status:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
      .at19-tree .at19-status.done,.at19-tree .at19-note{color:var(--at9-sea)}
      .at19-tree .at19-status.running,.at19-tree .at19-status.recovering{color:light-dark(#2762be,#92c5ff)}
      .at19-tree .at19-status.running:before{box-shadow:0 0 0 3px color-mix(in srgb,currentColor 13%,transparent)}
      .at19-tree .at19-status.approval{color:light-dark(#996116,#eeb35c)}
      .at19-tree .at19-status:is(.failed,.interrupted,.blocked,.rejected),.at19-tree .at19-failure{color:var(--at9-warn)}
      .at19-tree .at19-meta{display:flex;align-items:center;gap:5px 8px;flex-wrap:wrap;color:var(--at9-dim);font-size:11.5px;margin-top:4px;font-variant-numeric:tabular-nums}
      .at19-tree .at19-model{max-width:100%;color:var(--at9-dim)}
      .at19-tree .at19-model:not(:last-child){max-width:56%}
      .at19-tree .at19-metrics{white-space:normal}
      .at19-tree .at19-info{border-top:1px solid var(--at9-border);padding:11px 13px 12px}
      .at19-tree .at19-info .at9-taskBody{padding:0;border:0;margin:0}
      .at19-tree .at19-info .at9-result{margin-top:6px}
      .at19-tree .at19-info .at9-plain{max-height:24dvh;overflow:auto}
      .at19-tree .at19-info .at9-small{margin:6px 0}
      .at19-tree .at19-info .at9-links{margin-top:8px}
      .at19-tree .at19-detailHead{flex-wrap:wrap}
      .at19-tree .at19-deep>li{padding-inline-start:0}
      .at19-tree .at19-deep>li:before,.at19-tree .at19-deep>li:after{display:none}
      .at19-tree .at19-list>li:has(> .at19-deep)>.at19-call:after{display:none}
      .at19-tree .at19-progress{font-size:12px;color:var(--at9-dim);margin:8px 0}
      .at19-tree .at19-progress summary{cursor:pointer;color:var(--at9-sea)}
      .at19-tree .at19-progress time{font-variant-numeric:tabular-nums;margin-inline-end:6px}
      .at19-tree .at19-status.waiting{color:light-dark(#7054af,#c8acff)}
      @container at-native (max-width:420px){
        .at19-tree{--branch:26px}
        .at19-tree .at19-root{padding-inline:9px}
        .at19-tree .at19-call,.at19-tree .at19-captain{gap:7px;padding-inline-end:4px}
        .at19-tree .at19-line{gap:4px}
        .at19-tree .at19-main{padding-inline:2px 5px}
        .at19-tree .at19-line .at9-role{max-width:32%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .at19-tree .at19-model:not(:last-child){max-width:100%}
      }
      @container at-native (max-width:320px){
        .at19-tree .at19-stamp{display:none}
        .at19-tree .at19-call .at19-line{flex-wrap:wrap}
        .at19-tree .at19-call .at19-name{min-width:min(45%,64px)}
        .at19-tree .at19-main{padding-inline-start:0}
      }
      .at18-board .at9-ell{display:block}
      .at18-anchor{max-height:10em;overflow:auto;white-space:pre-wrap}
      .at-native-sender,.at-native-dock{display:flex;align-items:center;gap:8px;color:inherit;font:600 14px/1.4 system-ui;border:0;background:none;padding:0;margin:0 0 7px;text-align:left;overflow-wrap:anywhere}
      [data-chat-flow-kind="assistant-step"]:has(> .at-native-sender):not(:has(> [data-slot="conversation.chat.node"]:empty)){padding-inline-start:50px;position:relative}
      [data-chat-flow-kind="assistant-step"]:has(> [data-slot="conversation.chat.node"]:empty)>.at-native-sender{display:none}
      [data-chat-flow-kind="assistant-step"]>.at-native-sender{min-height:25px;position:relative}
      .at-native-sender span,.at-native-sender img{position:absolute;inset-inline-start:-50px;top:0}
      .at-native-sender span,.at-native-sender img{display:grid;place-items:center;width:38px;height:38px;border-radius:10px;font-size:24px;object-fit:cover;flex:none}
      .at-native-sender small{font-size:12px;color:light-dark(#137964,#63d1ae);background:#15987916;padding:3px 7px;border-radius:5px}
      button.at-native-sender,.at-native-dock button{cursor:pointer}
      .at9{--at9-sea:light-dark(#0b735f,#72dfc4);--at9-dim:color-mix(in srgb,currentColor 63%,transparent);--at9-wash:color-mix(in srgb,currentColor 4%,transparent);--at9-border:color-mix(in srgb,currentColor 13%,transparent);--at9-pale:light-dark(#e8f5ef,#163d35);--at9-warn:light-dark(#ac4636,#ffab9f);font:13px/1.58 system-ui,"Microsoft YaHei",sans-serif;font-weight:400;overflow-wrap:anywhere;color:inherit;min-width:0}
      .at9:is(.at9-message,.at9-side),.at9-question,.at9-speech,.at9-side *{box-sizing:border-box}
      .at9-row,.at9-byline,.at9-links,.at9-sideFoot,.at9-person,.at9-state,.at9-file{display:flex;align-items:center;gap:7px;min-width:0}
      .at9-fill{flex:1;min-width:0}.at9-ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
      .at9 .at9-subtle,.at9-byline time,.at9-links,.at9-count{font-size:12px;color:var(--at9-dim)}
      .at9 .at9-subtle{font-weight:400;line-height:1.6}
      .at9 .at9-role,.at9 .at9-count{font-size:11px;background:var(--at9-wash);border-radius:5px;padding:1px 6px;color:var(--at9-dim);font-weight:500}
      .at9 .at9-state{font-size:11.5px;color:var(--at9-dim);gap:4px;white-space:nowrap}
      .at9 .eq{display:inline-flex;align-items:center;gap:2px;height:12px}
      .at9 .eq i{display:block;background:currentColor;border-radius:2px;width:2px;height:7px;animation:at9-wave 1.2s ease-in-out infinite}
      .at9 .eq i:nth-child(2){animation-delay:-.6s;height:11px}
      .at9 .eq i:nth-child(3){animation-delay:-.3s;height:9px}
      .at9 .eq i:nth-child(4){animation-delay:-.9s;height:6px}
      @keyframes at9-wave{0%,100%{transform:scaleY(.65)}50%{transform:scaleY(1.18)}}
      @media(prefers-reduced-motion:reduce){.at9 .eq i{animation:none}}
      .at9 .at9-state.done,.at9 .at9-state.running,.at9 .at9-state.recovering{color:var(--at9-sea)}
      .at9 .at9-state.approval{color:light-dark(#945a12,#ffbc6b)}
      .at9 .at9-state.blocked,.at9 .at9-state.interrupted,.at9 .at9-state.failed{color:var(--at9-warn)}
      .at9 .at9-error{color:var(--at9-warn);font-size:12px;font-weight:400;white-space:pre-wrap;overflow-wrap:anywhere;margin:7px 0}
      .at9 .at9-plain{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
      .at9 .at9-small{font-size:12.5px;line-height:1.6;white-space:pre-wrap}
      .at9 :is(.at9-face,.at9-link,.at9-icon,.at9-at,.at9-primary,.at9-action,.at9-taskTitle,.at9-launch,.at9-toggle,.at9-mention){cursor:pointer;border:0;background:transparent;color:inherit;font:inherit;display:inline-flex;align-items:center;justify-content:center;gap:5px;text-align:start;border-radius:8px;padding:6px 9px;transition:background .15s}
      .at9 :is(.at9-face,.at9-link,.at9-icon,.at9-at,.at9-primary,.at9-action,.at9-taskTitle,.at9-launch,.at9-toggle,.at9-mention):focus-visible,.at9-side :is(input,textarea):focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      .at9 :is(.at9-face,.at9-link,.at9-icon,.at9-at,.at9-action,.at9-taskTitle,.at9-launch,.at9-toggle,.at9-mention):hover{background:var(--at9-wash)}
      .at9 :is(.at9-launch,.at9-primary,.at9-at,.at9-action):disabled{opacity:.5;cursor:default}
      .at9 .at9-primary{background:light-dark(#147a66,#148775);color:white;min-height:32px;font-weight:550;white-space:nowrap;padding:6px 12px}
      .at9 .at9-primary:hover:not(:disabled){background:#116c5b}
      .at9 .at9-wide{width:100%;margin-top:12px}
      .at9 .at9-icon{width:27px;height:27px;padding:3px;color:var(--at9-dim)}
      .at9 .at9-action{border:1px solid var(--at9-border)}
      .at9 .at9-link{padding:2px 4px;font-size:12px;color:var(--at9-sea)}
      .at9 .at9-at{background:var(--at9-pale);color:var(--at9-sea);font-size:14px;font-weight:600;padding:2px 7px}
      .at9 .at9-face{padding:0;flex:none}
      .at9-side .ico,.at9-file .ico{display:block;flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
      .at9.at-native-dock{box-sizing:border-box;width:calc(100% - 2 * var(--dsh-composer-side-clearance,16px));max-width:var(--dsh-composer-card-max-width,872px);margin-inline:auto;text-align:start}
      .at9.at-native-dock:empty{display:none}
      .at9-links,.at9-sideFoot,.at9-byline{flex-wrap:wrap}
      .at9.at-tools,.at9.at-head{display:inline-flex;flex:none;align-items:center;gap:3px;vertical-align:middle;white-space:nowrap}
      .at9.at-tools .at-tool,.at9.at-head .at-tool{height:32px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:0 7px;border-radius:8px;border:0;background:none;cursor:pointer;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:13px;line-height:18px;white-space:nowrap}
      .at9.at-tools .at-tool:hover,.at9.at-head .at-tool:hover,.at9.at-tools .at-tool[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,var(--at9-wash));color:var(--dsw-alias-label-primary,inherit)}
      .at9 .at-tool:disabled{opacity:.45;cursor:default}
      .at9 .at-tool svg{display:block;flex:none}
      .at9 .at-tool.at-targeted{color:var(--at9-sea)}
      .at9 .at-busy{font-size:11px;color:var(--at9-sea);padding:2px 5px;background:var(--at9-pale);border-radius:5px}
      .at9.at-tools .at9-toggle{width:30px;padding:0}
      .at9.at-native-dock>.at-tools{margin-bottom:5px}
      .at9.at-native-dock>.at9-subtle{padding:4px 8px 6px}
      .at9.at-people{box-sizing:border-box;position:fixed;z-index:100000;overflow:auto;overscroll-behavior:contain;max-width:calc(100vw - 20px);width:308px;padding:5px;border:1px solid var(--dsw-alias-border-l2,var(--at9-border));background:var(--dsw-specific-input-major,light-dark(white,#252729));color:var(--dsw-alias-label-primary,inherit);border-radius:14px;box-shadow:0 6px 26px #0002,0 2px 6px #0001}
      .at-people .at-people-title{padding:6px 9px;font-size:12px;color:var(--at9-dim);display:flex;align-items:center;gap:8px}
      .at-people .at-person{display:flex;align-items:center;text-align:start;font:inherit;gap:10px;color:inherit;cursor:pointer;width:100%;padding:7px 9px;border-radius:9px;background:transparent;border:0;box-sizing:border-box}
      .at-people .at-person:focus,.at-people .at-person:hover{background:var(--dsw-alias-interactive-bg-hover,var(--at9-wash));outline:none}
      .at-people .at-person:focus-visible{box-shadow:inset 0 0 0 1px var(--at9-sea)}
      .at-people .at-person b,.at-people .at-person small{display:block}
      .at-people .at-person b{font-weight:550}
      .at-people .at-person small{color:var(--at9-dim);font-size:11.5px}
      .at-people .at-selected{color:var(--at9-sea);font-weight:550}
      @container (max-width:590px){.at9.at-tools .at-tool,.at9.at-head .at-tool{width:30px;padding:0}.at-tools .at-label,.at-head .at-label,.at-head .at-busy{display:none}}
      @media(max-width:650px){.at9.at-head .at-tool{width:30px;padding:0}.at-head .at-label,.at-head .at-busy{display:none}}
      .at9-inline{max-height:46dvh;height:400px;border:1px solid var(--at9-border);margin-top:10px;border-radius:13px;overflow:hidden}
      .at9-message{width:100%;padding:4px 0 12px;font-size:14px;line-height:1.65}
      .at9-question{display:flex;justify-content:flex-end;margin-bottom:21px}
      .at9-prompt{max-width:86%;font-size:14px;background:var(--at9-wash);padding:11px 16px;border-radius:17px 17px 4px 17px;white-space:pre-wrap;overflow-wrap:anywhere}
      .at9-prompt b{color:var(--at9-sea);font-weight:550}
      .at9-file{font-size:12px;color:var(--at9-dim);margin-top:6px}
      .at9-speech{display:flex;align-items:flex-start;gap:12px}
      .at9-body{flex:1;min-width:0}
      .at9-byline{min-height:27px;gap:8px;margin-bottom:5px;font-size:13.5px}
      .at9-byline time{font-variant-numeric:tabular-nums}
      .at9-links{margin-top:8px;gap:4px 10px}
      .at9-answer{font-size:15px;line-height:1.7;min-width:0;overflow-wrap:anywhere}
      .at9-side{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;background:transparent;container:at-native / inline-size}
      .at9-sideTop,.at9-sideFoot{padding:15px 16px;border-bottom:1px solid var(--at9-border);flex:none}
      .at9-sideTop>.at9-row>svg{color:var(--at9-sea)}
      .at9-side h2,.at9-side h3{color:inherit;line-height:1.55;font-weight:600;margin:0}
      .at9-side h2{font-size:15px}
      .at9-side h3{font-size:13px;display:flex;align-items:center;gap:8px;margin:19px 0 7px}
      .at9-side .at9-scroll h3:first-child{margin-top:10px}
      .at9-sideFoot{border-bottom:0;border-top:1px solid var(--at9-border);padding:12px 16px;gap:8px}
      .at9-scroll{min-height:0;overflow:auto;flex:1;padding:4px 16px 20px;overscroll-behavior:contain}
      .at9-person{padding:8px 0;gap:10px}
      .at9-person strong{font-size:13px;font-weight:550}
      .at9-sideTop>.at9-subtle{margin-top:3px}
      .at9-empty,.at9-form,.at9-approval,.at9-result{background:var(--at9-wash);border-radius:10px;padding:11px 12px;font-size:12.5px;line-height:1.65;margin-top:9px}
      .at9-empty{color:var(--at9-dim)}
      .at9-form label{font-weight:500;cursor:pointer}
      .at9-form .at9-row{justify-content:space-between;flex-wrap:wrap}
      .at9-form .at9-row label{display:flex;align-items:center;font-size:12px;gap:5px}
      .at9-form input[type=checkbox]{appearance:auto;width:14px;height:14px;margin:0;accent-color:var(--at9-sea)}
      .at9-form textarea,.at9-approval input{display:block;margin:7px 0 10px;border:1px solid var(--at9-border);background:light-dark(#fff,#242826);font:inherit;color:inherit;width:100%;border-radius:9px;resize:vertical;padding:9px 10px;min-width:0}
      .at9-approval .at9-plain,.at9-result .at9-plain{max-height:32dvh;overflow:auto;margin-top:8px}
      .at9-result summary{cursor:pointer}
      .at9-task{margin:8px 0;border:1px solid var(--at9-border);border-radius:11px;overflow:hidden}
      .at9-task.selected{border-color:color-mix(in srgb,var(--at9-sea) 40%,transparent)}
      .at9-task .at9-taskTitle{display:block;width:100%;padding:10px 11px;white-space:normal}
      .at9-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:5px;font-weight:500;overflow-wrap:anywhere;line-height:1.6}
      .at9-taskTitle .ico{width:14px;height:14px;color:var(--at9-dim)}
      .at9-task.selected .ico{transform:rotate(90deg)}
      .at9-taskBody{padding:8px 11px 10px;border-top:1px solid var(--at9-border)}
      .at9-progress progress{width:100%;display:block;margin:8px 0;height:5px;accent-color:var(--at9-sea)}
      .at9-step{padding:7px 0;font-size:12px}
      .at9-step .at9-small{font-size:12px;overflow-wrap:anywhere;margin:3px 0}
      .at9-dot{display:block;width:7px;height:7px;border-radius:50%;background:var(--at9-border)}
      .at9-dot.done{background:var(--at9-sea)}.at9-dot.running{background:#5a97d1}.at9-dot.failed{background:var(--at9-warn)}
      .at9 .at10-new{color:var(--at9-sea);background:var(--at9-pale)}
      .at9-side .at10-new{color:white;background:light-dark(#147a66,#148775)}
      .at10-tabs,.at10-actions,.at10-taskFoot,.at10-summaryRow{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:10px}
      .at10-tabs{background:var(--at9-wash);border-radius:10px;padding:3px}
      .at10-tabs button.at9-link{flex:1;color:var(--at9-dim);text-align:center;padding:5px 3px;white-space:nowrap}
      .at10-tabs button.active{color:var(--at9-sea);background:light-dark(white,#343a39);box-shadow:0 1px 3px #0001;cursor:default}
      .at10-task .at10-taskFoot{margin:0;padding:0 8px 7px;align-items:flex-start}
      .at10-taskFoot:empty{display:none}.at10-taskFoot .at10-archive{margin-left:auto}
      .at10-receipt{font-size:12px;flex:1;min-width:0;padding:2px 3px}
      .at10-receipt summary{cursor:pointer;color:var(--at9-sea)}
      .at10-receipt .at9-plain,.at10-output .at9-plain,.at10-review .at9-plain{margin:6px 0;max-height:34dvh;overflow:auto}
      .at10-output .at9-plain{border-left:2px solid var(--at9-sea);padding-inline-start:10px;line-height:1.75}
      .at10-review{margin:10px 0;background:var(--at9-pale);padding:10px;border-radius:8px}
      .at10-compose select,.at10-compose input[type=text]{display:block;margin:6px 0 10px;border:1px solid var(--at9-border);background:light-dark(#fff,#242826);font:inherit;color:inherit;width:100%;border-radius:8px;padding:8px 9px;min-width:0}
      .at10-compose>.at9-subtle{margin-bottom:9px}.at10-window .at9-step+.at9-step{border-top:1px solid var(--at9-border)}
      .at10-summaryRow{justify-content:space-between;margin-bottom:6px}.at10-actions .at10-stop{color:var(--at9-warn)}
      .at10-files .at9-link{width:100%;justify-content:flex-start;white-space:nowrap}.at10-files .at9-link .at9-ell{flex:1}
      .at10-more{margin:0 0 10px}.at10-more summary{cursor:pointer;color:var(--at9-sea);font-size:12px}
      .at10-more .at10-remove{max-width:100%;overflow-wrap:anywhere}.at10-compose input[hidden]{display:none}
      .at10-space .at9-sideFoot{justify-content:space-between}
      .at12-choice{margin:8px 0 11px}
      .at12-choice label{display:inline-flex;align-items:center;gap:6px}
      .at12-source,.at13-planBox,.at13-list{margin:12px 0;min-width:0;overflow-wrap:anywhere}
      .at12-source{padding-block:10px;border-block:1px solid var(--at9-border)}
      .at12-source .at9-row,.at13-item>.at9-row,.at13-controls{flex-wrap:wrap;justify-content:space-between}
      .at12-source .at9-subtle,.at13-planBox>.at9-subtle{margin-top:4px}
      .at12-source summary,.at13-help summary{cursor:pointer}
      .at12-source .at12-checks,.at12-source .at12-file,.at13-item,.at13-record{padding:9px 0;border-top:1px solid var(--at9-border);font-size:12.5px}
      .at12-source .at12-checks,.at12-source .at12-file:first-child,.at13-item{margin-top:9px}
      .at12-file .at9-role{display:inline-block;margin-inline-end:6px}
      .at12-source .at12-diff{display:block;max-height:38dvh;overflow:auto;margin:8px 0 0;padding:9px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--at9-wash);border-radius:7px;font:12px/1.6 ui-monospace,Consolas,monospace;tab-size:2}
      .at13-sent{color:var(--at9-sea)}
      .at13-item .at13-remove{color:var(--at9-warn)}
      .at12-source .at12-note{margin:9px 0;font-size:12px}
      .at12-source .at12-note textarea{margin-bottom:0}
      .at17-options,.at17-results{display:grid;gap:8px;padding:12px;margin:9px 0;border:1px solid var(--at9-border);border-radius:10px;background:var(--at9-wash);font-size:13px}
      .at17-record,.at17-results>*{min-width:0;overflow-wrap:anywhere}
      .at17-results code{display:block;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;padding:3px 0}
      .at17-step{border-inline-start:2px solid var(--at9-border);padding-inline-start:10px;margin:8px 0}
      .at17-results .at17-ok{color:var(--at9-sea);font-weight:550}
      .at17-record summary{line-height:1.65}.at17-options label,.at17-results label{font-weight:500;display:flex;gap:7px;align-items:center}
      .at13-person{padding-block:6px}
      .at13-controls{gap:6px;margin-top:9px}
      .at13-controls .at9-action{flex:1;padding:6px;font-size:12px;white-space:normal;text-align:center}
      .at13-controls .at9-action[aria-expanded=true]{background:var(--at9-pale);color:var(--at9-sea);border-color:transparent}
      .at13-item .at9-row:first-child{margin-bottom:7px}
      .at13-planBox .at10-review{margin:8px 0}
      .at13-planBox .at9-subtle,.at13-help{font-size:12px}
      .at13-planBox .at9-plain{max-height:none}
      .at13-planBox .at13-result{margin-top:12px;font-weight:550}
      .at13-list .at13-record>.at9-row{flex-wrap:wrap;gap:4px 8px}
      .at13-record .at9-link{max-width:100%;padding-inline:0}
      .at13-list .at13-record strong,.at13-record .at9-link{display:block;font-weight:500;margin-top:3px;white-space:normal;overflow-wrap:anywhere}
      .at13-help{margin:8px 0;color:var(--at9-dim)}
      .at13-help code{display:block;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:5px}
      .at14-board{--node-bg:light-dark(#fff,#252b2b);--flow-edge:light-dark(#9aaead,#829391);--flow-blue:light-dark(#2665aa,#97c4fd);--flow-hold:light-dark(#985a10,#f5c27f);min-width:0}
      .at14-board h3{flex-wrap:wrap}.at14-board h3 .ico,.at14-title .ico{color:var(--at9-sea)}
      .at14-board h3 .at9-count{margin-inline-start:auto;font-variant-numeric:tabular-nums}
      .at14-board progress{appearance:none;border:0;border-radius:3px;background:var(--at9-wash);overflow:hidden}
      .at14-board progress::-webkit-progress-bar{background:transparent}
      .at14-board progress::-webkit-progress-value{background:var(--at9-sea);border-radius:3px}
      .at14-board progress::-moz-progress-bar{background:var(--at9-sea)}
      .at14-caption,.at14-title,.at14-actions,.at14-route,.at14-by,.at14-calls>li>.at9-row{display:flex;align-items:center;flex-wrap:wrap;gap:5px 8px;min-width:0}
      .at14-caption{margin:5px 0 7px;justify-content:space-between}
      .at14-caption .at9-link{padding:1px;font-size:11.5px}
      .at14-graph{max-height:clamp(206px,42dvh,480px);overflow:auto;overscroll-behavior:contain;border-radius:10px;border:1px solid var(--at9-border);background:radial-gradient(var(--at9-border) .7px,transparent .85px) center/13px 13px,light-dark(#f7f9f9,#ffffff03)}
      .at14-map{position:relative;isolation:isolate;width:100%}
      .at14-lines{position:absolute;inset:0;pointer-events:none;width:100%;height:100%;fill:none;stroke:var(--flow-edge);stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
      .at14-edge.active{stroke:var(--at9-sea);stroke-width:2}
      .at9 .at14-node{display:flex;flex-direction:column;justify-content:center;align-items:stretch;gap:3px;position:absolute;border:1px solid var(--at9-border);background:var(--node-bg);border-radius:9px;box-shadow:0 1px 2px #001d1610;padding:6px 9px;color:inherit;text-align:start;cursor:pointer;font:inherit;line-height:1.4;min-width:0}
      .at9 .at14-node:hover,.at14-node.related{border-color:color-mix(in srgb,var(--at9-sea) 54%,transparent)}
      .at9 .at14-node[aria-expanded=true]{border-color:var(--at9-sea);background:var(--at9-pale);box-shadow:0 0 0 2px color-mix(in srgb,var(--at9-sea) 16%,transparent)}
      .at14-node:focus-visible,.at14-board summary:focus-visible,.at14-board select:focus-visible,.at14-graph:focus-visible{outline:2px solid var(--at9-sea);outline-offset:2px}
      .at14-node .at9-row{gap:4px}.at14-node b{font-size:12.5px;font-weight:600}.at14-node .at14-todo{font-size:11.5px;color:var(--at9-dim)}
      .at14-status{display:inline-flex;gap:4px;align-items:center;font-size:11px;color:var(--at9-dim);white-space:nowrap}
      .at14-status:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
      .at14-status.done{color:var(--at9-sea)}.at14-status.running{color:var(--flow-blue)}
      .at14-status.hold,.at14-status.stopping{color:var(--flow-hold)}
      .at14-status:is(.stopped,.failed,.invalid,.blocked),.at9 .at14-stop{color:var(--at9-warn)}
      .at14-inspector{padding:10px 11px 4px;margin:8px 0;border:1px solid var(--at9-border);border-radius:10px;font-size:12.5px}
      .at14-title strong{font-size:13px;flex:1;min-width:45px}.at14-title .at9-icon{width:23px;height:23px}
      .at14-actions{gap:6px;margin:8px 0}.at14-actions .at9-action{font-size:12px;padding:5px 8px}
      .at14-actions .ico{width:13px;height:13px}.at14-inspector .at9-form{margin:8px 0}
      .at14-inspector .at9-form select{max-width:100%}
      .at14-route{margin:4px 0;gap:3px 6px}.at14-route .at9-link{padding:1px 3px;overflow-wrap:anywhere;white-space:normal}
      .at14-inspector .at9-plain,.at14-dialogs .at9-plain,.at14-record{max-height:30dvh;overflow:auto;line-height:1.7;margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere}
      .at14-stats{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 10px;margin:8px 0;font-size:12px}
      .at14-stats dt{color:var(--at9-dim)}.at14-stats dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
      .at14-fold{font-size:12px;margin-top:6px;min-width:0;border-top:1px solid var(--at9-border)}
      .at14-fold>summary,.at14-thread>summary{cursor:pointer;line-height:1.6;padding:7px 0;font-weight:550}
      .at14-fold .at9-count{margin-inline-start:6px}.at14-fold[open]{padding-bottom:5px}
      .at14-fold .at14-fold{margin:2px 0 0 6px;padding-inline-start:5px}
      .at14-calls,.at14-letters{list-style:none;margin:0;padding:0;max-height:34dvh;overflow:auto}
      .at14-calls li{padding:5px 0;border-top:1px solid var(--at9-border);overflow-wrap:anywhere}
      .at14-calls code,.at14-letters code{font:12px/1.6 ui-monospace,monospace;white-space:pre-wrap}
      .at14-calls time,.at14-by time{font-size:11px;color:var(--at9-dim);font-variant-numeric:tabular-nums}
      .at14-calls .at9-error{margin:0}.at14-thread{margin:5px 0;padding:0 10px;border-radius:8px;background:var(--at9-wash)}
      .at14-thread>summary{font-size:12px}.at14-letters li{margin:3px 0 10px;border-inline-start:2px solid var(--at9-border);padding-inline-start:8px}
      .at14-letters li.support{border-color:light-dark(#c68229,#e6b275)}.at14-letters li.answer{border-color:var(--at9-sea)}
      .at14-by{font-size:11.5px}.at14-by strong{font-weight:550}.at14-by .at9-role{color:var(--at9-sea)}
      .at14-letters .at9-plain{font-size:12.5px;margin:3px 0;max-height:none}
      .at14-calls li:first-child{border-top:0}
      @container at-native (max-width:320px){.at9 .at14-node{padding-inline:6px}.at14-inspector{padding-inline:8px}.at14-inspector .at9-form{padding:8px}.at14-actions .at9-action{padding:5px 6px}}
      .at10-space button.at9-link:disabled{opacity:.5;cursor:default}
      @container at-native (max-height:380px){.at9-sideTop,.at9-sideFoot{padding-block:7px}.at10-tabs{margin-top:4px}}
      @container at-native (max-width:295px){.at9-sideTop,.at9-sideFoot,.at9-scroll{padding-inline:10px}.at9-person{gap:7px}.at9-person .at9-role{max-width:54%}}
      @media(max-width:650px){.at9-speech{gap:8px}.at9-prompt{max-width:93%}}
      .at-native-room{width:min(1420px,96vw);height:min(880px,94dvh);padding:0;border-radius:18px;border:1px solid #8884;color:CanvasText;background:Canvas;margin:auto;overflow:hidden;box-shadow:0 12px 70px #0002}
      .at-native-room::backdrop{background:#12233855;backdrop-filter:blur(3px)}
    `
    const changes=new EventTarget()
    // Keep workspace management reachable inside the plugin, without extra navigation rows.
    function installTeamRoutes(ctx){
      const open=id=>ctx.uiWorkspace.openSession(id)
      const openWorkspace=id=>ctx.uiWorkspace.openWorkspace(id)
      const inflight=new Map()
      const enterNative=async(id,guard=()=>true)=>{
        let request=inflight.get(id)
        if(!request){
          request=api('openTeam',{id}).finally(()=>inflight.delete(id))
          inflight.set(id,request)
        }
        const {sessionId}=await request
        if(!sessionId)throw Error('没有找到这个团队的原生会话。')
        if(guard()){
          changes.dispatchEvent(new CustomEvent('entered',{detail:{session:sessionId}}))
          open(sessionId)
        }
      }
      ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:panel,locale:ns},
        ({renderFactorySlot}={})=>h(Panel,{open,openWorkspace,enterNative,renderFactorySlot})))
      const workspacePanel=panel+'-workspaces'
      ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:workspacePanel,locale:ns},
        ({renderFactorySlot}={})=>h(Panel,{open,openWorkspace,enterNative,renderFactorySlot,initialView:'team'})))

    }
    const mentionCommand='agentteams-mention',sideId='local-agent-teams.session',sideKind='agentteams'
    let MarkdownText
    try{MarkdownText=require('@deepseek-ai/dsh-client-ui-primitives/client').MarkdownText}catch{/* Older clients show plain text. */}
    const markdownLabels={code:{copyLabel:'复制',copiedLabel:'已复制',toolbarLabels:{codeLabel:'代码',wrapLabel:'自动换行',unwrapLabel:'取消换行'}},footnotes:'脚注'}
    const parseObject=text=>{
      try{
        const value=JSON.parse(text)
        return value&&typeof value==='object'&&!Array.isArray(value)?value:null
      }catch{return null}
    }
    const isWorkspace=info=>!!(info?.bindingId&&info.workspaceId&&['team','assistant','task'].includes(info.kind))
    const teamRoot=info=>!!info?.team&&(info.isTeamRoot===true||isWorkspace(info))
    const mayPost=info=>teamRoot(info)&&info.canPost===true&&info.kind!=='assistant'&&!info.archived&&!info.denied
    const routeLabel=info=>info?.kind==='assistant'?
      [info.speaker?.name||info.assistantName,(info.speaker?.id||info.assistantId||info.leader)===info.leader?'负责人私聊':'私聊助手'].filter(Boolean).join(' · '):
      ({team:'团队会话',task:'任务窗口'})[info?.kind]
    const directoryName=info=>info.workspaceName||(info.workspace||'').split(/[\\/]/).filter(Boolean).pop()||'工作区'
    const archiveVersion=t=>t?.windowRevision??t?.revision
    const windowStamp=data=>{
      const t=data?.currentTask,d=data?.detail
      if(data?.kind!=='task'||!t?.thread||!t.run||data.thread!==t.thread)return null
      return {thread:t.thread,run:t.run,windowRevision:archiveVersion(t),revision:d?.collab?.revision??t.projectRevision,round:d?.collab?.round??t.round}
    }
    const taskState=t=>t.archived?'已归档':t.queued?'排队中'+(t.position?' · 第 '+t.position+' 位':''):t.paused?'已暂停':
      t.status==='done'&&t.validation?.current?({running:'验证中',pending:'待验证',failed:'验证失败',review:'待核对',cancelled:'验证取消',interrupted:'验证中断',passed:'验证通过'}[t.validation.state]||'已完成'):statusName(t.status)
    const canFollow=data=>mayPost(data)&&!!windowStamp(data)&&data.currentTask.status!=='recovering'&&
      !data.detail?.waiting?.slot?.startsWith('final')&&data.detail?.phase!=='review'
    const taskMember=(data,a)=>{
      if(!a.enabled||data?.kind!=='task')return !!a.enabled
      if(!canFollow(data))return false
      const d=data.detail
      if(!currentRun(data.currentTask.status)||!d)return true
      const assignments=d.stages?.filter(s=>s.phase==='执行任务'&&!s.archived)||[]
      if(!d.collab?.enabled){
        const target=d.target||data.projects?.find(p=>p.run===data.currentTask.run)?.member
        return !target||target===a.id
      }
      if(a.id===data.leader||a.isLeader||!assignments.length)return true
      return assignments.some(s=>s.agent===a.id&&s.claimed!==false&&!['stopping','stopped'].includes(s.state))&&
        !assignments.some(s=>s.after?.includes(a.name)&&s.state!=='pending')
    }
    const fire=(type,detail)=>changes.dispatchEvent(new CustomEvent(type,{detail}))
    const statusName=status=>states[status]||({idle:'空闲',pending:'待开始',failed:'未完成',paused:'已暂停'}[status])||'待核对'
    const dutyOf=a=>a?.isLeader?'负责人':a?.duty||a?.role||'执行成员'
    const threadKind=p=>({mention:'点名',delegate:'负责人委派',work:'协作执行'}[p.kind]||'项目')
    // The durable command only identifies the request. Never render data for
    // a different session, team, thread, run or participant as its reply.
    function commandRecord(sid,data,receipt){
      if(!receipt?.thread||!receipt.run||!receipt.target||data?.sessionId!==sid||receipt.team!==data.team)return null
      const project=data.projects?.find(p=>p.thread===receipt.thread&&p.run===receipt.run&&p.kind==='mention'&&p.member===receipt.target)
      if(!project)return null
      const messages=(data.messages||[]).filter(m=>m.run===project.run&&m.thread===project.thread)
      const member=data.members.find(a=>a.id===project.member)
      const user=messages.find(m=>m.kind==='user')
      const reply=messages.findLast(m=>m.kind==='reply'&&m.agentId===project.member)
      const notice=messages.findLast(m=>m.kind==='notice')
      return {project,member,user,reply,notice}
    }
    // DSH owns the editor, uploads, permissions, sending and gallery. Each
    // inline editor reference points at an attachment ID in that same draft.
    // Only a human-readable ordinal enters the transcript or model request.
    const imageSource='agentteams-image'
    const isPicture=o=>o.source===imageSource
    const imageLabel=n=>'【附图'+n+'】'
    function findPicture(text,from){
      const re=/【附图([1-9]\d{0,2})】/g
      re.lastIndex=from
      const hit=re.exec(text)
      if(hit)return {id:imageSource,start:hit.index,end:re.lastIndex,data:{index:Number(hit[1])}}
    }
    function imageSpan(field,id){
      const state=field.state.getSnapshot(),p=field.projection
      const at=state.occurrences.find(o=>isPicture(o)&&o.ref===id)
      if(!at||!p||p.clipboardText!==state.draft)return
      const prior=[...state.occurrences,...p.quotes].filter(o=>o.offset<at.offset)
      const cmd=p.command?.token.trimEnd().length||1
      const start=at.offset-(cmd-1)-prior.reduce((n,o)=>n+o.length-1,0)
      if(p.detectText[start]!=='\uFFFC')return
      return {start,end:start+1,draftRev:state.draftRev}
    }
    function movePicture(field,item){
      // The native caret is retained when clicking an inline control. Remove
      // only the atomic chip, never the surrounding text, quotes or command.
      const range=imageSpan(field,item.ref),cursor=field.caretSpan().end
      if(!range||!field.canInsertReferences()||cursor===range.start||cursor===range.end)return
      if(!field.insertText('',range))return
      const pos=cursor>range.end?cursor-1:cursor
      const span={start:pos,end:pos,draftRev:field.state.getSnapshot().draftRev}
      if(!field.insertReference(item,span))field.addReferences([item])
      field.focus()
    }
    // Command submissions use the clipboard projection instead of the ordinary
    // reference codec. Resolve positions against the current attachment order.
    function pictureCommand(text,state,images){
      const chips=state.occurrences.filter(isPicture)
      if(!chips.length)return text
      const base=state.draft.indexOf(text,state.claim?.token.trimEnd().length||0)
      if(base<0)throw Error('图文内容有变动，请检查后再发送。')
      for(const o of [...chips].reverse()){
        const index=images.findIndex(i=>i.id===o.ref),at=o.offset-base
        if(index<0||at<0||text.slice(at,at+o.length)!==o.clipboardText)
          throw Error('草稿图片已失效，请移除后重新粘贴。')
        text=text.slice(0,at)+imageLabel(index+1)+text.slice(at+o.length)
      }
      return text
    }
    const inlineCSS=`
      [data-composer-chip="agentteams-image"]:has(.ati-draft){display:inline-block;vertical-align:middle;max-width:100%;line-height:1;margin:5px 2px;white-space:normal}
      [data-composer-chip="agentteams-image"]:has(.ati-draft)>:not(.ati-draft){display:none!important}
      .ati-draft{display:inline-flex;max-width:100%;position:relative;vertical-align:middle;border-radius:10px;overflow:hidden;background:color-mix(in srgb,currentColor 6%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);user-select:none}
      .ati-draft img{display:block;max-width:min(224px,50vw);max-height:144px;object-fit:contain;border-radius:9px}
      .ati-draft button{font:12px/1.3 system-ui;display:flex;align-items:center;justify-content:center;cursor:pointer;border:0;padding:0;background:none;color:inherit}
      .ati-draft button.ati-action{position:absolute;z-index:1;color:#fff;background:#15202cdb;border-radius:6px;padding:4px 7px;opacity:0;box-shadow:0 1px 4px #15202c26}
      .ati-draft:is(:hover,:focus-within) .ati-action,.ati-draft.ati-gone .ati-action{opacity:1}
      .ati-draft button.ati-action:hover{background:#147361}
      .ati-draft button.ati-move{bottom:5px;right:5px}
      .ati-draft button.ati-remove{font:17px/1 system-ui;right:5px;top:5px;width:23px;height:23px;border-radius:50%}
      .ati-gone{padding:10px 34px 10px 10px;font:12px/1.4 system-ui;color:#ba5c26}
      .ati-draft:has(.ati-move){min-width:94px;min-height:56px;justify-content:center}
      @media(hover:none){.ati-draft button.ati-action{opacity:1}}
      [data-composer-card] [data-ati-hidden],[data-message-attachments]:has(.ati-homed):not(:has(.ati-gallery:not(.ati-homed),[title])){display:none!important}
      .ati-homed,.ati-target:has(.ati-rendered)>.ati-fallback{display:none!important}
      .ati-gallery:not(.ati-homed){display:contents}
      .ati-rendered{display:inline-block;max-width:100%;vertical-align:middle;margin:5px 1px;line-height:normal;white-space:normal}
      .ati-rendered img{max-width:100%;height:auto}
      .ati-rendered button{max-width:100%}
    `
    function installPictures(ctx){
      const conversation=ctx.get?.('conversation')
      if(!ctx.uiConversation?.userText||!conversation?.resolveDraftAttachments||!conversation.releaseDraftAttachment)return
      const {createPortal}=require('react-dom')
      const {useLayoutEffect}=React
      if(!createPortal||!useLayoutEffect)return
      const drafts=new Map()
      const imagesOf=field=>conversation.resolveDraftAttachments(field.state.getSnapshot().attachmentIds).filter(a=>a.kind==='image')
      const number=id=>{
        const field=drafts.get(id)
        if(!field||!field.state.getSnapshot().occurrences.some(o=>isPicture(o)&&o.ref===id))return 0
        return imagesOf(field).findIndex(a=>a.id===id)+1
      }
      ctx.effect(()=>{
        const css=document.createElement('style')
        css.textContent=inlineCSS
        document.head.append(css)
        return ()=>{css.remove();drafts.clear()}
      },'teams.inlineImageStyles')
      ctx.effect(()=>ctx.inputTriggers.registerSource({
        trigger:'@',name:imageSource,showGroupTitle:false,async candidates(){return []},onPick(){},
        codec:{
          clipboardText:id=>imageLabel(number(id)||1),
          async serialize(id){
            const n=number(id)
            if(!n)throw Error('草稿图片已失效，请删除后重新粘贴。')
            return imageLabel(n)
          }
        }
      }),'teams.inlineImages')
      ctx.uiConversation.userText.register({id:imageSource,order:10,match:findPicture})
      ctx.slots.inject('conversation.user.text.node',()=>ctx.slots.register({
        name:'conversation.user.text.node',key:imageSource
      },({node,raw})=>h('span',{className:'ati-target','data-ati-index':node.data.index},
        h('span',{className:'ati-fallback'},raw))))
      // Match only siblings in the same user message. DSH passes a single
      // authorized image to each gallery slot. Unmarked messages keep the
      // original factory, compact layout and any separate file cards.
      function Gallery({images,loadImage,align,compact,thumbnail,renderFactorySlot}){
        const here=useRef(null),[target,setTarget]=useState(null)
        useLayoutEffect(()=>{
          const row=here.current?.closest('[data-message-attachments]')
          const stack=row?.parentElement
          if(!stack)return
          const update=()=>{
            const index=[...row.querySelectorAll('.ati-gallery')].indexOf(here.current)+1
            const next=index&&stack.querySelector('[data-message-bubble] .ati-target[data-ati-index="'+index+'"]')
            setTarget(next||null)
          }
          update()
          const observer=new MutationObserver(update)
          observer.observe(stack,{childList:true,subtree:true,attributeFilter:['data-ati-index']})
          return ()=>observer.disconnect()
        },[])
        const gallery=renderFactorySlot('conversation.images.content',{images,loadImage,align,compact:target?false:compact,thumbnail})
        return h('span',{ref:here,className:'ati-gallery'+(target?' ati-homed':'')},
          target?createPortal(h('span',{className:'ati-rendered'},gallery),target):gallery)
      }
      ctx.slots.inject('conversation.chat.user.images',()=>ctx.slots.register({
        name:'conversation.chat.user.images',priority:50
      },Gallery))
      function Pictures({sid,input}){
        const last=useRef(null),[shown,show]=useState([])
        const binding=ctx.sessions.binding(sid)
        const field=binding&&conversation.input.for(binding.ctx)
        const pending=input.attachmentIds,locked=!['plain','claimed'].includes(input.phase)
        useLayoutEffect(()=>{
          if(!field?.editor?.getRootElement||!field.projection||!field.caretSpan||!field.insertReference||!field.insertText||!pending)return
          const root=field.editor.getRootElement(),card=root?.closest('[data-composer-card]')
          if(!card)return
          const current=field.state.getSnapshot()
          if(current.draftRev!==input.draftRev||current.attachmentIds!==pending)return
          const refs=current.occurrences.filter(isPicture)
          const images=imagesOf(field)
          const prev=last.current?.field===field?last.current:null
          const owned=refs.map(o=>o.ref)
          const next=images.map(a=>a.id)
          if(!locked){
            last.current={field,ids:next,owned}
            // Deleting a chip must never leave a hidden image in a submission.
            for(const id of prev?.owned||[]){
              if(!owned.includes(id)&&next.includes(id)&&field.removeAttachment(id))conversation.releaseDraftAttachment(id)
            }
            const fresh=images.flatMap((a,i)=>owned.includes(a.id)||prev?.ids.includes(a.id)?[]:
              [{source:imageSource,ref:a.id,label:'附图'+(i+1),clipboardText:imageLabel(i+1)}])
            if(fresh.length&&(!current.claim||current.claim.name.startsWith('agentteams-'))&&field.addReferences(fresh))return
          }
          if(!refs.length){
            show(old=>old.length?[]:old)
            return
          }
          const render=()=>{
            const chips=[...root.querySelectorAll('[data-composer-chip="'+imageSource+'"]')]
            const list=refs.flatMap((o,i)=>{
              if(!chips[i])return []
              const image=images.find(a=>a.id===o.ref)
              const button=image&&[...card.querySelectorAll('[role="group"] button img')].find(el=>el.src===image.previewUrl)?.closest('button')
              return [{o,field,chip:chips[i],image,button,busy:button?.getAttribute('aria-busy')}]
            })
            show(old=>old.length===list.length&&list.every((a,i)=>a.chip===old[i].chip&&a.image===old[i].image&&
              a.button===old[i].button&&a.busy===old[i].busy&&a.o.ref===old[i].o.ref&&a.field===old[i].field)?old:list)
          }
          for(const a of images)drafts.set(a.id,field)
          render()
          const observer=new MutationObserver(render)
          observer.observe(card,{childList:true,subtree:true,attributeFilter:['aria-busy','src']})
          return ()=>{
            observer.disconnect()
            for(const a of images)if(drafts.get(a.id)===field)drafts.delete(a.id)
          }
        },[field,pending,input.draftRev,input.phase])
        useLayoutEffect(()=>{
          const hidden=new Set()
          const hide=el=>{el.setAttribute('data-ati-hidden','');hidden.add(el)}
          for(const {button,chip} of shown){
            if(!chip.isConnected||!button?.isConnected||!button.title||button.getAttribute('aria-busy')==='true')continue
            const rail=button.closest('[role="group"]')
            const item=rail&&[...rail.children].find(el=>el.contains(button))
            if(!item)continue
            hide(item)
            const holder=rail.parentElement?.parentElement
            if(holder&&holder.closest('[data-composer-card]')&&!holder.contains(chip)&&[...rail.children].every(el=>hidden.has(el)))hide(holder)
          }
          return ()=>{for(const el of hidden)el.removeAttribute('data-ati-hidden')}
        },[shown,input.phase,pending])
        return shown.map(({o,chip,field:owner,image,button})=>{
          if(field!==owner)return null
          const remove=()=>{
            const range=imageSpan(field,o.ref)
            if(!locked&&range&&field.insertText('',range))field.focus()
          }
          const action=(label,kind,click,content)=>h('button',{type:'button',className:'ati-action ati-'+kind,disabled:locked,
            title:label,'aria-label':label,onClick:e=>{e.stopPropagation();click()}},content)
          const preview=()=>field.editor.getRootElement()?.closest('[data-composer-card]')
          return createPortal(h('span',{className:'ati-draft'+(image?'':' ati-gone'),contentEditable:false,
            onMouseDown:e=>e.preventDefault(),onClick:e=>e.stopPropagation()},
            image?h('button',{type:'button',title:'查看原图',onClick:()=>{
              if(button?.isConnected)button.click()
              else [...preview()?.querySelectorAll('button img')||[]].find(el=>el.src===image.previewUrl)?.closest('button')?.click()
            }},h('img',{src:image.previewUrl,alt:image.file.name||'截图',draggable:false})):
            '图片已失效，请重新粘贴',
            image&&action('先点正文选位置，再将此图移至光标','move',()=>movePicture(field,o),'移至光标'),
            action('移除图片','remove',remove,'×')),chip,o.ref)
        })
      }
      ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({
        name:'conversation.input.dock',id:'local-inline-images',order:-25,inject:sid=>({sid})
      },Pictures))
    }
    function installNative(ctx){
      const cache=new Map(),pending=new Map(),streams=new Map(),intents=new Map()
      // Native Chat intentionally ignores command-only activity. Contribute a
      // separate activity signal for our receipts, without a synthetic turn.
      const activity='local-team-receipts'
      if(ctx.uiConversation?.events?.register&&ctx.uiConversation?.views?.register){
        ctx.uiConversation.events.register({kind:activity,target:activity,
          match:e=>e.type==='command/run'&&e.data.name===mentionCommand?{role:'start',id:String(e.data.commandId)}:null,
          start:()=>true,update:()=>true,
          buildViewNode:c=>({key:c.key,id:c.id,kind:activity,target:activity,data:true})})
        ctx.uiConversation.views.register({target:activity,isActive:v=>v===true,create:()=>{
          let shown=false
          return {empty:false,replace:({nodes})=>shown=nodes.length>0,apply:({upserts})=>shown=shown||upserts.length>0}
        }})
      }
      let right=null,disposed=false,generation=0
      // The transcript is virtualized. Keep one scoped sheet while any team
      // surface is mounted, instead of copying it into every command record.
      let stylesheet,users=0
      function useStyles(visible=true){
        const effect=React.useInsertionEffect||useEffect
        effect(()=>{
          if(!visible)return
          if(!stylesheet){
            stylesheet=document.createElement('style')
            stylesheet.textContent=nativeStyle
            document.head.append(stylesheet)
          }
          users++
          return ()=>{if(--users===0){stylesheet.remove();stylesheet=null}}
        },[visible])
      }
      const read=async session=>{
        const current=cache.get(session)
        if(current&&current.expires>Date.now())return current.data
        if(pending.has(session))return pending.get(session)
        const token=generation
        const promise=api('identity',{session}).then(data=>{
          if(!disposed&&token===generation){
            if(cache.size>=48)cache.delete(cache.keys().next().value)
            cache.set(session,{data,expires:Date.now()+(data.speaker?15000:1800)})
          }
          return data
        }).finally(()=>{if(pending.get(session)===promise)pending.delete(session)})
        pending.set(session,promise)
        return promise
      }
      // A single snapshot and poller serves every command card, the dock and
      // the right pane. No per-message requests or subscriptions on plain chats.
      const streamFor=sid=>{
        if(!streams.has(sid))streams.set(sid,{sid,listeners:new Set(),view:{sid},timer:0,last:0})
        return streams.get(sid)
      }
      const refresh=async(sid,force=false)=>{
        const st=streams.get(sid)
        if(!st||disposed||!st.listeners.size)return
        if(st.loading){if(force)st.again=true;return}
        clearTimeout(st.timer)
        if(document.hidden&&!force)return
        st.loading=true
        try{
          const data=await api('sessionInfo',{session:sid})
          if(data.sessionId!==sid||!Array.isArray(data.members)||!Array.isArray(data.projects))throw Error('团队会话绑定已变更。')
          if(isWorkspace(data)&&data.kind==='task'){
            const t=data.currentTask
            if(!t?.thread||data.thread!==t.thread||t.session&&t.session!==sid)throw Error('找不到与当前窗口匹配的任务。')
            const d=await api('detail',{session:sid,id:t.thread})
            if(d.id!==t.thread||d.owner!==data.team||!d.window||d.window.thread!==t.thread||
              d.window.session&&d.window.session!==sid||d.window.bindingId!==data.bindingId||d.window.run!==d.run)
              throw Error('任务窗口已变更，请重新打开。')
            Object.assign(data,{detail:d,currentTask:d.window,run:d.run,revision:archiveVersion(d.window),archived:d.window.archived})
          }
          st.view={sid,data}
        }catch(e){st.view={sid,error:e.message||'无法读取团队会话。'}}
        finally{
          st.loading=false
          if(!disposed&&streams.get(sid)===st&&st.listeners.size){
            st.last=Date.now()
            for(const notify of st.listeners)notify(st.view)
            const current=st.view.data
            const active=current?.projects.some(p=>currentRun(p.status))||current?.tasks?.some(t=>!t.archived&&(currentRun(t.status)||t.queued))||
              currentRun(current?.currentTask?.status)||current?.currentTask?.validation?.state==='running'||current?.tasks?.some(t=>t.validation?.state==='running')
            const delay=st.again?0:st.view.error?7500:active?1200:st.warm>Date.now()?1600:20000
            st.again=false
            st.timer=setTimeout(()=>refresh(sid),delay)
          }
        }
      }
      function useRoom(sid){
        const [view,setView]=useState(null)
        useEffect(()=>{
          if(!sid)return
          const st=streamFor(sid)
          st.listeners.add(setView);setView(st.view)
          if(!st.last||Date.now()-st.last>3000)refresh(sid)
          return ()=>{
            st.listeners.delete(setView)
            if(!st.listeners.size){clearTimeout(st.timer);streams.delete(sid)}
          }
        },[sid])
        return view?.sid===sid?view:{sid}
      }
      const invalidate=()=>{
        generation++;cache.clear();pending.clear()
        for(const sid of streams.keys())refresh(sid,true)
      }
      ctx.effect(()=>{
        const visible=()=>{if(!document.hidden)for(const sid of streams.keys())refresh(sid)}
        changes.addEventListener('profiles',invalidate)
        changes.addEventListener('entered',invalidate)
        document.addEventListener('visibilitychange',visible)
        return ()=>{
          disposed=true
          changes.removeEventListener('profiles',invalidate)
          changes.removeEventListener('entered',invalidate)
          document.removeEventListener('visibilitychange',visible)
          for(const st of streams.values())clearTimeout(st.timer)
          cache.clear();streams.clear();pending.clear();intents.clear()
        }
      },'teams.sessionCache')
      const facade=sid=>{
        const binding=ctx.sessions.binding(sid)
        return binding&&ctx.conversation.input.for(binding.ctx)
      }
      const latest=sid=>streams.get(sid)?.view.data||cache.get(sid)?.data
      const claim=(session,team,member)=>{
        // Freeze the target and revisions when the chip is chosen, before the
        // user starts composing. Never retarget a draft to another round.
        const frozen=windowStamp(latest(session))
        let retry
        return {
          name:'agentteams-'+member.id,token:'@'+member.name+' ',hint:'直接交给 '+member.name,attachments:true,
          async submit(args,actx,attachments=[]){
            const state=facade(session)?.state.getSnapshot()
            let text=args.trim()
            if(state?.occurrences?.some(isPicture)){
              const images=ctx.conversation.resolveDraftAttachments(state.attachmentIds).filter(a=>a.kind==='image')
              text=pictureCommand(text,state,images)
            }
            if(!text)throw Error('请填写要交给 '+member.name+' 的消息。')
            if(text.length>16000)throw Error('消息最多 16000 字。')
            const pictures=attachments.filter(a=>a.type==='image')
            if(attachments.some(a=>!['image','file'].includes(a.type))||attachments.length-pictures.length>1||
              pictures.length>8||pictures.reduce((n,a)=>n+(a.data?.length||0),0)>8388624)
              throw Error('点名每次最多可附 8 张图片（共 6 MB）和一个文件。')
            const binding=ctx.sessions.binding(session)
            if(!binding||binding.ctx!==actx)throw Error('原会话已切换，请重新点名。')
            if(state?.occurrences?.some(o=>!isPicture(o)))throw Error('点名消息不转发原会话引用，请改为附加原文件。')
            const identity=await read(session)
            const live=latest(session)
            if(identity.kind==='task'){
              if(!frozen||JSON.stringify(windowStamp(live))!==JSON.stringify(frozen)||!canFollow(live))
                throw Error('任务或分工已更新，请核对后重新点名。')
              const actor=live.members?.find(a=>a.id===member.id&&a.name===member.name)
              if(!actor||!taskMember(live,actor))throw Error('此成员目前无法接收本轮补充。')
              if(currentRun(live.currentTask.status)&&(text.length>4000||attachments.length))
                throw Error('执行中可补充 4000 字以内的文字。请在任务工作台单独上传文件。')
            }else if(frozen)throw Error('任务窗口已切换，请重新点名。')
            if(!mayPost(identity)||identity.team!==team||!identity.members?.some(a=>a.id===member.id&&a.enabled&&a.name===member.name))
              throw Error('本会话已无法点名该成员，请刷新团队后重新选择。')
            if(ctx.sessions.binding(session)?.ctx!==actx)throw Error('原会话已切换，请重新点名。')
            if(!retry||retry.text!==text||retry.files.length!==attachments.length||attachments.some((a,i)=>{
              const old=retry.files[i]
              return old.type!==a.type||old.receiptId!==a.receiptId||old.data!==a.data||old.name!==a.name
            }))retry={text,files:attachments,id:newMessageId()}
            const body={...frozen,target:member.id,targetName:member.name,text,requestId:retry.id}
            const result=await ctx.remote.commands.execute(session,'/'+mentionCommand+' '+JSON.stringify(body),attachments)
            if(!result?.ok)throw Error(result?.error?.message||'点名命令未能送达，请检查连接。')
            const outcome=result.value?.result
            if(!outcome)throw Error('当前会话没有点名命令，请从左侧团队入口打开。')
            if(outcome.kind!=='success')return {kind:'error',text:outcome.text||'提交失败，请检查团队设置。'}
            retry=null
            refresh(session,true)
            return {kind:'success'}
          }
        }
      }
      const exact=(sid,data,token)=>{
        if(!mayPost(data))return
        const member=data.members?.find(a=>taskMember(latest(sid)||data,a)&&'@'+a.name===token.trimEnd())
        return member?claim(sid,data.team,member):undefined
      }
      const source={
        trigger:'@',name:'agentteams',order:-100,showGroupTitle:false,
        async candidates({sessionId},{query,signal,position,quoted}){
          if(quoted)return []
          const info=await read(sessionId).catch(()=>null)
          if(!mayPost(info)||signal.aborted)return []
          if(position!=='leading'){
            const draft=info.kind==='team'&&facade(sessionId)?.state.getSnapshot()
            if(!draft||draft.phase!=='plain'||draft.occurrences?.some(o=>!isPicture(o)))return []
          }
          return info.members.filter(a=>taskMember(latest(sessionId)||info,a)&&a.name.toLowerCase().includes(query.toLowerCase())).map(a=>({
            name:a.name,section:'团队成员 · '+info.name,description:[dutyOf(a),a.model].filter(Boolean).join(' · '),
            icon:()=>face(a,22),value:JSON.stringify([info.team,a.id,a.name])
          }))
        },
        onPick({session,candidate,position,span}){
          const [team,id,name]=JSON.parse(candidate.value)
          const sid=session.sessionId,choice=claim(sid,team,{id,name})
          if(position==='inline'){
            // A DSH command chip must be first. Move just the selected token,
            // leaving the rest of the editor and all image positions intact.
            const target=facade(sid),state=target?.state.getSnapshot()
            if(state?.phase!=='plain'||state.draftRev!==span.draftRev||!target.insertText('',span))return 'handled'
            const rev=target.state.getSnapshot().draftRev
            if(!target.beginCommand(choice,{start:0,end:0,draftRev:rev})){
              target.insertText('@'+name+' ',{start:span.start,end:span.start,draftRev:rev})
              target.notify?.('error','未绑定收件人，请点「@ 成员」后再发送。')
            }
            target.focus()
            return 'handled'
          }
          return {claim:choice}
        },
        matchSpace({sessionId},token){
          const picked=exact(sessionId,cache.get(sessionId)?.data,token)
          if(picked)return {claim:picked}
        },
        async matchClaim({sessionId},token){return exact(sessionId,await read(sessionId).catch(()=>null),token)}
      }
      ctx.effect(()=>ctx.inputTriggers.registerSource(source),'teams.mentions')
      const mention=(sid,team,member)=>{
        if(!member?.enabled)throw Error('该成员已停用，请刷新后再试。')
        const target=facade(sid),draft=target?.state.getSnapshot()
        if(!target||!draft)throw Error('请先打开团队会话。')
        const replacing=draft.phase==='claimed'&&draft.claim?.name?.startsWith('agentteams-')
        if((draft.phase!=='plain'&&!replacing)||draft.occurrences?.some(o=>!isPicture(o)))throw Error('请先结束当前命令或移除引用，再点名。')
        const old=addressed(draft.draft,cache.get(sid)?.data?.members||[])
        // A claimed recipient is one atomic node in the editor, regardless of name length.
        const end=replacing?1:old?draft.draft.length-draft.draft.trimStart().length+1+old.name.length:/^\s*[@＠]\s*$/.test(draft.draft)?draft.draft.length:0
        if(!target.beginCommand(claim(sid,team,member),{start:0,end,draftRev:draft.draftRev})){
          if(draft.draft)throw Error('输入内容已变更，请从输入框的 @ 列表重新选择。')
          target.setDraft('@'+member.name+' ')
        }
        target.focus()
      }
      const openWork=(sid,params={})=>fire('workbench',{session:sid,...params})
      const openPanel=(sid,options={})=>{
        if(right&&right.mounted.getSnapshot()===sid){
          if(options.toggle&&right.active()?.kind===sideKind&&right.isExpanded())right.toggleExpanded()
          else right.openTab(sideKind,{params:options})
        }else fire('inline',{session:sid,...options})
      }
      const navigate=async(session,options)=>{
        if(!session)throw Error('没有找到对应的会话，请刷新后重试。')
        if(options)intents.set(session,{options,until:Date.now()+15000})
        try{await ctx.uiWorkspace.openSession(session)}
        catch(e){intents.delete(session);throw e}
      }
      const swap=async(data,kind,options)=>{
        const res=await api('openWorkspace',{workspaceId:data.workspaceId,team:data.team,bindingId:data.bindingId,
          revision:data.bindingRevision??data.revision,kind})
        if(res.bindingId!==data.bindingId||res.kind!==kind)throw Error('工作区绑定已更换，请从团队工作区重新进入。')
        await navigate(res.sessionId||res.session,options)
      }
      const openResult=async(sid,data,res)=>{
        const t=res?.task
        if(!t?.thread||t.bindingId!==data.bindingId||t.sourceSession!==sid||res.thread!==t.thread)
          throw Error('请刷新后在当前会话的任务列表中核对这份任务。')
        if(!t.session&&!t.sessionId||t.fallback||res.fallback)return openWork(sid,{thread:t.thread,routeSession:sid})
        try{await navigate(t.sessionId||t.session,{thread:t.thread})}
        catch{openWork(sid,{thread:t.thread,routeSession:sid})}
      }
      const messageText=m=>(m?.to?'@'+m.to+' ':'')+(m?.text||'')
      const openRun=(sid,p)=>openPanel(sid,{thread:p.thread,run:p.run})
      function GroupMenu({sid,data,item,native=false,relayOnly=false}){
        const [view,set]=useState(''),[error,report]=useState(''),[value,edit]=useState(''),[busy,wait]=useState(false)
        const [recipient,choose]=useState(''),[emoji,react]=useState(false)
        const button=useRef(null),popup=useRef(null),lock=useRef(false),req=useRef(null)
        const close=()=>{if(!lock.current){set('');report('');react(false)}}
        const people=data.members.filter(a=>a.enabled)
        const member=people.find(a=>a.id===item.agent)
        const leader=people.find(a=>a.id===data.leader)
        const p=data.projects.find(p=>p.run===item.run)
        const focus=()=>button.current?.focus?.({preventScroll:true})
        const act=async fn=>{
          if(lock.current)return
          lock.current=true;wait(true);report('')
          try{await fn();set('');react(false);refresh(sid,true)}
          catch(e){report(e.message||'操作未完成')}
          finally{lock.current=false;wait(false)}
        }
        const mark=(op,extra)=>act(()=>api('groupMark',{session:sid,team:data.team,bindingId:data.bindingId,
          key:item.key,version:item.version,op,...extra}))
        const select=mode=>{
          report('');set(mode);react(false);req.current=null
          choose((mode==='reply'?member||leader:mode==='hand'?leader:people.find(a=>a.id!==(relayOnly?p?.member:item.agent)&&!a.isLeader))?.id||'')
          edit(mode==='edit'?item.text:mode==='hand'?'请接手这条消息，结合已有结果安排后续工作并汇总。':'')
        }
        const send=()=>act(async()=>{
          const a=people.find(a=>a.id===recipient)
          if(!a||!mayPost(data)||data.sessionId!==sid)throw Error('请重新选择本群成员')
          const body={target:a.id,targetName:a.name,team:data.team,bindingId:data.bindingId,
            text:value.trim()||(view==='forward'?'请查收这条转发。':''),quote:{key:item.key,version:item.version,kind:view}}
          const hash=JSON.stringify(body)
          if(req.current?.hash!==hash)req.current={id:newMessageId(),hash}
          const result=await ctx.remote.commands.execute(sid,'/'+mentionCommand+' '+JSON.stringify({...body,requestId:req.current.id}),[])
          const done=result?.value?.result
          if(!result?.ok||done?.kind!=='success')throw Error(done?.text||result?.error?.message||'发送未确认，请检查当前会话')
        })
        onLayout(()=>{
          if(!view||!popup.current||!button.current)return
          const el=popup.current,trigger=button.current,doc=trigger.ownerDocument,win=doc.defaultView
          function place(){
            const rect=trigger.getBoundingClientRect()
            const x=Math.max(8,Math.min(win.innerWidth-el.offsetWidth-8,rect.right-el.offsetWidth))
            const y=rect.bottom+6+el.offsetHeight<=win.innerHeight-8?rect.bottom+6:Math.max(8,rect.top-el.offsetHeight-6)
            Object.assign(el.style,{left:x+'px',top:y+'px'})
          }
          place()
          // The native side pane can still be animating when the user opens the menu.
          const settling=[80,200,400,700].map(ms=>win.setTimeout(place,ms))
          const away=e=>{if(!el.contains(e.target)&&!trigger.contains(e.target))close()}
          const escape=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();focus()}}
          doc.addEventListener('pointerdown',away,true)
          doc.addEventListener('keydown',escape,true)
          win.addEventListener('resize',place)
          doc.addEventListener('scroll',place,true)
          el.querySelector('textarea')?.focus({preventScroll:true})
          return ()=>{settling.forEach(id=>win.clearTimeout(id));doc.removeEventListener('pointerdown',away,true);doc.removeEventListener('keydown',escape,true)
            win.removeEventListener('resize',place);doc.removeEventListener('scroll',place,true)}
        },[view,emoji,error])
        useEffect(()=>{close()},[sid,item.key,item.version])
        if(item.deleted)return null
        const line=(op,label,click,danger)=>h('button',{key:op,type:'button',className:'at18-choice at18-'+op+(danger?' danger':''),
          role:'menuitem',disabled:busy,onClick:click},label)
        const clip=text=>act(()=>navigator.clipboard.writeText(text))
        const quote=messageText(item)
        const from=item.mine?'我':item.name
        const makeTask=()=>{close();openPanel(sid,{compose:true,seed:'引用 '+from+' 的消息\n'+quote.slice(0,12000)+'\n\n'})}
        const form=['reply','hand','forward','relay'].includes(view)
        const title={reply:'引用回复',hand:'交给负责人',forward:'转发给群成员',relay:'@ 成员接力',edit:'编辑我的消息',delete:'移除群消息'}[view]
        const link=()=>{const u=new URL(location.pathname,location.origin)
          u.hash='team-message='+encodeURIComponent(JSON.stringify([sid,item.key]));clip(u.href)}
        const menu=view&&h('div',{ref:popup,role:view==='menu'?'menu':'dialog','aria-label':title||'群消息操作',
          lang:'zh-CN',className:'at9 at18-menu notranslate'+(view==='menu'?'':' form'),
          onClick:e=>e.stopPropagation(),onKeyDown:e=>e.stopPropagation()},
          view==='menu'?h(React.Fragment,null,
            line('reply','回复',()=>select('reply')),
            line('relay','@ 成员接力',()=>select('relay')),
            !item.mine&&!member?.isLeader&&leader&&line('hand','交给负责人',()=>select('hand')),
            p&&line('inspect','查看执行过程',()=>{close();openRun(sid,p)}),
            line('reaction',item.emoji?'更改或取消表情':'添加表情反应',()=>react(!emoji)),
            emoji&&box('at18-palette',...['👍','❤️','🎉','👀','✅','😄'].map(e=>h('button',{key:e,type:'button',onClick:()=>mark('emoji',{emoji:e}),'aria-pressed':item.emoji===e},e))),
            h('hr'),line('resolve',item.solved?'重新打开讨论':'标记已解决',()=>mark('solved')),
            line('pin',item.pin?'取消置顶':'置顶',()=>mark('pin')),
            line('new','从这条消息新建任务',makeTask),
            h('hr'),line('forward','转发',()=>select('forward')),
            line('copy','复制',()=>clip(quote)),line('link','复制链接',link),
            item.mine&&line('edit','编辑',()=>select('edit')),
            line('delete','删除',()=>select('delete'),true)):
            h(React.Fragment,null,h('strong',null,title),
              box('at18-quote',from+' · '+quote.slice(0,240)),
              form&&h('select',{'aria-label':'本群收件人',value:recipient,disabled:view==='hand'||busy,onChange:e=>choose(e.target.value)},
                h('option',{value:'',disabled:true},'选择成员'),
                ...people.map(a=>h('option',{key:a.id,value:a.id},'@'+a.name+' · '+a.model))),
              view==='delete'||view==='edit'?box('at9-subtle','仅更新群聊展示与后续群记录。DSH 原始记录和已执行的工作保留。'):null,
              view!=='delete'&&h('textarea',{'aria-label':title,rows:4,disabled:busy,value,maxLength:view==='edit'?16000:3600,
                placeholder:view==='forward'?'补充说明（可选）':'输入消息…',onChange:e=>edit(e.target.value)}),
              box('at9-links',btn('取消',close,'at9-action',busy),
                btn(view==='delete'?'确认删除':view==='edit'?'保存':'发送',()=>form?send():view==='edit'?mark('edit',{text:value}):mark('delete',{confirmed:true}),
                  'at9-primary at18-submit',busy||form&&!recipient||!['delete','forward'].includes(view)&&!value.trim()))),
          error&&box('at9-error',error))
        if(relayOnly)return h('span',{className:'at9 at18-tools'},
          h('button',{type:'button',ref:button,className:'at9-link at19-relay','aria-haspopup':'dialog','aria-expanded':!!view,
            disabled:busy,onClick:()=>view?close():select('relay')},'@ 接力'),
          menu&&createPortal(menu,button.current?.ownerDocument.body||document.body))
        return h('span',{className:'at9 at18-tools'},
          item.emoji&&btn(item.emoji,()=>mark('emoji',{emoji:item.emoji}),'at18-badge',busy),
          item.pin&&span('at18-badge','置顶'),item.solved&&span('at18-badge','已解决'),
          item.edited&&span('at9-subtle','已编辑'),
          !native&&!item.mine&&member&&!member.isLeader&&item.kind==='reply'&&leader&&btn('交给负责人',()=>select('hand'),'at9-link at18-handoff',busy),
          h('button',{type:'button',ref:button,className:'at18-more',title:'更多操作','aria-label':from+' 的消息操作',
            'aria-haspopup':'menu','aria-expanded':!!view,onClick:()=>view?close():select('menu')},'•••'),
          menu&&createPortal(menu,button.current?.ownerDocument.body||document.body))
      }
      // Render only host-confirmed assignments and replies. The user message
      // or command receipt owns the anchor, so parallel turns cannot mix.
      function GroupFeed({sid,data,anchor,direct,question}){
        const items=data.group.filter(m=>m.anchor===anchor)
        const projects=data.projects.filter(p=>p.anchor===anchor||p.run===direct)
        if(!items.length)return null
        const rows=[]
        const inspect=p=>btn('查看执行 ↗',()=>openRun(sid,p),'at9-link at18-execution')
        const menu=item=>h(GroupMenu,{sid,data,item,key:item.key})
        const by=id=>data.members.find(a=>a.id===id)
        const faceButton=a=>h('button',{type:'button',className:'at9-face',disabled:!a?.enabled,title:'@'+a.name,
          onClick:()=>{try{mention(sid,data.team,a)}catch{openPanel(sid)}}},face(a,36))
        const say=(key,who,body,footer,item,time,kind)=>h('div',{key,className:'at9-speech at18-line '+kind,'data-group-message':item?.key},
          faceButton(who),box('at9-body',box('at9-byline',
            h('strong',null,who.name),span('at9-role',dutyOf(who)),h('time',{title:format(time)},tick(time)),
            span('at9-fill'),item&&menu(item)),body,footer))
        for(const m of items){
          const p=projects.find(t=>t.run===m.run)
          if(!p)continue
          if(m.deleted){
            rows.push(h('div',{key:m.key,className:'at9-subtle at18-removed'},'此消息已移除'))
            continue
          }
          const who={...by(m.agent),name:m.name}
          const dest={...by(p.member),name:p.name||'原成员'}
          const delivered=items.some(x=>x.run===p.run&&x.kind==='reply')
          if(m.mine){
            rows.push(h('div',{key:m.key,className:'at9-question at18-own','data-group-message':m.key},menu(m),
              span('at9-prompt',h('b',null,'@'+dest.name+' '),question&&!m.edited?question(m.text,true):m.text)))
          }else if(m.kind==='user'){
            rows.push(say(m.key,who,box('at18-order',btn('@'+dest.name,()=>openRun(sid,p),'at18-tag'),m.text),
              null,m,m.time,'at18-request'))
          }else if(m.kind==='reply'){
            rows.push(say(m.key,who,box('at9-answer',MarkdownText?h(MarkdownText,{text:m.text,labels:markdownLabels}):span('at9-plain',m.text)),
              box('at9-links',span('at9-state '+p.status,statusName(p.status)),span('at9-subtle',who.model),inspect(p)),m,m.time,'at18-result'))
          }
          if(m.kind==='user'){
            const running=currentRun(p.status)
            const error=data.messages.findLast(x=>x.run===p.run&&x.kind==='notice')
            rows.push(h('div',{key:'state'+m.key,className:'at18-progress'},
              span('at18-check',running?runBars():'✓'),span('',dest.name+' · '+(p.status==='approval'?'等待审批':p.accepted?'已接单':running?'等待接单':statusName(p.status))),
              !delivered&&inspect(p),!running&&!delivered&&error&&box('at9-error',error.text)))
            for(const [i,s] of (p.progress||[]).entries())rows.push(h('div',{key:m.key+'progress'+i,className:'at18-progress'},
              span('at18-check','·'),span('',dest.name+' · '+s.text),inspect(p)))
          }
        }
        return h('div',{className:'at9 at9-message at18-feed notranslate','aria-label':'群内协作'},...rows)
      }
      function NativeGroupActions({sid,messageId,mine}){
        const [group,enable]=useState(false),[row,setRow]=useState(null),slot=useRef(null)
        const {data}=useRoom(group===sid?sid:null)
        useEffect(()=>{
          let live=true
          read(sid).then(identity=>{if(live&&identity?.kind==='team'&&identity.canPost)enable(sid)}).catch(()=>{})
          return ()=>{live=false}
        },[sid])
        useStyles(group===sid)
        onLayout(()=>{
          if(group!==sid||!slot.current)return
          const container=slot.current.closest('[data-chat-flow-kind]')
          if(!container||container.closest('[data-conversation-content]')?.dataset.conversationSession!==sid)return
          setRow(container)
          // An action slot may mount before the host has committed the turn.
          if(mine)streamFor(sid).warm=Date.now()+30000
          else streamFor(sid).warm=0
          const timer=setTimeout(()=>refresh(sid,true),125)
          return ()=>clearTimeout(timer)
        },[sid,group,messageId])
        const key=(mine?'u:':'a:')+messageId
        const item=data?.group?.find(m=>m.key===key)
        onLayout(()=>{
          if(!row||!item||!item.deleted&&!item.edited)return
          let target=row
          if(!mine){
            const turn=row.dataset.chatTurn
            target=[...row.closest('[data-conversation-content]')?.querySelectorAll('[data-chat-flow-kind="assistant-step"]')||[]]
              .filter(e=>e.dataset.chatTurn===turn&&e.dataset.chatGroupPart!=='reasoning').at(-1)
          }
          if(!target)return
          target.setAttribute('data-at18-hidden','')
          return ()=>target.removeAttribute('data-at18-hidden')
        },[row,key,item?.version])
        if(group!==sid)return null
        const ready=row?.isConnected&&item&&data.sessionId===sid
        return h('span',{ref:slot,className:'at18-native','data-group-message':key},
          ready&&!item.edited&&!item.deleted&&h(GroupMenu,{sid,data,item,native:true}),
          ready&&createPortal(h(React.Fragment,null,
            item.deleted?box('at9 at9-subtle at18-removed','此消息已移除'):
              item.edited&&box('at9 at9-question at18-own',h(GroupMenu,{sid,data,item,native:true}),span('at9-prompt',item.text)),
            mine&&h(GroupFeed,{sid,data,anchor:key})),row))
      }
      for(const [role,mine] of [['user',true],['assistant',false]]){
        const name='conversation.chat.'+role+'-actions'
        ctx.slots.inject(name,()=>ctx.slots.register({name,id:'dsh-group-'+role,order:25,inject:sid=>({sid,mine})},NativeGroupActions))
      }
      ctx.effect(()=>{
        if(typeof window==='undefined'||!window.location)return
        const locate=async()=>{
          if(!window.location.hash.startsWith('#team-message='))return
          try{
            const [sid,key]=JSON.parse(decodeURIComponent(window.location.hash.slice(14)))
            if(typeof sid!=='string'||typeof key!=='string'||key.length>180||sid.length>128)return
            const data=await api('sessionInfo',{session:sid})
            if(!data.group?.some(m=>m.key===key&&!m.deleted)||data.sessionId!==sid)return
            await navigate(sid,{message:key})
            if(right?.mounted.getSnapshot()===sid)openPanel(sid,{message:key})
          }catch{}
        }
        window.addEventListener('hashchange',locate)
        const timer=setTimeout(locate,600)
        return ()=>{clearTimeout(timer);window.removeEventListener('hashchange',locate)}
      },'teams.groupLinks')
      function MentionCard({sid,node,renderFactorySlot}){
        useStyles()
        const outcome=node.outcome,receipt=parseObject(outcome?.text),args=parseObject(node.args)
        const view=useRoom(outcome?.kind==='success'?sid:null)
        const data=view.data,record=commandRecord(sid,data,receipt)
        const {project:p,member,user,reply,notice}=record||{}
        const question=(text,valid)=>{
          const pics=valid&&outcome?.kind==='success'&&receipt?.pictures
          if(!Array.isArray(pics)||!pics.length||!renderFactorySlot)return text
          const used=new Set(),parts=[]
          const draw=(ref,index)=>{
            used.add(index)
            return h('span',{key:'pic'+index,className:'ati-rendered'},
              renderFactorySlot('conversation.images.content',{
                images:[{attachment:ref}],align:'end',
                loadImage:attachment=>ctx.uiConversation.imageUrl(sid,attachment)
              }))
          }
          let start=0,mark
          while((mark=findPicture(text,start))){
            const i=mark.data.index-1
            parts.push(text.slice(start,mark.start),!used.has(i)&&pics[i]?draw(pics[i],i):text.slice(mark.start,mark.end))
            start=mark.end
          }
          parts.push(text.slice(start))
          pics.forEach((ref,i)=>{if(!used.has(i))parts.push(draw(ref,i))})
          return parts
        }
        const [issue,report]=useState('')
        if(args?.thread||receipt?.task){
          // A supplementary message is an acknowledgement, not a synthetic
          // reply. Only display a personal answer after a separate new run.
          const t=data?.currentTask,valid=!!(data?.kind==='task'&&data.sessionId===sid&&receipt?.team===data.team&&
            receipt.thread===t?.thread&&args?.thread===t.thread&&receipt.run&&receipt.requestId&&receipt.requestId===args.requestId&&
            receipt.target===args.target&&receipt.task?.bindingId===data.bindingId)
          const actor=valid&&data.members.find(a=>a.id===receipt.target)
          const rows=valid?(data.detail?.messages||[]).filter(m=>m.run===receipt.run&&(!m.thread||m.thread===receipt.thread)):[]
          const letter=receipt?.mailId&&rows.find(m=>m.kind==='user'&&m.mailId===receipt.mailId&&(!m.toId||m.toId===receipt.target))
          const result=valid&&args.run!==receipt.run&&rows.findLast(m=>m.kind==='reply'&&m.agentId===receipt.target)
          const label=actor?.name||args?.targetName||'成员'
          return h('article',{className:'at9 at9-message at10-ack notranslate',lang:'zh-CN',translate:'no','aria-label':'任务点名 '+label},
            args?.text&&box('at9-question',span('at9-prompt',h('b',null,'@'+label+' '),question(args.text,valid))),
            outcome?.kind==='error'||view.error?box('at9-error',outcome?.kind==='error'?outcome.text:view.error):
            !outcome||!data?box('at9-subtle','正在核对任务…'):
            !valid?box('at9-subtle','未找到与本次点名对应的任务记录。',btn('刷新',()=>refresh(sid,true),'at9-link')):
            box('at9-speech',actor&&face(actor,32),box('at9-body',
              box('at9-byline',h('strong',null,label),actor&&span('at9-role',dutyOf(actor)),
                span('at9-state',letter?.delivery||receipt.delivery||'已提交'),h('time',null,tick(node.time))),
              letter?.deliveryReason&&box('at9-subtle',letter.deliveryReason),
              result?.text&&box('at9-answer',MarkdownText?h(MarkdownText,{text:result.text,labels:markdownLabels}):span('at9-plain',result.text)),
              btn('查看本任务',()=>openPanel(sid,{thread:t.thread}),'at9-link'))))
        }
        const name=reply?.name||p?.name||receipt?.name||args?.targetName
        const who={...member,name:name||'团队成员',isLeader:reply?.isLeader??member?.isLeader}
        const prompt=user?.text||args?.text||(typeof node.args==='string'&&!args?node.args.trim():'')
        const error=outcome?.kind==='error'?outcome.text||'派发失败。':
          outcome&&!receipt?'无法核对这条点名记录。':view.error
        const pending=!outcome||(!error&&!data)
        const running=p&&currentRun(p.status)&&p.status!=='approval'
        const failure=p&&['interrupted','blocked','rejected','failed'].includes(p.status)
        const pick=()=>{
          try{mention(sid,data.team,member);report('')}catch(e){report(e.message)}
        }
        if(record&&data.group?.some(m=>m.run===p.run)&&!error)
          return h(GroupFeed,{sid,data,anchor:'r:'+p.run,direct:p.run,question})
        return h('article',{className:'at9 at9-message notranslate',lang:'zh-CN',translate:'no','aria-label':name?'点名 '+name:'团队点名'},
          prompt&&box('at9-question',
            span('at9-prompt',name&&h('b',null,'@'+name+' '),question(prompt,!!record),
              user?.attachment&&!receipt?.pictures?.length&&span('at9-file',glyph('image'),user.attachment),
              user?.file&&span('at9-file',glyph('clip'),user.file))),
          box('at9-speech',
            member?.enabled&&data?.canPost?
              h('button',{type:'button',className:'at9-face',title:'继续点名 '+name,onClick:pick},face(who,36)):face(who,36),
            box('at9-body',
              box('at9-byline',h('strong',null,who.name),member&&span('at9-role',dutyOf(who)),
                p&&span('at9-state '+p.status,running&&runBars(),statusName(p.status)),
                h('time',{title:format(node.time)},tick(node.time))),
              error?box('at9-error',error):
              pending?box('at9-subtle',outcome?'正在读取任务…':'正在确认点名…'):
              !record?box('at9-subtle','此会话中没有匹配的任务记录。',btn('刷新',()=>refresh(sid,true),'at9-link')):
              box('at9-content',
                reply?.text&&box('at9-answer',MarkdownText?h(MarkdownText,{text:reply.text,labels:markdownLabels}):span('at9-plain',reply.text)),
                p.waiting&&box('at9-subtle',p.waiting.title||'请核对任务后审批。'),
                failure&&box('at9-error',notice?.text||'任务未完成，请核对执行记录。'),
                !reply&&!p.waiting&&!failure&&box('at9-subtle',running?'正在处理你的要求…':'此任务没有可显示的文字回复。'),
                box('at9-links',
                  btn(p.waiting?'查看审批':'任务详情',()=>openPanel(sid,{thread:p.thread,run:p.run}),'at9-link'),
                  p.sessionId&&btn('原始会话',()=>ctx.uiWorkspace.openSession(p.sessionId),'at9-link'),
                  h('span',null,reply?.model||member?.model))),
              issue&&box('at9-error',issue))))
      }
      ctx.slots.inject('conversation.chat.commandview',()=>ctx.slots.register({
        name:'conversation.chat.commandview',key:mentionCommand,inject:sid=>({sid})
      },MentionCard))
      // Keep a single controller per conversation. DSH mounts the header and
      // composer independently and omits the header on a blank conversation.
      const {createPortal}=require('react-dom')
      const onLayout=React.useLayoutEffect||useEffect
      const seats=new Map()
      for(const [place,name] of [['bar','conversation.input.left'],['header','conversation.session.header.utilities']]){
        function Seat({sid}){
          const node=useRef(null)
          onLayout(()=>{
            if(!node.current)return
            const el=node.current
            const set=value=>{
              const next={...seats.get(sid),[place]:value}
              if(next.bar||next.header)seats.set(sid,next)
              else seats.delete(sid)
              fire('teamSeats',{sid})
            }
            set(el)
            return ()=>{if(seats.get(sid)?.[place]===el)set(null)}
          },[sid])
          return h('span',{ref:node,style:{display:'contents'},'data-team-seat':place})
        }
        ctx.slots.inject(name,()=>ctx.slots.register({
          name,id:'local-agent-teams',order:-10,inject:sid=>({sid})
        },Seat))
      }
      function useSeats(sid){
        const [,redraw]=useState(0)
        onLayout(()=>{
          const sync=e=>{if(e.detail.sid===sid)redraw(n=>n+1)}
          changes.addEventListener('teamSeats',sync)
          if(seats.has(sid))redraw(n=>n+1)
          return ()=>changes.removeEventListener('teamSeats',sync)
        },[sid])
        return seats.get(sid)||{}
      }
      const toolIcon=kind=>h('svg',{width:17,height:17,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
        strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
        h('path',{d:kind==='mention'?'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm0-4v5a3 3 0 0 0 6 0v-1A10 10 0 1 0 18 20':
          kind==='follow'?'M8 4h9a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H9l-6 3V8a4 4 0 0 1 4-4h1m0 7h8m-4-4v8':
          'M16 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M8 12l4 4 9-12'}))
      function MemberPicker({anchor,people,selected,pick,close}){
        const list=useRef(null)
        onLayout(()=>{
          const node=list.current,trigger=anchor.current
          if(!node||!trigger)return
          const doc=trigger.ownerDocument,win=doc.defaultView
          const card=trigger.closest('[data-composer-card]')||trigger
          const place=()=>{
            const r=trigger.getBoundingClientRect(),bounds=card.getBoundingClientRect()
            // Keep the draft readable while selecting a recipient.
            const up=bounds.top>=Math.min(265,people.length*54+52)||bounds.top>win.innerHeight-bounds.bottom
            const room=up?bounds.top:win.innerHeight-bounds.bottom
            Object.assign(node.style,{
              maxHeight:Math.max(60,Math.min(room-16,350))+'px',
              left:Math.max(10,Math.min(r.left-6,win.innerWidth-node.offsetWidth-10))+'px',
              top:up?'auto':(bounds.bottom+7)+'px',bottom:up?(win.innerHeight-bounds.top+7)+'px':'auto'
            })
          }
          const dismiss=e=>{if(!node.contains(e.target)&&!trigger.contains(e.target))close(false)}
          place()
          const current=node.querySelector('[aria-checked="true"]')||node.querySelector('button')
          current?.focus({preventScroll:true})
          if(current)node.scrollTop=Math.max(0,current.offsetTop-node.clientHeight+current.offsetHeight)
          const observer=new ResizeObserver(place)
          observer.observe(card)
          win.addEventListener('resize',place)
          doc.addEventListener('scroll',place,true)
          doc.addEventListener('pointerdown',dismiss,true)
          doc.addEventListener('focusin',dismiss,true)
          return ()=>{
            observer.disconnect()
            win.removeEventListener('resize',place)
            doc.removeEventListener('scroll',place,true)
            doc.removeEventListener('pointerdown',dismiss,true)
            doc.removeEventListener('focusin',dismiss,true)
          }
        },[people.length])
        const keyboard=e=>{
          if(e.key==='Escape'||e.key==='Tab'){
            e.stopPropagation()
            if(e.key==='Escape')e.preventDefault()
            close(true)
            return
          }
          if(['Enter',' '].includes(e.key)){e.stopPropagation();return}
          if(!['ArrowDown','ArrowUp','End','Home'].includes(e.key))return
          e.preventDefault();e.stopPropagation()
          const items=[...list.current.querySelectorAll('button')]
          const i=items.indexOf(e.target)
          const next=e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length
          items[next]?.focus()
        }
        return h('div',{className:'at9 at-people notranslate',ref:list,role:'menu','aria-label':'选择团队成员',onKeyDown:keyboard},
          box('at-people-title',span('at9-fill','团队成员'),span('','共 '+people.length+' 人')),
          ...people.map(a=>h('button',{type:'button',key:a.id,className:'at-person',role:'menuitemradio',
            'aria-checked':a.id===selected,'aria-label':a.name,onClick:()=>pick(a)},
            face(a,32),
            span('at9-fill',h('b',{className:'at9-ell'},a.name),
              h('small',{className:'at9-ell'},[dutyOf(a),a.model].filter(Boolean).join(' · '))),
            a.id===selected?span('at-selected','已选'):a.state&&span('at9-state '+a.state,statusName(a.state)))))
      }
      function Dock({sid,input}){
        const {header,bar}=useSeats(sid),anchor=useRef(null)
        const root=useRef(null),dialog=useRef(null)
        const [info,update]=useState(null),[opened,show]=useState(null),[inline,setInline]=useState(null)
        const [issue,report]=useState(''),[menu,toggle]=useState(false)
        const active=info?.sid===sid?info:null
        useStyles(!!active?.speaker)
        const team=teamRoot(active)?active.team:null
        const {data,error}=useRoom(team?sid:null)
        useEffect(()=>{
          if(team&&ctx.uiConversation?.binding&&ctx.uiConversation?.views?.register)
            ctx.uiConversation.binding(sid).activate(activity)
        },[team,sid])
        const people=data?.members||active?.members||[]
        const route=isWorkspace(data)?data:isWorkspace(active)?active:null
        const isPrivate=route?.kind==='assistant',isTask=route?.kind==='task',task=data?.currentTask
        const canPost=mayPost(isWorkspace(data)?data:active)&&(data?.canPost??true)&&(!isTask||canFollow(data))
        const candidates=people.filter(a=>taskMember(data,a))
        useEffect(()=>{
          const entry=team&&intents.get(sid)
          if(!entry)return
          intents.delete(sid)
          if(entry.until>Date.now())requestAnimationFrame(()=>openPanel(sid,entry.options))
        },[team,sid])
        const projects=data?.projects||[]
        const ongoing=route?[...(data?.tasks||[]),...(route.kind==='team'?projects:[])]:projects
        const busyCount=ongoing.filter(p=>currentRun(p.status)||p.queued).length
        const awaiting=ongoing.filter(p=>p.status==='approval').length
        useEffect(()=>{
          let dead=false,stamp=0
          const load=async()=>{
            const token=++stamp
            const next=await read(sid).catch(()=>null)
            if(!dead&&token===stamp&&next)update({...next,sid})
          }
          const display=e=>{if(e.detail.session===sid)show(e.detail)}
          const fallback=e=>{if(e.detail.session===sid)setInline(prev=>e.detail.toggle&&prev?null:e.detail)}
          report('');toggle(false);show(null);setInline(null)
          load()
          // Selecting a preset does not remount the composer for a blank tab.
          const summaries=ctx.sessions.list
          const preset=()=>summaries?.getSnapshot?.()?.byId?.[sid]?.projectionValues?.agentPreset
          let selected=preset()
          const off=summaries?.subscribe?.(()=>{
            const next=preset()
            if(selected===next)return
            selected=next
            generation++;cache.delete(sid);pending.delete(sid)
            toggle(false);show(null);setInline(null);update(null)
            refresh(sid,true)
            void load()
          })
          const timer=setTimeout(load,1900)
          changes.addEventListener('profiles',load)
          changes.addEventListener('workbench',display)
          changes.addEventListener('inline',fallback)
          return ()=>{
            dead=true;clearTimeout(timer);off?.()
            changes.removeEventListener('profiles',load)
            changes.removeEventListener('workbench',display)
            changes.removeEventListener('inline',fallback)
          }
        },[sid])
        const pick=member=>{
          try{toggle(false);if(isTask&&!taskMember(data,member))throw Error('该成员目前无法接收补充。');mention(sid,team,member);report('')}catch(e){report(e.message)}
        }
        useEffect(()=>{
          if(!active?.speaker)return
          const host=root.current?.closest('[data-conversation-content]')
          if(!host||host.dataset.conversationSession!==sid)return
          const member=active.members?.find(a=>a.id===active.speaker.id)
          return decorate(host,active.speaker,canPost&&member?.enabled?()=>pick(member):null)
        },[active,canPost,task?.run,task?.projectRevision])
        useEffect(()=>{
          if(opened?.session===sid&&dialog.current&&!dialog.current.open)dialog.current.showModal()
        },[opened,sid,team])
        // Pasted and full-width mentions still use the native command chip.
        useEffect(()=>{
          if(!canPost||input.phase!=='plain'||input.occurrences?.some(o=>!isPicture(o)))return
          const draft=input.draft.trimStart()
          const member=addressed(draft,candidates)
          if(!member?.enabled)return
          const end=member.name.length+1
          if(draft.length===end||people.some(a=>a.name!==member.name&&a.name.startsWith(draft.slice(1))))return
          facade(sid)?.beginCommand(claim(sid,team,member),{start:input.draft.length-draft.length,end:input.draft.length-draft.length+end,draftRev:input.draftRev})
        },[active,canPost,input.draftRev,input.phase])
        if(!active?.speaker)return null
        const close=()=>{show(null);if(team)refresh(sid,true)}
        const launch=fn=>id=>{close();return fn(id)}
        const toSide=options=>{
          try{toggle(false);report('');openPanel(sid,options)}catch(e){report(e.message)}
        }
        const isClaim=input.claim?.name?.startsWith('agentteams-')
        const selected=isClaim?input.claim.name.slice('agentteams-'.length):null
        const allowed=route&&!route.denied&&!route.pending&&route.active!==false&&(!isPrivate||route.assistantEnabled!==false)
        const who=route?[...new Set([directoryName(route),active.name,routeLabel(route)])].join(' · '):active.name
        const panelName=isTask?'任务进度':isPrivate?'我的任务':'团队面板'
        const summary=awaiting?awaiting+' 项待审批':data?.unread?data.unread+' 条提醒':busyCount?busyCount+' 项进行中':''
        const actionName=isTask?(currentRun(task?.status)?'补充要求':'继续任务'):isPrivate?'转为任务':route?'新任务':'发起协作'
        const panelButton=team&&h('button',{type:'button',className:'at-tool at9-toggle',
          title:[who,panelName,summary].filter(Boolean).join(' · '),'aria-label':panelName,onClick:()=>toSide({toggle:true})},
          h(Icon,{size:17}),header&&span('at-label',panelName),header&&summary&&span('at-busy',summary))
        const controls=team&&h('div',{className:'at9 at-tools notranslate',role:'group','aria-label':'团队操作'},
          !header&&panelButton,
          canPost&&h('button',{type:'button',ref:anchor,className:'at-tool at9-mention'+(isClaim?' at-targeted':''),
            'aria-label':'@ 成员','aria-haspopup':'menu','aria-expanded':!!menu,title:isClaim?'更换接收成员':'@ 成员',
            disabled:!candidates.length||!(input.phase==='plain'||input.phase==='claimed'&&isClaim),
            onClick:()=>{
              if(!menu)facade(sid)?.dismissPopup?.()
              report('');toggle(!menu)
            }},toolIcon('mention'),span('at-label','成员')),
          (route?allowed&&(isPrivate||canPost):canPost)&&h('button',{type:'button',
            className:'at-tool at9-launch '+(isTask?'at10-supplement':'at10-new'),
            title:actionName,'aria-label':actionName,onClick:()=>toSide(isTask?{supplement:true}:{compose:true})},
            toolIcon(isTask?'follow':'new'),span('at-label',actionName)))
        const notice=route?.denied||(isTask&&task?.archived?'本任务已归档，可在任务进度中恢复。':
          team&&!route&&!canPost?'此团队会话只供查阅。请从左侧重新打开团队。':'')
        const picker=team&&canPost&&menu&&candidates.length>0&&h(MemberPicker,{
          key:sid,anchor,people:candidates,selected,pick,
          close:focus=>{toggle(false);if(focus)anchor.current?.focus({preventScroll:true})}
        })
        return h('div',{ref:root,className:'at9 at-native-dock notranslate',lang:'zh-CN',translate:'no','aria-label':who},
          header&&panelButton&&createPortal(h('div',{className:'at9 at-head notranslate'},panelButton),header),
          bar&&controls?createPortal(controls,bar):controls,
          picker&&createPortal(picker,anchor.current?.ownerDocument.body||document.body),
          notice&&box('at9-subtle',notice),
          (issue||error)&&box('at9-error',issue||error,btn('关闭',()=>{report('');if(error)refresh(sid,true)},'at9-link')),
          team&&inline?.session===sid&&box('at9-inline',h(TeamPane,{sid,options:inline,hide:()=>setInline(null)})),
          team&&opened?.session===sid&&h('dialog',{ref:dialog,className:'at-native-room','aria-label':active.name+'高级工作台',
            onCancel:e=>{e.preventDefault();close()},onClick:e=>{if(e.target===dialog.current)close()}},
            h(Panel,{close,routeSession:opened.routeSession,initialRoom:opened.thread||opened.settings?undefined:team,initialProject:opened.thread,initialTeam:opened.settings?team:undefined,
              open:launch(id=>ctx.uiWorkspace.openSession(id)),openWorkspace:launch(id=>ctx.uiWorkspace.openWorkspace(id))})))
      }
      ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({
        name:'conversation.input.dock',id:'local-agent-teams',order:-20,inject:sid=>({sid})
      },Dock))
      function TaskView({sid,data,project:p,compact=false,callState}){
        const [value,setValue]=useState(null),[issue,setIssue]=useState(''),[version,reload]=useState(0)
        const [busy,setBusy]=useState(false),[memo,setMemo]=useState('')
        const [extra,updateExtra]=useState(''),[stopping,confirmStop]=useState(false)
        useEffect(()=>{
          let disposed=false,timer
          const load=async()=>{
            try{
              const d=await api('detail',{id:p.thread,...(isWorkspace(data)?{session:sid}:{})})
              if(disposed)return
              if(d.run!==p.run||d.id!==p.thread||d.owner!==data.team){
                setIssue('本项目已进入后续轮次。当前仅展示该次任务的原始记录。');setValue(null);return
              }
              setValue(d);setIssue('')
              if(currentRun(d.status))timer=setTimeout(load,2100)
              else if(d.status!==p.status)refresh(sid,true)
            }catch(e){if(!disposed)setIssue(e.message)}
          }
          if(!busy)load()
          return ()=>{disposed=true;clearTimeout(timer)}
        },[sid,p.thread,p.run,p.status,version,busy])
        useEffect(()=>{setMemo('')},[value?.waiting?.slot])
        const d=value?.run===p.run?value:null
        const all=d?.stages||[],assignments=all.filter(n=>n.phase==='执行任务'||n.native)
        const stages=assignments.length?assignments:all
        const done=stages.filter(n=>n.state==='done').length
        const waiting=d?.waiting
        const post=async yes=>{
          if(!waiting||busy||!data.canPost)return
          setBusy(true);setIssue('')
          try{
            await api('approve',{...(isWorkspace(data)?{session:sid}:{}),id:d.id,run:p.run,slot:waiting.slot,revision:d.collab?.revision,round:d.collab?.round,yes,note:memo})
            setMemo('');setValue(null);refresh(sid,true)
          }catch(e){setIssue(e.message)}
          finally{setBusy(false)}
        }
        const manage=async action=>{
          if(busy||!data.group||!data.canPost)return
          setBusy(true);setIssue('')
          try{
            await api(action,{session:sid,id:p.thread,run:p.run,text:extra.trim()})
            updateExtra('');confirmStop(false);reload(v=>v+1);refresh(sid,true)
          }catch(e){setIssue(e.message)}finally{setBusy(false)}
        }
        const reply=compact?data.group.findLast(m=>m.run===p.run&&m.kind==='reply'&&!m.deleted):data.messages.findLast(m=>m.run===p.run&&m.thread===p.thread&&m.kind==='reply')
        return box('at9-taskBody',
          issue&&box('at9-error',issue,btn('重新读取',()=>reload(v=>v+1),'at9-link')),
          !d&&!issue&&box('at9-subtle','正在读取任务…'),
          compact&&d&&box('at9-subtle',[p.model,metrics(p),d.status===p.status?callState:statusName(d.status)].filter(Boolean).join(' · ')),
          compact&&p.stats?.error&&box('at9-error',p.stats.error),
          compact&&p.progress?.length>0&&h('details',{className:'at19-progress',open:currentRun(p.status)||undefined},
            h('summary',null,'关键进展 · '+p.progress.length),...p.progress.map((x,i)=>h('div',{key:i},
              h('time',{title:format(x.time)},tick(x.time)),x.text))),
          d&&(!compact||stages.length>1)&&box('at9-progress',
            stages.length>0&&box('at9-row',span('at9-fill',d.collab?.paused?'已请求暂停':assignments.length?'成员分工':'执行步骤'),
              h('strong',null,done+' / '+stages.length)),
            stages.length>0&&h('progress',{value:done,max:stages.length,'aria-label':'已完成分工'}),
            ...stages.map(n=>h('div',{key:n.slot,className:'at9-step'},
              box('at9-row',span('at9-dot '+n.state),h('b',{className:'at9-fill'},n.claimed===false?'待认领':n.name),span('at9-subtle',stepState(n))),
              n.todo&&box('at9-small',n.todo),
              metrics(n)&&box('at9-subtle',metrics(n)),failureOf(n)&&box('at9-error',failureOf(n)))),
            !stages.length&&box('at9-subtle',statusName(d.status))),
          waiting&&box('at9-approval',
            h('strong',null,waiting.title),box('at9-plain',waiting.details),
            data.canPost&&box('',h('input',{type:'text',value:memo,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',onChange:e=>setMemo(e.target.value)}),
              box('at9-row',btn('批准',()=>post(true),'at9-primary',busy),btn('拒绝',()=>post(false),'at9-action',busy)))),
          data.group&&d?.status==='running'&&data.canPost&&box('at9-approval',
            h('input',{type:'text',value:extra,onChange:e=>updateExtra(e.target.value),maxLength:4000,disabled:busy,
              placeholder:'补充给 '+p.name+' 的要求','aria-label':'补充要求'}),
            box('at9-links',btn('补充要求',()=>manage('intervene'),'at9-primary',busy||!extra.trim()),
              btn(stopping?'确认停止':'停止执行',()=>stopping?manage('stop'):confirmStop(true),'at9-link',busy),
              stopping&&btn('取消',()=>confirmStop(false),'at9-link',busy))),
          reply?.text&&(compact||p.kind!=='mention')&&h('details',{className:'at9-result',open:compact||undefined},
            h('summary',null,compact?'执行结果':reply.name+' · '+(reply.phase||'回复')),box('at9-plain',reply.text)),
          box('at9-links',d&&btn('高级工作台',()=>openWork(sid,{thread:p.thread,routeSession:isWorkspace(data)?sid:undefined}),'at9-link'),
            p.sessionId&&btn('原始会话',()=>ctx.uiWorkspace.openSession(p.sessionId),'at9-link')))
      }
      const codeHint='Git 从 HEAD 创建副本，不含未提交的更改。非 Git 目录使用受限副本。成员仅能用授权的文件工具和队内通信。请先授权 edit 或 write。可自行运行测试，检查差异后手动合入。'
      const trustHint='只对可信项目启用。本机会在临时目录运行含成员改动的 Node 代码，可能访问网络。不会安装依赖。启用后仅验证通过的版本可合入。'
      const repairHint='失败时自动返工并复测一次'
      const option17=(label,on,change,busy,cls,aria=label)=>h('label',null,h('input',{type:'checkbox',className:cls,'aria-label':aria,
        checked:!!on,disabled:busy,onChange:e=>change(e.target.checked)}),label)
      const codeChoice=(item,update,busy,label='代码任务')=>box('at12-choice',
        option17('代码任务 · 独立副本',item.code,code=>update({code,verify:undefined}),busy,'at12-code',label),
        item.code&&box('at9-subtle',codeHint),
        item.code&&box('at17-options',
          option17('交付后自动构建与测试',item.verify,yes=>update({verify:yes?'once':undefined}),busy,'at17-auto'),
          item.verify&&box('at9-subtle',trustHint),
          item.verify&&option17(repairHint,item.verify==='repair',yes=>update({verify:yes?'repair':'once'}),busy,'at17-repair'),
          item.verify==='repair'&&box('at9-subtle','按最后写入记录或唯一有写入权限的成员返工，可能消耗额外模型额度。')))
      const changeNames={added:'新增',modified:'修改',deleted:'删除'}
      const sourceStates={ready:'待合入',applied:'已合入',rolledback:'已撤销'}
      // A preview is valid in this task and run only. Rendering a diff must
      // never invoke the host markdown renderer, link handlers or HTML.
      function SourceReview({sid,data,busy,act}){
        const t=data.currentTask,d=data.detail
        const [preview,setPreview]=useState(null),[intent,ask]=useState(''),[issue,report]=useState('')
        const [note,write]=useState(''),[loading,wait]=useState(''),[reviewed,mark]=useState(false)
        const files=preview?.files||[],checks=preview?.checks||[],conflicts=preview?.conflicts||[]
        const conflict=conflicts.length>0||files.some(f=>f.conflict)
        const failed=checks.some(c=>c.ok!==true)
        const rollback=preview?.state==='applied'
        const ready=preview?.state==='ready'||preview?.state==='rolledback'
        const action=rollback?'sourceRollback':'sourceApply'
        const label=rollback?'撤销合入':'合入工作区'
        const canRead=!data.denied&&!t.archived&&!data.pending&&data.active!==false&&!t.queued&&
          !['running','recovering'].includes(t.status)
        const allowed=!!(canRead&&mayPost(data)&&t.status==='done'&&
          d.status==='done'&&!t.queued&&!t.paused&&!d.waiting)
        const validation=t.validation||preview?.validation
        const checking=validation?.state==='running'
        const accepted=!validation||validation.current&&validation.state==='passed'&&validation.revision===preview?.revision
        const [repair,allowRepair]=useState(false)
        const [used,consume]=useState(null)
        const canVerify=allowed&&!rollback&&ready&&reviewed&&!conflict&&!preview.truncated&&!!preview.verify?.ticket&&used!==preview.verify.ticket
        const validate=cancel=>act(async()=>{
          if(cancel?!checking:!canVerify||intent!=='verify')return
          ask('');report('')
          try{
            const scope={session:sid,thread:t.thread,run:t.run,windowRevision:archiveVersion(t),confirmed:true}
            if(cancel)await api('sourceCancel',{...scope,checkId:validation.id})
            else{
              consume(preview.verify.ticket)
              await api('sourceVerify',{...scope,mode:repair?'repair':'once',ticket:preview.verify.ticket,revision:preview.revision})
            }
          }catch(e){report((e.message||'验证未启动')+' 请刷新差异。')}
        })
        const reports=d.verifications||[]
        const tone=v=>v.state==='passed'?'at17-ok':v.state==='running'||v.state==='pending'?'at9-subtle':'at9-error'
        const reportBlock=(v,i)=>h('details',{key:v.id,className:'at17-record',open:i===0},
          h('summary',null,'第 '+v.round+' 轮 · 记录 #'+v.id+(i?' · '+v.summary:'')+(v.ended?' · '+format(v.ended):'')),
          ...v.steps.map((s,k)=>h('div',{key:k,className:'at17-step'},
            box('at9-row',h('strong',null,s.name),span(s.ok?'at17-ok':'at9-error',s.ok?'通过':s.issue),
              span('at9-subtle',s.elapsed!=null?s.elapsed+' ms':'',s.total!=null?' · '+s.passed+' / '+s.total+' 通过':'')),
            h('code',null,s.command),
            s.log&&h('details',null,h('summary',null,'查看输出'),h('pre',{className:'at12-diff'},s.log)))))
        const validationBox=(validation||reports.length>0||preview?.verify&&!rollback)&&box('at17-results',
          box('at9-row',h('strong',null,'构建与测试'),
            validation&&span(tone(validation),validation.current?validation.summary:'旧版本记录'),
            checking&&btn('取消验证',()=>validate(true),'at9-link at17-cancel',busy)),
          ...reports.map(reportBlock),
          validation&&preview&&ready&&!checking&&!accepted&&box('at9-subtle','当前版本还没有通过验证，合入已锁定。'),
          ready&&!checking&&preview.verify?.issue&&box('at9-subtle',preview.verify.issue),
          canVerify&&!checking&&preview.verify?.commands&&box('at9-subtle',...preview.verify.commands.map((cmd,k)=>h('code',{key:k},cmd))),
          canVerify&&!checking&&(intent==='verify'?
            box('at9-approval',trustHint,
              d.collab?.canRework&&option17(repairHint,repair,allowRepair,busy,'at17-again'),
              repair&&box('at9-subtle','将提交一次局部返工，产生额外模型调用。'),
              box('at9-links',btn('确认运行',()=>validate(false),'at9-primary at17-confirm',busy),btn('取消',()=>ask(''),'at9-link',busy))):
            btn('构建与测试',()=>{allowRepair(false);ask('verify')},'at9-action at17-verify',busy)),
          ready&&!checking&&used&&used===preview.verify?.ticket&&box('at9-subtle','再次运行前请刷新差异。'))
        const canCommit=allowed&&reviewed&&!!preview?.revision&&files.length>0&&!conflict&&!preview.truncated&&
          (rollback||ready&&!failed&&accepted&&!checking&&!usedPending())
        function usedPending(){return used&&used===preview?.verify?.ticket&&(!validation||validation.id===preview.validation?.id)}
        const request=name=>act(async()=>{
          const read=name==='sourcePreview'
          if(!canRead||!read&&(!canCommit||intent!==name||name!==action))return
          ask('');wait(name);report('');mark(false)
          try{
            const result=await api(name,{session:sid,thread:t.thread,run:t.run,
              ...read?{}:{revision:preview.revision,confirmed:true}})
            if(!['git','copy'].includes(result?.kind)||!Object.hasOwn(sourceStates,result.state)||
              !Array.isArray(result.files)||!Array.isArray(result.conflicts)||!Array.isArray(result.checks)||
              !result.revision||!read&&result.state!==(rollback?'rolledback':'applied'))
              throw Error('无法核对此次操作的状态。')
            setPreview(result);mark(read)
          }catch(e){setPreview(null);report((e.message||'操作未完成。')+' 请重新预览差异，核对工作区状态。')}
          finally{wait('')}
        })
        const tests=(d.stages||[]).filter(s=>typeof s.result==='string'&&s.result.trim()&&(!s.run||s.run===t.run))
        const fileRow=(f,i)=>h('details',{key:f.path,className:'at12-file',open:!!f.conflict||i===0&&files.length===1},
          h('summary',null,span('at9-role',changeNames[f.status]||'变更'),f.path,f.conflict&&span('at9-error',' · 冲突')),
          f.conflict&&box('at9-error',f.conflict),
          f.diff?h('pre',{className:'at12-diff',tabIndex:0,'aria-label':f.path+' 的差异'},f.diff):box('at9-subtle','此文件没有可显示的文本差异。'))
        return h('section',{className:'at12-source','aria-label':'代码任务'},
          box('at9-row',h('strong',null,'代码副本',preview&&' · '+sourceStates[preview.state]),
            btn(loading==='sourcePreview'?'读取中…':preview?'刷新差异':'预览差异',()=>request('sourcePreview'),'at9-action at12-preview',busy||!!loading||!canRead||checking)),
          !preview&&validationBox,
          !canRead&&box('at9-subtle',t.archived?'请先恢复归档任务。':t.queued||currentRun(t.status)?'执行结束后可预览差异。':'请回到当前工作区查看。'),
          !preview&&box('at9-subtle',codeHint),
          issue&&h('div',{className:'at9-error',role:'alert'},issue),
          preview&&h(React.Fragment,null,
            box('at9-subtle',(preview.kind==='git'?'Git · HEAD':'受限副本')+(preview.base?' · '+preview.base.slice(0,12):'')+' · '+files.length+' 个文件'),
            preview.source&&h('details',{className:'at9-subtle'},h('summary',null,'查看副本目录与基线'),box('at9-plain',preview.source),preview.base&&h('code',null,preview.base)),
            conflict&&box('at9-error','存在冲突，请先核对工作区中的更改。',...conflicts.map((v,i)=>h('div',{key:i},v))),
            preview.truncated&&box('at9-error','差异未完整显示，请缩小改动范围后重新预览。'),
            files.length?box('at12-files',...files.map(fileRow)):box('at9-subtle','当前没有文件变更。'),
            box('at12-checks',
              h('strong',null,'JS / JSON 静态语法检查'),
              !checks.length&&box('at9-subtle','没有可用的语法检查结果。'),
              ...checks.map((c,i)=>h('div',{key:i,className:c.ok===true?'at9-subtle':'at9-error'},
                c.ok===true?'通过 · ':'未通过 · ',c.path,c.message&&' · '+c.message)),
              failed&&!rollback&&box('at9-error','修复语法错误并重新预览后才能合入。')),
            validationBox||box('at9-subtle','语法检查不包含项目测试。可自行在副本中运行测试。'),
            tests.length>0&&h('details',{className:'at9-result'},h('summary',null,'成员报告 · '+tests.length+' 条'),
              ...tests.map((s,i)=>h('details',{key:s.slot||i,className:'at9-result'},
                h('summary',null,[s.name,s.phase].filter(Boolean).join(' · ')||'步骤 '+(i+1)),box('at9-plain',s.result)))),
            box('at9-form at12-note',h('label',null,'测试记录（仅本窗口）',
              h('textarea',{rows:2,maxLength:4000,'aria-label':'测试记录',placeholder:'尚未记录。可填写测试命令及实际结果。',value:note,onChange:e=>write(e.target.value)}))),
            !allowed&&box('at9-subtle',t.archived?'此任务已归档。恢复任务后才可操作。':
              t.status==='done'?'当前任务只可查看。':'任务完成后才能合入工作区。'),
            rollback&&box('at9-subtle','继续开发前，请先撤销合入，或另建代码任务。'),
            !reviewed&&box('at9-subtle','再次操作前，请刷新差异。'),
            allowed&&(ready||rollback)&&files.length>0&&(intent===action&&canCommit?
              box('at9-approval',
                h('strong',null,rollback?'确认撤销这次合入？':'确认将这些更改写入工作区？'),
                box('at9-small',directoryName(data)+' · '+files.length+' 个文件'),
                box('at9-subtle',rollback?'将恢复合入前的文件。':'将按预览新增、修改或删除原目录中的文件。'),
                box('at9-links',btn(rollback?'确认撤销':'确认合入',()=>request(action),'at9-primary at12-confirm',busy||!!loading),
                  btn('取消',()=>ask(''),'at9-action at12-cancel',busy||!!loading))):
              btn(loading?'处理中…':label,()=>ask(action),'at9-action at9-wide '+(rollback?'at12-rollback':'at12-apply'),busy||!!loading||!canCommit))))
      }
      const taskRecord=(t,item)=>(!item.thread||item.thread===t.thread)&&(!item.run||item.run===t.run)
      const stageKey=s=>s.stageSlot||s.slot
      const stageName=s=>s.claimed===false?'待认领':s.name||s.phase||'成员'
      const stageStatus=(s,paused=false)=>{
        const hold=(paused&&s.state==='pending'||s.held)&&!['stopping','stopped'].includes(s.state)
        const label=s.archived?'已归档':s.state==='stopping'?'停止中':s.state==='stopped'?'已停止':s.state==='cancelled'?'已取消':
          paused&&s.state==='pending'&&s.claimed!==false?'已暂停':stepState(s)
        return span('at14-status '+(hold?'hold':s.state),label)
      }
      // Dependencies use stable assignment slots, never a mutable assignee or
      // an attempt id. Old plans only have labels, so reject ambiguous matches.
      function taskLayout(rows,width){
        const entries=rows.map(s=>({s,parents:[],children:[]}))
        const slots=new Map(entries.map(e=>[e.s.slot,e]))
        const labels=new Map(),levels=[],pending=new Set(entries)
        let missing=0
        for(const e of entries){
          const name=e.s.claimed===false?'待认领（原 '+e.s.name+'）':e.s.name
          if(name)labels.set(name,labels.has(name)?null:e)
        }
        for(const e of entries){
          const stable=Array.isArray(e.s.depends)
          for(const id of new Set(stable?e.s.depends:e.s.after||[])){
            const parent=(stable?slots:labels).get(id)
            if(!parent||parent===e){missing++;continue}
            e.parents.push(parent)
          }
        }
        while(pending.size){
          const next=[...pending].filter(e=>e.parents.every(p=>!pending.has(p)))
          // Keep broken legacy plans readable without inventing an order.
          if(!next.length)for(const e of pending){
            missing+=e.parents.filter(p=>pending.has(p)).length
            e.parents=e.parents.filter(p=>!pending.has(p))
            next.push(e)
          }
          for(const e of next){
            pending.delete(e);e.level=levels.length+1
            for(const p of e.parents)p.children.push(e)
          }
          levels.push(next)
        }
        const nodes=levels.flat(),cols=Math.max(1,Math.floor((width-14)/119)),height=52
        let y=10,row=0
        for(const layer of levels){
          // Balance rows of wide parallel levels. Overflow stays vertical even
          // inside a narrow DSH split, with a rail reserved on each side.
          const size=Math.ceil(layer.length/Math.ceil(layer.length/cols))
          for(let pos=0;pos<layer.length;pos+=size){
            const group=layer.slice(pos,pos+size),cell=(width-18)/group.length
            for(const [i,e] of group.entries())Object.assign(e,{row,x:9+(i+.5)*cell,y,w:Math.min(308,cell-8),h:height})
            row++;y+=height+(pos+size<layer.length?14:26)
          }
        }
        const edges=[]
        for(const to of nodes)for(const from of to.parents){
          const x=from.x,top=from.y+height,tx=to.x,end=to.y-2
          let path='M'+x+' '+top
          if(to.row===from.row+1)path+=' C'+x+' '+(top+15)+' '+tx+' '+(end-15)+' '+tx+' '+end
          else{
            // Route long edges outside the boxes in intervening rows.
            const rail=x+tx<=width?6:width-6,dir=rail<x?1:-1
            path+=' v2 q0 5 '+(-5*dir)+' 5 H'+(rail+5*dir)+' q'+(-5*dir)+' 0 '+(-5*dir)+' 5 V'+(end-13)+
              ' q0 5 '+(5*dir)+' 5 H'+(tx-5*dir)+' q'+(5*dir)+' 0 '+(5*dir)+' 5 V'+end
          }
          edges.push({from,to,d:path+' m-3 -4 3 4 3 -4'})
        }
        return {nodes,slots,edges,missing,width,height:y-16,depth:levels.length}
      }
      const clockTime=v=>v?new Date(v).toLocaleTimeString('zh-CN',{hour12:false}):''
      const recordDate=v=>v?stamp(v)+' '+clockTime(v):''
      const stageFields=items=>h('dl',{className:'at14-stats'},...items.filter(([,v])=>!!v).map(([name,v])=>
        h(React.Fragment,{key:name},h('dt',null,name),h('dd',null,v))))
      const fold=(key,title,count,...children)=>h('details',{className:'at14-fold at14-'+key},
        h('summary',null,title,count!=null&&span('at9-count',count)),...children)
      const reportOf=s=>h(React.Fragment,null,
        s.result&&box('at14-record',s.result),s.resultTruncated&&box('at9-subtle','正文仅显示部分内容，可到成员会话查看完整结果。'))
      const toolLabels={running:'调用中',done:'已完成',failed:'调用失败',denied:'已拒绝',interrupted:'已中断'}
      const readTools=['read','read_image','glob','grep'],writeTools=['write','edit']
      const safeLocalPath=path=>typeof path==='string'&&!!path&&!/^(?:[\\/]|~)|[:\u0000-\u001f]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)
      function stageCalls(t,d,s){
        const calls=(d.tools||[]).filter(e=>taskRecord(t,e)&&e.agent===s.agent&&e.slot===stageKey(s))
        if(calls.length)return calls
        // Unversioned audits can span multiple runs in the same task. Only
        // attribute a tool inside this exact, recorded execution interval.
        const {started,ended,elapsedMs}=s.stats||{},end=ended??(started+elapsedMs)
        if(!started||!Number.isFinite(end))return []
        const actions={'调用工具':'已调用','工具完成':'已完成','拒绝工具':'已拒绝','工具未成功':'调用失败'}
        return (d.audit||[]).flatMap(e=>{
          if(!taskRecord(t,e)||e.ts<started||e.ts>end||!e.ts||!Object.hasOwn(actions,e.action)||
            ![s.agent,s.name].includes(e.actor)||!e.actor)return []
          const name=String(e.detail||'').match(/^[a-zA-Z_][\w.-]{0,119}(?=\s|$)/)?.[0]
          return name?[{name,started:e.ts,audit:actions[e.action]}]:[]
        })
      }
      function callLog(calls){
        if(!calls.length)return box('at9-subtle','这个步骤暂无工具记录。')
        return h('ol',{className:'at14-calls'},...calls.map((e,i)=>h('li',{key:i},
          box('at9-row',h('time',null,clockTime(e.started)),h('code',{className:'at9-fill'},e.name),
            span(['failed','denied','interrupted'].includes(e.state)?'at9-error':'at9-subtle',e.audit||toolLabels[e.state]||'待核对')),
          e.started&&e.ended&&span('at9-subtle',elapsed(e.ended-e.started)),
          e.state!=='denied'&&(readTools.includes(e.name)||writeTools.includes(e.name))&&safeLocalPath(e.path)&&box('at9-subtle',e.path))))
      }
      function stageRecord(t,d,s){
        const calls=stageCalls(t,d,s)
        return h('details',{className:'at14-fold',key:s.slot,'data-stage':s.slot},
          h('summary',null,[s.round&&'第 '+s.round+' 轮',s.version&&'第 '+s.version+' 版',s.name,s.phase].filter(Boolean).join(' · '),' ',stageStatus(s)),
          box('at9-subtle',[recordDate(s.stats?.started||s.ts),metrics(s),s.attempt&&'尝试 '+s.attempt+' 次'].filter(Boolean).join(' · ')),
          s.todo&&box('at9-plain',s.todo),failureOf(s)&&box('at9-error',failureOf(s)),reportOf(s),
          calls.length>0&&fold('tools','工具记录',calls.length,callLog(calls)))
      }
      const mailKinds={support:'求助',question:'提问',followup:'追问',answer:'答复'}
      function taskDialogues(letters){
        const groups=new Map()
        for(const m of letters){
          const key=JSON.stringify([m.round,m.dialogId||m.replyTo||m.mailId||m.seq||m.time])
          if(!groups.has(key))groups.set(key,[])
          groups.get(key).push(m)
        }
        return [...groups.entries()].reverse().map(([key,items])=>{
          const first=items[0],last=items.at(-1)
          const turns=Math.max(0,...items.map(m=>m.turn||0))
          return h('details',{key,className:'at14-thread','data-dialog':first.dialogId},
            h('summary',null,[first.round&&'第 '+first.round+' 轮',
              (first.name||'成员')+' → '+(first.to||'成员'),first.intent==='support'?'求助':'讨论',turns>1&&turns+' 轮问答',
              last.delivery].filter(Boolean).join(' · ')),
            h('ol',{className:'at14-letters'},...items.map((m,i)=>{
              const type=m.intent||(m.replyTo?'answer':'question')
              return h('li',{className:type,key:m.seq||m.mailId||i},
                box('at14-by',span('at9-role',(m.turn?'第 '+m.turn+' 问 · ':'')+(mailKinds[type]||'消息')),
                  h('strong',null,m.name||'成员',m.to&&' → '+m.to),h('time',null,tick(m.time))),
                box('at9-plain',m.text),m.delivery&&box('at9-subtle',m.delivery,m.deliveryReason&&' · '+m.deliveryReason))
            })))
        })
      }
      function stageDetails({data:tdata,files,letters,download},entry,select,controls,heading){
        const t=tdata.currentTask,d=tdata.detail,s=entry.s,stats=s.stats||{}
        const calls=stageCalls(t,d,s)
        const observed=names=>[...new Set(calls.filter(e=>e.state==='done'&&names.includes(e.name)&&safeLocalPath(e.path))
          .map(e=>e.path))].join('\n')
        const directory=safeLocalPath(s.outputPath)&&s.outputPath.replace(/\/+$/,'')
        const artifacts=directory?files.filter(f=>f.path.startsWith(directory+'/')):[]
        // A stable assignment may pass through several people. A replacement
        // only inherits the earlier evidence, never the previous worker's mail.
        const history=(d.stageHistory||[]).filter(r=>taskRecord(t,r)&&r.slot!==stageKey(s)&&
          r.phase==='执行任务'&&(r.assignmentSlot?r.assignmentSlot===s.slot:
            r.slot===s.slot||r.version&&r.slot===s.slot.replace(/-\d+$/,'-'+r.version))).reverse()
        const matches=(id,slot,version)=>!!id&&s.agent===id&&(!slot||s.slot===slot)&&(!version||s.version===version)
        const mail=letters.filter(m=>matches(m.agentId,m.fromSlot,m.fromVersion)||matches(m.toId,m.toSlot,m.toVersion))
        const peers=mail.filter(m=>m.kind==='peer'),other=mail.filter(m=>m.kind!=='peer'&&m.text!==s.result)
        const route=(title,items)=>items.length>0&&box('at14-route',span('at9-subtle',title),
          ...items.map(e=>h('button',{type:'button',className:'at9-link',key:e.s.slot,title:e.s.todo||e.s.phase,
            onClick:()=>select(e)},stageName(e.s))))
        return h('section',{className:'at14-inspector','aria-label':'步骤详情',key:stageKey(s)},
          h('div',{className:'at14-title',ref:heading},
            h('strong',null,s.claimed===false?'待认领 · 原 '+s.name:stageName(s)),stageStatus(s,d.collab?.paused),
            h('button',{type:'button',className:'at9-icon at14-close',title:'收起步骤','aria-label':'收起步骤',onClick:()=>select(null)},glyph('x'))),
          box('at9-plain',s.todo||s.phase),
          failureOf(s)&&box('at9-error',failureOf(s)),
          s.archived&&box('at9-subtle','前一轮的交付，仅供查阅。'),
          s.state==='stopping'&&box('at9-subtle','正在等待原请求退出。其他独立步骤继续执行。'),
          s.state==='stopped'&&box('at9-subtle','此步骤已停止，依赖它的步骤将等待重试或改派。'),
          s.held&&box('at9-subtle','当前请求会正常结束，恢复后再安排后续工作。'),
          controls,
          route('依赖',entry.parents),route('下游',entry.children),
          stageFields([['执行记录',[s.round&&'第 '+s.round+' 轮',s.version&&'第 '+s.version+' 版',s.attempt&&'尝试 '+s.attempt+' 次'].filter(Boolean).join(' · ')],
            ['模型',[s.provider,s.model].filter(Boolean).join(' / ')],['开始',recordDate(stats.started)],['结束',recordDate(stats.ended)],
            ['耗时',elapsed(stats.elapsedMs)],['用量',tokensLabel(stats.tokens)]]),
          (s.result||s.resultTruncated)&&fold('result','执行结果',null,reportOf(s)),
          fold('tools','工具记录',calls.length,callLog(calls),
            calls.some(e=>e.audit)&&box('at9-subtle','旧记录来自执行时段内的审计事件。'),
            d.tools?.length>=100&&box('at9-subtle','仅包含本次运行最近 100 条工具记录。')),
          fold('scopes','读写范围',null,
            stageFields([['计划写入',s.writeScopes?.join('\n')||'未声明'],['读取记录',observed(readTools)||'暂无记录'],
              ['写入记录',observed(writeTools)||'暂无记录'],['交付目录',directory]]),
            s.conflicts?.length>0&&box('at9-error','写入范围重叠，将错开执行。',...s.conflicts.map((v,i)=>h('div',{key:i},v))),
            box('at9-subtle','计划范围仅用于排期。读写记录只列出已成功调用的本地文件工具路径。')),
          fold('files','交付文件',artifacts.length,artifacts.length?box('at10-files',...artifacts.map(download)):
            box('at9-subtle',directory?'本版交付目录内尚无文件。':'未记录专属目录，请查看下方的任务文件。')),
          fold('history','历史版本',history.length,history.length?history.map(r=>stageRecord(t,d,r)):box('at9-subtle','暂无更早版本。')),
          fold('dialogs','成员消息',peers.length+other.length,...taskDialogues(peers),
            ...other.map((m,i)=>h('details',{key:m.seq||i,className:'at14-thread'},h('summary',null,
              [m.kind==='user'?'我':m.name||'成员',m.to&&'→ '+m.to,m.delivery||m.phase,tick(m.time)].filter(Boolean).join(' ')),
              box('at9-plain',m.text),m.deliveryReason&&box('at9-subtle',m.deliveryReason))),
            !peers.length&&!other.length&&box('at9-subtle','暂无成员往来。')))
      }
      const stageOps={stop:'停止此步骤',retry:'重试此步骤',assign:'改派',claim:'认领',scopes:'修改写入范围',rework:'局部返工'}
      function useStageControls({data,base,busy,act,allow},entry,layout){
        const [form,edit]=useState(null),[feedback,report]=useState(null),live=useRef(null)
        const s=entry?.s,t=data.currentTask,d=data.detail,c=d.collab||{}
        const editable=!!(s&&!s.archived&&s.phase==='执行任务'&&s.agent&&allow&&!t.queued&&c.enabled&&
          c.round!=null&&c.revision!=null&&base.windowRevision!=null&&t.status!=='recovering')
        const stopped=s?.state==='stopped',pending=s?.state==='pending'&&s.canAssign&&!s.attempt
        const ids=stopped&&s.canReassign?s.workerCandidates:pending?s.candidates:null
        const candidates=data.members.filter(a=>a.enabled&&!a.isLeader&&a.id!==data.leader&&ids?.includes(a.id))
        const identity=JSON.stringify([base.session,base.thread,base.run,s?.slot])
        const signature=JSON.stringify([identity,base.windowRevision,c.round,c.revision,s?.agent,s?.stageSlot,s?.revision,
          s?.version,s?.held,s?.claimed,s?.state,editable,s?.canAssign,s?.canStop,s?.canRetry,s?.canReassign,c.canPause,c.canRework,
          t.status,s?.attempt,candidates.map(a=>[a.id,a.name])])
        onLayout(()=>{
          live.current={signature,form}
          return ()=>{live.current=null}
        },[signature,form])
        useEffect(()=>{edit(null);report(null)},[identity,editable])
        if(!s)return null
        const active=s.state==='running',held=s.held
        const claim=s.claimed===false,assign=claim?'claim':'assign'
        const canHold=c.canPause&&!claim&&(active||s.state==='pending'||held&&s.state==='done')
        const canRework=c.canRework&&!claim&&s.state==='done'&&t.status==='done'&&!layout.missing
        const possible={hold:canHold,stop:active&&s.canStop,retry:stopped&&s.canRetry,assign:!claim&&candidates.length>0,
          claim:claim&&pending&&candidates.length>0,scopes:pending,rework:canRework}
        const opened=form?.identity===identity&&editable?form:null
        const op=opened?.op,target=opened?.target,reason=opened?.text.trim()
        const stale=opened&&(opened.signature!==signature||!possible[op])
        const assigning=op==='assign'||op==='claim'
        const valid=!!opened&&!stale&&(!assigning||candidates.some(a=>a.id===target))&&(op!=='rework'||!!reason)
        const submit=action=>act(async()=>{
          if(!editable||!possible[action]||busy||live.current?.signature!==signature||live.current.form!==form||
            action!=='hold'&&(!valid||action!==op))return
          const params={...base,slot:s.slot,agent:s.agent}
          let name='worker'
          if(action==='hold'){name='hold';params.paused=!held}
          else if(action==='rework'){name='rework';params.text=reason}
          else{
            if(pending)name='control'
            params.op=action
            if(assigning)params.target=target
            if(action==='scopes')params.writeScopes=cleanRows(reason)
          }
          try{
            await api(name,params)
            edit(null);report({identity,text:action==='hold'?(held?'已解除此步骤的暂停。':'已请求暂停，当前调用会先完成。'):
              action==='stop'?'已请求停止，正在核对执行状态。':stageOps[action]+'已提交。'})
          }catch(e){report({identity,error:true,text:e.message||'操作未完成，请刷新后重试。'})}
        })
        const open=key=>{
          report(null)
          edit({identity,signature,op:key,target:'',text:key==='scopes'?(s.writeScopes||[]).join('\n'):''})
        }
        const action=(key,icon,title=stageOps[key])=>possible[key]&&btn(span('at9-row',glyph(icon),title),
          key==='hold'?()=>submit('hold'):()=>open(key),'at9-action at14-'+(key==='hold'?'pause':key==='scopes'?'edit-scope':key),busy)
        const downstream=new Set([entry])
        for(const e of downstream)for(const child of e.children)if(!child.s.archived)downstream.add(child)
        const exchange=op==='assign'&&pending&&layout.nodes.find(e=>!e.s.archived&&e.s.claimed!==false&&e.s.agent===target)
        return h(React.Fragment,null,
          editable&&Object.values(possible).some(Boolean)&&!opened&&box('at14-actions',
            action('hold',held?'play':'pause',held?'继续此步骤':'暂停此步骤'),
            action('stop','stop'),action('retry','reset'),action(assign,'team'),action('rework','reset'),action('scopes','folder')),
          opened&&box('at9-form at10-compose at14-form',
            h('strong',null,stageOps[op],' · ',stageName(s)),
            stale?box('at9-error','任务状态或分工已变化，请取消后重新核对。'):h(React.Fragment,null,
              op==='stop'&&box('at9-small','将中止当前请求，取消尚未处理的成员往来。已写入的文件保留，其他独立步骤继续。原请求退出后可重试或改派。'),
              (op==='retry'||op==='assign'&&stopped)&&box('at9-small','此步骤会重新执行，保留已写入的文件。请先核对是否存在重复写入风险。'),
              assigning&&h('label',null,'接手成员',opts([['','请选择成员'],...candidates.map(a=>[a.id,a.name])],target,
                id=>edit({...opened,target:id}),'接手成员')),
              exchange&&box('at9-small','两位成员将互换尚未开始的任务。'),
              op==='rework'&&box('at9-small','将重新执行 '+[...downstream].map(e=>stageName(e.s)).join('、')+' 的分工并重新验收，产生新的模型调用。'),
              op==='rework'&&t.code&&box('at9-subtle','如已合入工作区，请先撤销合入或新建代码任务。'),
              (op==='rework'||op==='scopes')&&h('label',null,op==='rework'?'返工要求':'计划写入的相对路径',
                h('textarea',{rows:3,maxLength:op==='rework'?4000:4816,'aria-label':op==='rework'?'返工要求':'写入范围',disabled:busy,
                  value:opened.text,onChange:e=>edit({...opened,text:e.target.value}),
                  placeholder:op==='rework'?'说明需要修改的内容和验收要求…':'每行一个文件或目录，最多 16 项'}))),
            box('at9-links',!stale&&btn('确认'+stageOps[op],()=>submit(op),'at9-primary at14-confirm',busy||!valid),
              btn('取消',()=>{edit(null);report(null)},'at9-action at14-cancel',busy))),
          feedback?.identity===identity&&h('div',{className:feedback.error?'at9-error':'at9-subtle',
            role:feedback.error?'alert':'status'},feedback.text))
      }
      function useTaskBoard(props){
        const {data,stages,plan,letters}=props,t=data.currentTask,d=data.detail,c=d.collab||{}
        const [width,size]=useState(320),[selected,pick]=useState(null),[full,expand]=useState(false)
        const surface=useRef(null),heading=useRef(null),focus=useRef(null)
        const [clipped,clip]=useState(true)
        const rows=plan.length?plan:stages,visible=rows.length>0
        const context=JSON.stringify([props.sid,t.thread,t.run])
        const layout=taskLayout(rows,width),entry=selected?.context===context?layout.slots.get(selected.slot):null
        const controls=useStageControls(props,entry,layout)
        onLayout(()=>{
          const el=surface.current
          if(!el)return
          const resize=()=>{
            if(el.clientWidth>0)size(el.clientWidth)
            if(!full&&el.clientHeight>0)clip(el.scrollHeight>el.clientHeight+1)
          }
          resize()
          if(typeof ResizeObserver==='undefined')return
          const observer=new ResizeObserver(resize)
          observer.observe(el)
          return ()=>observer.disconnect()
        },[visible,layout.height,full])
        onLayout(()=>{
          if(!entry)return
          focus.current?.scrollIntoView?.({block:'nearest',inline:'nearest'})
          heading.current?.scrollIntoView?.({block:'nearest',inline:'nearest'})
        },[selected?.slot,context])
        if(!visible)return null
        const select=e=>pick(e&&{context,slot:e.s.slot})
        const done=rows.filter(s=>s.state==='done').length,running=rows.filter(s=>s.state==='running').length
        const extra=(d.stageHistory||stages).filter(s=>taskRecord(t,s)&&plan.length&&s.phase!=='执行任务').reverse()
        const peers=letters.filter(m=>m.kind==='peer')
        const nodes=layout.nodes.map(e=>{
          const {s}=e,chosen=e===entry,related=entry&&(e.parents.includes(entry)||e.children.includes(entry))
          const title=[stageName(s),s.todo||s.phase,metrics(s),failureOf(s)].filter(Boolean).join(' · ')
          return h('button',{key:s.slot,type:'button',className:'at14-node'+(related?' related':''),title,
            'aria-expanded':chosen,'data-level':e.level,'data-slot':s.slot,'data-state':s.state,
            style:{left:100*(e.x-e.w/2)/width+'%',top:e.y,width:100*e.w/width+'%',height:e.h},
            ref:chosen?focus:null,onClick:()=>select(chosen?null:e)},
            span('at9-row',h('b',{className:'at9-fill at9-ell'},stageName(s)),stageStatus(s,c.paused)),
            span('at9-ell at14-todo',s.todo||s.phase))
        })
        const lines=layout.edges.map(({from,to,d})=>{
          const selected=entry&&(entry===from||entry===to)
          return h('path',{className:'at14-edge'+(selected?' active':''),key:JSON.stringify([from.s.slot,to.s.slot]),
            'data-from':from.s.slot,'data-to':to.s.slot,d})
        })
        const problems=rows.filter(s=>!s.archived&&['stopped','stopping','failed','invalid','blocked'].includes(s.state))
        return h('section',{className:'at9-progress at14-board','aria-label':'任务进度与依赖'},
          h('h3',null,glyph('branch'),plan.length?'任务拓扑':'执行步骤',c.round&&span('at9-subtle','第 '+c.round+' 轮'),
            span('at9-count','完成 '+done+' / '+rows.length)),
          h('progress',{value:done,max:rows.length,'aria-label':'已完成分工'}),
          box('at14-caption at9-subtle',
            span('',[layout.depth>1?layout.depth+' 层依赖':layout.missing?'依赖待核对':rows.length>1?'无前置依赖':'',
              running?running+' 项执行中':'',c.limit&&'并行上限 '+c.limit].filter(Boolean).join(' · ')),
            layout.height>205&&(full||clipped)&&btn(full?'收起全图':'展开全图',()=>expand(!full),'at9-link at14-expand')),
          h('div',{className:'at14-graph',ref:surface,tabIndex:0,role:'group','aria-label':'选择步骤查看详情，箭头指向下游',
            style:full?{maxHeight:'none'}:undefined},
            h('div',{className:'at14-map',style:{height:layout.height}},
              h('svg',{className:'at14-lines','aria-hidden':true,viewBox:'0 0 '+width+' '+layout.height,preserveAspectRatio:'none'},...lines),
              ...nodes)),
          layout.missing>0&&box('at9-error','有 '+layout.missing+' 条依赖无法核对，已隐藏相关连线。'),
          problems.length>0&&box('at14-route',span('at9-subtle','需关注'),
            ...problems.map(s=>h('button',{type:'button',className:'at9-link',key:s.slot,onClick:()=>select(layout.slots.get(s.slot))},
              stageName(s),stageStatus(s)))),
          entry?stageDetails(props,entry,select,controls,heading):box('at14-caption at9-subtle',
            layout.edges.length?'箭头指向下游，点击节点查看执行记录。':'点击节点查看执行记录。'),
          peers.length>0&&fold('dialogs','成员沟通',peers.length,...taskDialogues(peers)),
          extra.length>0&&fold('timeline','规划、答疑与验收',extra.length,...extra.map(s=>stageRecord(t,d,s))))
      }
      function WindowContent({sid,data,options,nav,busy,act,archive}){
        const t=data.currentTask,d=data.detail,c=d.collab||{},waiting=d.waiting
        const [adding,show]=useState(!!options?.supplement),[draft,write]=useState(''),[target,pick]=useState('')
        const [note,memo]=useState(''),[confirm,ask]=useState(''),[feedback,tell]=useState('')
        const input=useRef(null),pending=useRef(null),locked=useRef(null)
        const stamp=windowStamp(data),running=currentRun(t.status)
        const allow=!!stamp&&!t.archived&&mayPost(data)&&!data.pending&&data.active!==false&&
          d.id===t.thread&&d.run===t.run&&d.owner===data.team&&t.bindingId===data.bindingId&&(!t.session||t.session===sid)
        const base={session:sid,id:t.thread,...stamp}
        const toggle=value=>{
          show(value);tell('')
          if(value)requestAnimationFrame(()=>input.current?.focus())
        }
        useEffect(()=>{if(options?.supplement)toggle(true)},[nav,options?.supplement])
        useEffect(()=>{memo('');ask('')},[t.run,waiting?.slot,archiveVersion(t)])
        const post=(name,params)=>act(async()=>{
          await api(name,{...base,...params})
          ask('');memo('');tell(name==='hold'&&params.paused?'已请求暂停，执行中的调用会先完成。':'')
        })
        const follow=()=>act(async()=>{
          const text=draft.trim()
          if(!canFollow(data)||!text)return
          if(locked.current&&locked.current!==JSON.stringify(stamp))
            throw Error('任务或分工已变化。请核对要求后点击「沿用草稿」。')
          const body={...base,text,target:target||undefined}
          const signature=JSON.stringify(body)
          if(pending.current?.signature!==signature)pending.current={signature,id:newMessageId()}
          const res=await api('followTask',{...body,requestId:pending.current.id})
          if(res.thread!==t.thread)throw Error('未能核对本次补充，请刷新查看进度。')
          pending.current=null;locked.current=null;show(false);write('');pick('')
          tell(res.run!==t.run?'已提交新一轮任务。':'补充要求'+(res.delivery||'已提交')+'。')
        })
        const stages=(d.stages||[]).filter(s=>taskRecord(t,s)),plan=stages.filter(n=>n.phase==='执行任务')
        const targets=data.members.filter(a=>taskMember(data,a))
        const stale=locked.current&&locked.current!==JSON.stringify(stamp)
        const records=(d.messages||[]).filter(m=>taskRecord(t,m)&&m.run===t.run&&['reply','peer','notice','user','intervention'].includes(m.kind))
        const files=(d.files||[]).filter(f=>taskRecord(t,f)&&safeLocalPath(f.path))
        const download=f=>h('button',{className:'at9-link at9-row',key:f.path,type:'button',title:f.path+' · '+bytes(f.size),
          disabled:busy||f.size>16777216,onClick:()=>act(async()=>{
            const file=await api('download',{id:t.thread,path:f.path,session:sid})
            const el=document.createElement('a')
            const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}))
            el.href=url;el.download=file.name;el.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
          })},glyph('clip'),span('at9-ell',f.path),f.size>16777216?'超过 16 MB':'下载')
        const board=useTaskBoard({sid,data,base,allow,busy,act,stages,plan,files,letters:records,download})
        const letters=records.filter(m=>!stages.length||m.kind!=='peer').reverse()
        const latestReply=letters.find(m=>m.kind==='reply')
        const delivery=m=>h('details',{key:m.seq||m.time,className:'at9-result at10-letter'},
          h('summary',null,(m.kind==='notice'?'进度':m.kind==='user'||m.kind==='intervention'?'我':m.name||'成员')+
            (m.to?' → '+m.to:'')+' · '+(m.delivery||m.phase||tick(m.time))),
          box('at9-plain',m.text),m.deliveryReason&&box('at9-subtle',m.deliveryReason))
        return h('section',{className:'at10-window'},
          box('at9-row at10-summaryRow',span('at9-state '+t.status,taskState(t)),span('at9-subtle at9-ell',t.updated&&format(t.updated))),
          h('h2',null,t.title),
          t.queued&&box('at9-empty','等待前面的任务释放名额。当前并行上限 '+t.limit+' 项。'),
          t.archived?btn('恢复此任务',()=>archive(t),'at9-action at9-wide at10-archive',busy):
          allow&&box('at10-actions',
            canFollow(data)&&btn(adding?'收起补充':running?'补充要求':'继续任务',()=>toggle(!adding),'at9-primary at10-supplement',busy),
            c.canPause&&btn(c.paused?'解除暂停':'暂停任务',()=>post('hold',{paused:!c.paused}),'at9-action at10-hold',busy),
            running&&t.status!=='recovering'&&btn('停止',()=>ask('stop'),'at9-link at10-stop',busy),
            !running&&d.resumable&&btn('恢复执行',()=>ask('resume'),'at9-action at10-resume',busy),
            !running&&!t.queued&&btn('归档',()=>archive(t),'at9-link at10-archive',busy)),
          confirm&&allow&&box('at9-approval',
            confirm==='stop'?'确认停止这一项任务？已经写入的内容会保留。':'请先确认上一步没有重复写入的风险，再恢复未完成的步骤。',
            box('at9-links',btn(confirm==='stop'?'确认停止':'确认恢复',()=>post(confirm,{}),'at9-primary at10-execute',busy),
              btn('取消',()=>ask(''),'at9-action',busy))),
          feedback&&box('at9-subtle',feedback),
          adding&&canFollow(data)&&box('at9-form at10-compose',
            h('label',null,'交给谁',opts([['','本任务负责人'],...targets.filter(a=>a.id!==data.leader).map(a=>[a.id,'@'+a.name])],target,id=>{
              if(!locked.current)locked.current=JSON.stringify(stamp)
              pick(id)
            },'接收成员')),
            h('label',null,running?'补充要求':'继续本任务',h('textarea',{rows:4,ref:input,maxLength:running?4000:16000,
              value:draft,disabled:busy,'aria-label':'补充要求',placeholder:running?'补充本次执行的具体要求…':'输入下一轮的具体要求…',
              onChange:e=>{if(!locked.current)locked.current=JSON.stringify(stamp);write(e.target.value)}})),
            stale&&box('at9-error','分工或轮次已变，请重新核对。',
              btn('沿用草稿',()=>{locked.current=JSON.stringify(stamp);pick('');tell('已按当前轮次更新，请核对收件人。')},'at9-link')),
            btn(running?'发送补充':'开始下一轮',follow,'at9-primary at10-follow',busy||stale||!draft.trim()||!!target&&!targets.some(a=>a.id===target))),
          waiting&&box('at9-approval',h('strong',null,waiting.title),box('at9-plain',waiting.details),
            allow&&box('',h('input',{type:'text',value:note,disabled:busy,maxLength:3000,'aria-label':'审批备注',placeholder:'审批备注（可选）',
              onChange:e=>memo(e.target.value)}),
              box('at9-row',btn('批准',()=>post('approve',{slot:waiting.slot,yes:true,note}),'at9-primary at10-approve',busy),
                btn('拒绝',()=>post('approve',{slot:waiting.slot,yes:false,note}),'at9-action at10-reject',busy)))),
          t.code===true&&h(SourceReview,{key:[sid,t.thread,t.run,t.status,archiveVersion(t)].join('/'),sid,data,busy,act}),
          board,
          latestReply?.text&&box('at10-output',h('h3',null,t.status==='done'?'任务交付':'最新回复'),
            box('at9-subtle',latestReply.name,' · ',latestReply.phase||tick(latestReply.time)),
            box('at9-plain',latestReply.text)),
          files.length>0&&box('at10-files',h('h3',null,'任务文件',span('at9-count',files.length)),...files.map(download)),
          letters.some(m=>m!==latestReply)&&h('h3',null,'本轮消息'),
          ...letters.filter(m=>m!==latestReply).slice(0,12).map(delivery),
          letters.length>12&&btn('查看全部消息',()=>openWork(sid,{thread:t.thread,routeSession:sid}),'at9-link'))
      }
      // Only these user-reviewed fields can cross from a private draft to
      // createTask. Neither a chat transcript nor arbitrary plan keys belong here.
      function taskPayload(sid,data,item){
        const title=item.title.trim(),text=item.text.trim(),acceptance=item.acceptance?.trim()||''
        if(!text)throw Error('请填写任务说明。')
        if(/^[@＠]/.test(text))throw Error('主任务交给负责人分工。请用任务说明开头，稍后可在任务内点名成员。')
        if(title.length>100||acceptance.length>4000)throw Error('请将名称和验收要求分别精简至 100 和 4000 字以内。')
        if(text.length+(acceptance?acceptance.length+6:0)>16000)throw Error('任务说明和验收要求合计超过 16000 字，请精简。')
        return {session:sid,bindingId:data.bindingId,title:title||undefined,text,acceptance:acceptance||undefined,
          ...item.code===true?{code:true,...item.verify?{verify:item.verify}:{}}:{},approval:!!(data.approval||item.approval),confirmed:true}
      }
      function verifyCreated(result,sid,data,requestId){
        const task=result?.task
        if(!result?.thread||task?.sourceSession!==sid||task.thread!==result.thread||task.bindingId!==data.bindingId||
          result.team!==data.team||result.requestId&&result.requestId!==requestId)
          throw Error('未能核对任务，请先刷新列表。按原内容重试会沿用同一发送编号。')
      }
      // Retries use the same receipt even after re-opening this pane. The
      // plan id is the assistant turn, not the mutable position in the list.
      const transferId=async(planId,row,body)=>{
        if(!globalThis.crypto?.subtle||typeof TextEncoder==='undefined')return row.id
        const bytes=new TextEncoder().encode(JSON.stringify([planId,body]))
        const digest=await crypto.subtle.digest('SHA-256',bytes)
        return 'plan-'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
      }
      const planItem=(item={})=>({id:newMessageId(),title:typeof item.title==='string'?item.title:'',
        text:typeof item.text==='string'?item.text:'',acceptance:typeof item.acceptance==='string'?item.acceptance:'',code:false,approval:false})
      const reviewTask=(item,approval)=>box('at10-review',
        h('strong',null,item.title||item.text.slice(0,60)),box('at9-plain',item.text),
        item.acceptance&&box('at9-plain','验收要求\n'+item.acceptance),
        box('at9-subtle',(item.code?'代码副本':'普通任务')+' · '+(approval?'需人工审批':'按团队设置执行')),
        item.code&&item.verify&&box('at9-subtle','自动构建与测试'+(item.verify==='repair'?' · 失败时返工一次':'')+'。'+trustHint))
      const planHelp=()=>h('details',{className:'at13-help'},h('summary',null,'助手怎样拆解任务？'),
        '请让助手拆解任务，再点击「读取助手计划」。',
        h('code',null,'### 任务 1 · 核对月报\n- **说明** 逐项核对月报和销售台账，列出差异。\n- **验收** 每处差异注明日期、金额和来源。'))
      const sourceDrafts=new Map()
      // A root is a user request. Only the exact execution receipt is selectable.
      // Keep every sibling visible when its details are open.
      function CallTree({sid,data,selected,select,nav}){
        const [history,showHistory]=useState(false),[fold,setFold]=useState(()=>new Map())
        const target=useRef(null)
        const projects=new Map(data.projects.map(p=>[p.run,p]))
        const people=new Map(data.members.map(a=>[a.id,a]))
        const messages=new Map(),requests=new Map(),results=new Map(),notices=new Map()
        for(const m of data.group){
          messages.set(m.key,m)
          if(m.kind==='user')requests.set(m.run,m)
          if(m.kind==='reply')results.set(m.run,m)
        }
        for(const m of data.messages)if(m.kind==='notice')notices.set(m.run,m.text)
        const chains=data.callChains||[]
        const active=chains.filter(c=>c.nodes.some(n=>currentRun(projects.get(n.run)?.status)))
        const match=selected&&chains.find(c=>c.nodes.some(n=>n.run===selected))
        const visible=new Set([...active,chains[0],match].filter(Boolean))
        useEffect(()=>{
          if(!match)return
          const id=requestAnimationFrame(()=>target.current?.scrollIntoView?.({block:'nearest',inline:'nearest'}))
          return ()=>cancelAnimationFrame(id)
        },[selected,match?.key,nav])
        const leader=people.get(data.leader)
        const action={hand:'我交接',forward:'我转发',reply:'我回复',relay:'我接力',detached:'上级未记录'}
        const state=p=>p.status==='running'?
          (p.stats?.attempt>1?'重试中':p.accepted||p.stats?.state==='running'?'执行中':'等待接单'):
          ({blocked:'受阻',interrupted:'已中断',failed:'失败',history:'历史记录'}[p.status]||statusName(p.status))
        const caption=(text,cls='')=>text&&h('span',{className:'at19-caption at9-ell '+cls,title:text},text)
        const brief=text=>text.split(/\n\n(?:交给负责人|接力|转发|回复) · /)[0]
        const renderChain=c=>{
          const origin=messages.get(c.source)
          const children=new Map()
          let done=0,busy=0,problem=0,approval=0
          for(const n of c.nodes){
            const p=projects.get(n.run)
            if(!p)continue
            const parent=n.parent||(n.via==='dispatch'?'captain':'root')
            if(!children.has(parent))children.set(parent,[])
            children.get(parent).push(n)
            if(p.status==='done')done++
            else if(p.status==='approval')approval++
            else if(currentRun(p.status))busy++
            else if(p.status!=='history')problem++
          }
          const waitingForReply=run=>projects.get(run)?.status==='running'&&children.get(run)?.some(child=>
            child.via==='delegate'&&projects.get(child.run)?.status==='running')
          const waitingCount=c.nodes.filter(n=>waitingForReply(n.run)).length
          const callState=p=>waitingForReply(p.run)?'等待回复':state(p)
          const chosen=c===match&&projects.get(selected)
          const folded=fold.get(c.key)
          const expanded=!!chosen||(folded?.size===c.nodes.length?!folded.closed:visible.has(c))
          const toggle=()=>{
            if(chosen)select(null)
            setFold(prev=>new Map(prev).set(c.key,{size:c.nodes.length,closed:expanded}))
          }
          const summary=approval?approval+' 项待审批':waitingCount?(busy-waitingCount)+' 执行 · '+waitingCount+' 等待':
            busy?busy+' 项执行中':problem?problem+' 项需处理':done+' / '+c.nodes.length+' 完成'
          const tone=approval?'approval':busy?'running':problem?'blocked':done===c.nodes.length?'done':'history'
          const original=origin?.deleted?'此消息已移除':origin?.text||projects.get(c.nodes[0]?.run)?.title||'群内协作'
          const label=brief(original)
          const memberRow=(n,depth)=>{
            const p=projects.get(n.run),agent=people.get(p.member)
            const caller=projects.get(n.parent)
            const name=p.name||agent?.name||'原成员'
            const from=caller?.name||(p.sender?people.get(p.sender)?.name:'我')||'原成员'
            const fromText=action[n.via]||from+' @'
            const req=requests.get(n.run),progress=currentRun(p.status)&&p.progress?.at(-1)?.text
            const failure=['blocked','failed','interrupted','rejected'].includes(p.status)&&(p.stats?.error||notices.get(p.run))
            const title=req?.deleted?'此消息已移除':brief(req?.text||p.title||'')
            const latest=failure||progress||(!req||req.key!==c.source?title:'')
            const selectedRun=n.run===selected
            const model=p.model||agent?.model
            const waiting=waitingForReply(n.run)
            const status=callState(p)
            const callTitle=fromText+' '+name+' · '+status+'\n'+title
            return h('li',{key:n.run,'data-call-run':p.run,'data-call-parent':n.parent||'','data-call-state':p.status},
              h('button',{type:'button',className:'at19-call'+(selectedRun?' active':''),'aria-expanded':selectedRun,title:callTitle,
                'aria-label':fromText+' '+name+'，'+status+'，查看执行详情',ref:selectedRun?target:undefined,
                onClick:()=>select(selectedRun?null:p.run)},
                face({...agent,name},27),span('at19-body',
                  depth>5&&caption('上一级 · '+from),
                  span('at19-line',h('strong',{className:'at9-ell at19-name'},'@'+name),
                    action[n.via]&&span('at9-role',action[n.via]),
                    span('at19-status '+(waiting?'waiting':p.status),status),glyph(selectedRun?'down':'chev')),
                  caption(latest,failure?'at19-failure':progress?'at19-note':''),
                  span('at19-meta',model&&h('span',{className:'at19-model at9-ell',title:model},model),
                    metrics(p)&&span('at19-metrics',metrics(p))))),
              branch(n.run,depth+1))
          }
          const branch=(parent,depth)=>{
            const rows=children.get(parent)||[]
            const lead=parent==='root'&&c.captain&&leader
            if(!rows.length&&!lead)return null
            return h('ol',{className:'at19-list'+(depth===1?' at19-main':'')+(depth>5?' at19-deep':'')},
              lead&&h('li',{key:'captain','data-call-role':'leader'},
                box('at19-captain',face(leader,27),span('at19-body',span('at19-line',h('strong',{className:'at9-ell'},leader.name),
                  span('at9-role','负责人'),span('at19-summary','已派发 '+children.get('captain').length+' 项')))),
                branch('captain',depth+1)),
              ...rows.map(n=>memberRow(n,depth)))
          }
          const reply=chosen&&results.get(selected)
          const request=chosen&&requests.get(selected)
          const item=reply&&!reply.deleted?reply:request&&!request.deleted?request:null
          const source=origin&&!origin.mine&&origin.agent?people.get(origin.agent):null
          return h('section',{className:'at19-chain'+(busy||approval?' live':''),key:c.key},
            h('button',{type:'button',className:'at19-root','aria-expanded':expanded,onClick:toggle,title:label},
              source?face(source,26):h('img',{src:portraits.me,alt:'',width:26,height:26,style:{borderRadius:7}}),
              span('at19-body',span('at19-line',h('strong',{className:'at9-ell'},source?.name||'我'),
                h('time',{className:'at19-stamp',title:format(c.created)},stamp(c.created)===stamp(Date.now())?tick(c.created):format(c.created)),
                span('at19-status '+tone,summary),glyph(expanded?'down':'chev')),
              span('at19-message',label))),
            expanded&&branch('root',1),
            chosen&&box('at19-info',
              box('at9-row at19-detailHead',h('strong',{className:'at9-fill'},chosen.name+' · 执行详情'),
                item&&data.canPost&&h(GroupMenu,{sid,data,item,relayOnly:true,key:item.key}),
                h('button',{type:'button',className:'at9-icon','aria-label':'关闭执行详情',onClick:()=>select(null)},glyph('x'))),
              request&&!request.deleted&&box('at9-small',brief(request.text)),
              h(TaskView,{key:selected,sid,data,project:chosen,compact:true,callState:callState(chosen)})))
        }
        const earlier=chains.length-visible.size
        return h('section',{className:'at18-board at19-tree','aria-label':'群聊调用链'},
          box('at19-head',h('svg',{viewBox:'0 0 24 24','aria-hidden':true},h('path',{d:'M6 8v8c0 1.1.9 2 2 2h6M6 8v1c0 1.1.9 2 2 2h6'}),
            h('circle',{cx:6,cy:5,r:3}),h('rect',{x:14,y:8,width:7,height:5,rx:1.4}),h('rect',{x:14,y:16,width:7,height:5,rx:1.4})),
            h('strong',null,'调用链'),span('at9-count',chains.length),span('at9-fill'),
            earlier>0&&btn(history?'收起历史':'历史记录 · '+earlier,()=>showHistory(!history),'at9-link at19-history')),
          !chains.length&&box('at9-empty','在群里 @ 成员，或让负责人分工后，这里会显示调用关系和执行状态。'),
          ...chains.filter(c=>history||visible.has(c)).map(renderChain))
      }
      function WorkspacePane({sid,data,options,nav,hide}){
        const privateChat=data.kind==='assistant',window=data.kind==='task'
        const t=data.currentTask,allowed=!data.denied&&!data.pending&&data.active!==false
        const canCreate=!window&&allowed&&(privateChat?data.assistantEnabled!==false:data.canPost)
        const {tasks=[],receipts=[]}=data
        const [compose,setCompose]=useState(!!options?.compose),[confirm,setConfirm]=useState(null)
        const [probe,setProbe]=useState(false),[probing,checking]=useState(false)
        const [plan,changePlan]=useState(null),[mode,showPanel]=useState(''),[overview,setOverview]=useState(null)
        const draftKey=JSON.stringify([sid,data.team,data.bindingId])
        const [draft,setDraft]=useState(()=>sourceDrafts.get(draftKey)||{title:'',text:'',approval:false,code:false})
        const [assets,setAssets]=useState({})
        const docs=useRef(null),images=useRef(null),scroll=useRef(null)
        const [busy,setBusy]=useState(false),[issue,report]=useState(''),[selected,select]=useState(options?.run)
        const [showArchive,expand]=useState(false),[all,more]=useState(false)
        const pending=useRef(null),form=useRef(null),lock=useRef(false),mounted=useRef(true)
        useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
        useEffect(()=>{
          if(options?.compose){setCompose(true);setConfirm(null);showPanel('')}
          if(options?.compose&&options?.seed)edit({text:[draft.text,options.seed].filter(Boolean).join('\n')})
          if(options?.run){select(options.run);setCompose(false)}
        },[nav,options?.compose,options?.run,options?.seed])
        useEffect(()=>{if(compose)form.current?.focus()},[compose,confirm])
        useEffect(()=>{if(scroll.current&&(!data.group||compose||mode||options?.message))scroll.current.scrollTop=0},[data.group?null:selected,options?.message,mode,plan?.review,compose,confirm])
        const edit=part=>{
          const next={...draft,...part}
          setDraft(next);setConfirm(null)
          if(next.text||next.title||next.approval||next.acceptance||next.code)sourceDrafts.set(draftKey,next)
          else sourceDrafts.delete(draftKey)
        }
        const act=async fn=>{
          if(lock.current)return
          lock.current=true;setBusy(true);report('')
          try{await fn()}
          catch(e){if(mounted.current)report(e.message||'操作未完成，请刷新后重试。')}
          finally{lock.current=false;if(mounted.current)setBusy(false);refresh(sid,true)}
        }
        const go=kind=>act(()=>swap(data,kind))
        const open=t=>act(async()=>{
          const res=await api('openTask',{session:sid,thread:t.thread})
          if(mounted.current)await openResult(sid,data,res)
        })
        const archive=t=>act(async()=>{
          await api('archiveTask',{session:sid,thread:t.thread,run:t.run,archived:!t.archived,windowRevision:archiveVersion(t)})
          invalidate()
        })
        const approval=!!(data.approval||draft.approval)
        const submit=()=>act(async()=>{
          if(!canCreate||!draft.text.trim())return
          const payload=taskPayload(sid,data,draft)
          if(privateChat){
            if(!confirm){setConfirm(payload);return}
            if(JSON.stringify(payload)!==JSON.stringify(confirm)){setConfirm(null);throw Error('团队设置已变化，请重新预览。')}
          }else Object.assign(payload,assets)
          const signature=JSON.stringify(payload)
          if(pending.current?.signature!==signature)pending.current={signature,id:newMessageId()}
          const res=await api('createTask',{...payload,requestId:pending.current.id})
          verifyCreated(res,sid,data,pending.current.id)
          sourceDrafts.delete(draftKey);pending.current=null
          if(!mounted.current)return
          setDraft({title:'',text:'',approval:false,code:false});setAssets({});setCompose(false);setConfirm(null)
          await openResult(sid,data,res)
        })
        const showAssistant=(next,refreshOnly=false)=>act(async()=>{
          if(!privateChat||!canCreate)return
          setCompose(false);setConfirm(null)
          if(mode===next&&!refreshOnly){showPanel('');return}
          showPanel(next)
          if(next==='overview'){
            setOverview(null)
            const result=await api('assistantOverview',{session:sid})
            if(!Array.isArray(result?.tasks))throw Error('未能读取工作进度，请重试。')
            // Never navigate to a session id from the overview. The server
            // must authorize opening the original task through this source.
            if(mounted.current)setOverview(result.tasks.filter(r=>r&&r.thread&&typeof r.title==='string'&&
              (r.source==='team'||r.source==='assistant'&&tasks.some(t=>t.thread===r.thread&&t.sourceSession===sid))))
          }else if(!plan||refreshOnly){
            const result=await api('assistantPlan',{session:sid})
            if(!Array.isArray(result?.tasks)||!result.tasks.length||result.tasks.length>8||result.tasks.some(r=>!r||typeof r.text!=='string'))
              throw Error('请让助手拆解 1 至 8 项任务，再点击「读取助手计划」。')
            const list=result.tasks.map(planItem)
            const id=result.planId||JSON.stringify(list.map(r=>[r.title,r.text,r.acceptance]))
            if(mounted.current){
              if(plan?.id===id)throw Error('这份计划已读取，已保留你的修改和提交记录。')
              changePlan({id,list,review:false})
            }
          }
        })
        const rows=plan?.list||[],sent=rows.filter(r=>r.thread).length,remaining=rows.length-sent
        const amend=list=>{changePlan({...plan,list,review:false});report('')}
        const editItem=(id,patch)=>amend(rows.map(r=>r.id===id?{...r,...patch,error:'',body:null}:r))
        const reviewPlan=()=>{
          if(!canCreate||!privateChat||!remaining||rows.length>8)return
          try{
            const signatures=new Set()
            const list=rows.map((r,i)=>{
              try{
                const body=r.thread?r.body:taskPayload(sid,data,r),signature=JSON.stringify(body)
                if(signatures.has(signature))throw Error('任务内容重复，请修改或删除重复项。')
                signatures.add(signature)
                return {...r,body,error:''}
              }catch(e){throw Error('第 '+(i+1)+' 项 · '+e.message)}
            })
            report('');changePlan({...plan,list,review:true})
          }catch(e){report(e.message);if(scroll.current)scroll.current.scrollTop=0}
        }
        const sendPlan=()=>act(async()=>{
          if(!canCreate||!privateChat||!plan?.review||!remaining||mode!=='plan')return
          if(rows.some(r=>!r.thread&&JSON.stringify(r.body)!==JSON.stringify(taskPayload(sid,data,r)))){
            amend(rows);throw Error('团队设置已变化，请重新预览计划。')
          }
          const list=rows.slice()
          for(const [i,r] of rows.entries()){
            if(r.thread)continue
            try{
              const requestId=await transferId(plan.id,r,r.body)
              const res=await api('createTask',{...r.body,requestId})
              verifyCreated(res,sid,data,requestId)
              if(list.some(other=>other.thread===res.thread))throw Error('两项任务收到相同的回执，请先核对任务列表。')
              list[i]={...r,thread:res.thread,error:''}
            }catch(e){list[i]={...r,error:e.message||'暂未确认创建结果，请重试。'}}
            if(mounted.current)changePlan({...plan,list:list.slice(),attempted:true})
          }
        })
        const planEditor=(r,i)=>{
          const prefix='第 '+(i+1)+' 项',update=patch=>editItem(r.id,patch)
          return h('section',{key:r.id,className:'at13-item','aria-label':prefix},
            box('at9-row',h('strong',null,prefix),
              r.thread?span('at13-sent','已创建'):!plan.review&&btn('删除',()=>amend(rows.filter(item=>item.id!==r.id)),'at9-link at13-remove',busy)),
            r.thread?btn(r.body.title||r.body.text.slice(0,60),()=>open(r),'at9-link at13-open',busy):
            plan.review?reviewTask(r.body,r.body.approval):
            h(React.Fragment,null,
              h('label',null,'任务名称',h('input',{type:'text',value:r.title,maxLength:100,disabled:busy,'aria-label':prefix+'任务名称',
                placeholder:'选填，默认取说明开头',onChange:e=>update({title:e.target.value})})),
              h('label',null,'任务说明',h('textarea',{rows:3,value:r.text,maxLength:16000,disabled:busy,'aria-label':prefix+'任务说明',
                placeholder:'要完成什么？',onChange:e=>update({text:e.target.value})})),
              h('label',null,'验收要求',h('textarea',{rows:2,value:r.acceptance,maxLength:4000,disabled:busy,'aria-label':prefix+'验收要求',
                placeholder:'选填，说明交付标准',onChange:e=>update({acceptance:e.target.value})})),
              codeChoice(r,update,busy,prefix+'代码任务'),
              box('at9-row',check('人工审批',r.approval||data.approval,approval=>update({approval}),busy||data.approval))),
            r.error&&h('div',{className:'at9-error',role:'alert'},'未确认 · '+r.error))
        }
        const planBox=privateChat&&canCreate&&mode==='plan'&&box('at9-form at10-compose at13-planBox',
          box('at9-row',h('strong',null,plan?.review?'确认转交':'助手计划'),
            btn('重新读取',()=>showAssistant('plan',true),'at9-link at13-reload',busy)),
          plan?box('at9-subtle',plan.review?
            '只将以下内容交给「'+data.name+'」，不附带私聊记录、引用或文件。':
            '来自最近一次助手回复。请逐项核对，删除不想分享的内容。'):
            busy?box('at9-subtle','正在读取助手计划…'):planHelp(),
          ...rows.map(planEditor),
          plan?.attempted&&h('div',{className:'at13-result',role:'status'},
            '已创建 '+sent+' / '+rows.length+' 项',remaining?' · '+remaining+' 项待确认':' · 可在下方查看任务'),
          plan&&(!plan.review?box('at10-actions',
            btn('添加一项',()=>amend([...rows,planItem()]),'at9-action at13-add',busy||rows.length>=8),
            btn('预览 '+remaining+' 项',reviewPlan,'at9-primary at13-preview',busy||!remaining)):
            remaining>0&&box('at10-actions',
              btn('返回修改',()=>amend(rows),'at9-link at13-edit',busy),
              btn(busy?'提交中…':(plan.attempted?'确认重试 ':'确认创建 ')+remaining+' 项',sendPlan,'at9-primary at13-confirm',busy))))
        const overviewBox=privateChat&&canCreate&&mode==='overview'&&box('at13-list',
          box('at9-row',h('strong',{className:'at9-fill'},'工作区进度'),
            btn('刷新进度',()=>showAssistant('overview',true),'at9-link at13-refresh',busy)),
          !overview&&busy&&box('at9-subtle','正在读取进度…'),
          overview?.length===0&&box('at9-empty','此工作区下暂无任务。'),
          ...((overview||[]).map(rec=>h('div',{className:'at13-record',key:rec.thread},
            box('at9-row',span('at9-state '+rec.status,taskState(rec)),span('at9-role',rec.source==='team'?'团队':'本次私聊'),
              rec.updated&&span('at9-subtle',format(rec.updated))),
            rec.source==='assistant'&&rec.sessionId?btn(rec.title,()=>open(rec),'at9-link at13-open',busy):h('strong',null,rec.title)))))
        const card=rec=>{
          const receipt=receipts.find(r=>r.thread===rec.thread&&r.run===rec.run)
          return h('section',{className:'at9-task at10-task',key:rec.thread},
            h('button',{className:'at9-taskTitle at10-open',type:'button',disabled:busy,onClick:()=>open(rec),title:'打开任务 · '+rec.title},
              span('at9-row',span('at9-state '+rec.status,!rec.archived&&rec.status==='running'&&!rec.queued&&!rec.paused&&runBars(),taskState(rec)),
                span('at9-fill at9-ell at9-subtle',rec.updated&&format(rec.updated)),glyph('right')),
              span('at9-title',rec.code&&span('at9-role','代码'),rec.title)),
            box('at10-taskFoot',
              receipt?.text&&h('details',{className:'at10-receipt'},h('summary',null,'查看回执'),box('at9-plain',receipt.text)),
              !currentRun(rec.status)&&!rec.queued&&btn(rec.archived?'恢复':'归档',()=>archive(rec),'at9-link at10-archive',busy)))
        }
        const items=tasks.filter(p=>!p.archived),history=tasks.filter(p=>p.archived)
        const attach=(kind,file)=>{
          if(!file||privateChat)return
          return act(async()=>{
            if(file.size>6291456)throw Error('每个附件最大 6 MB。')
            const image=kind==='image'
            if(image&&!/^image\/(png|jpeg|webp|gif)$/.test(file.type))throw Error('请选择 PNG、JPEG、WebP 或 GIF 图片。')
            const data=await readAttachment(file)
            if(mounted.current)setAssets(old=>({...old,[kind]:{name:file.name,data,...(image?{mediaType:file.type}:{})}}))
          })
        }
        const filePicker=(kind,ref,label)=>h(React.Fragment,null,
          h('input',{type:'file',hidden:true,ref,'aria-label':label,accept:kind==='image'?'image/png,image/jpeg,image/webp,image/gif':undefined,
            onChange:e=>{attach(kind,e.target.files?.[0]);e.target.value=''}}),
          assets[kind]?btn('移除 '+assets[kind].name,()=>setAssets({...assets,[kind]:undefined}),'at9-link at10-remove',busy):
            btn(label,()=>ref.current?.click(),'at9-link',busy))
        const composeBox=compose&&canCreate&&box('at9-form at10-compose',
          privateChat&&box('at9-subtle',confirm?'请确认以下内容将交给「'+data.name+'」。不附带私聊记录、引用或文件。':
            '请自己填写要交给团队的内容。不会自动读取或转发私聊记录。'),
          confirm?reviewTask(confirm,confirm.approval):
            h(React.Fragment,null,
              h('label',null,'任务名称',h('input',{type:'text',value:draft.title,maxLength:100,disabled:busy,'aria-label':'任务名称',
                placeholder:'选填，默认取说明开头',onChange:e=>edit({title:e.target.value})})),
              h('label',null,privateChat?'交给团队的摘要':'任务说明',h('textarea',{value:draft.text,rows:5,maxLength:16000,ref:form,
                disabled:busy,'aria-label':privateChat?'交给团队的摘要':'任务说明',placeholder:'要完成什么？交付哪些文件，怎样验收？',
                onChange:e=>edit({text:e.target.value})})),
              h('details',{className:'at10-more'},
                h('summary',null,privateChat?'验收要求':'验收要求与附件',draft.acceptance||assets.file||assets.image?' · 已添加':'（可选）'),
                h('textarea',{rows:2,maxLength:4000,disabled:busy,'aria-label':'验收要求',value:draft.acceptance||'',
                  placeholder:'例如，交付表格并列出来源…',onChange:e=>edit({acceptance:e.target.value})}),
                !privateChat&&box('at9-subtle','图片、文件各最多一个，每个不超过 6 MB。'),
                !privateChat&&box('at10-actions',filePicker('file',docs,'附加文件'),filePicker('image',images,'附加图片'))),
              codeChoice(draft,edit,busy)),
          box('at9-row',confirm?btn('返回修改',()=>setConfirm(null),'at9-link',busy):
            check('人工审批',approval,v=>edit({approval:v}),busy||data.approval),
            btn(busy?'提交中…':privateChat?confirm?'确认交给团队':'预览摘要':'创建并打开',submit,
              'at9-primary '+(privateChat&&!confirm?'at10-preview':'at10-start'),busy||!draft.text.trim())))
        const speaker=privateChat&&(data.speaker||data.members.find(m=>m.id===(data.assistantId||data.leader)))
        const statusOf=a=>{
          const state=data.health?.find(m=>m.id===a.id)
          if(!state)return null
          const reply=state.leader&&data.group?.findLast(m=>m.agent===a.id&&m.key?.startsWith('a:')&&!m.deleted)
          if(reply?.time&&(!state.checked||reply.time>state.checked))return box('at9-subtle at17-member',state.state+' · 本群已回复 · '+format(reply.time))
          return box('at9-subtle at17-member',state.state+' · '+state.result+(state.checked?' · '+format(state.checked)+' · '+state.elapsed+' ms':''))
        }
        const checkTeam=()=>act(async()=>{
          if(!probe||data.kind!=='team'||!canCreate)return
          setProbe(false);checking(true)
          try{await api('checkMembers',{session:sid,bindingId:data.bindingId,confirmed:true})}
          finally{checking(false)}
        })
        const person=a=>h('div',{key:a.id,className:'at9-person'},face(a,31),
          box('at9-fill',box('at9-row',h('strong',{className:'at9-ell'},a.name),span('at9-role at9-ell',dutyOf(a))),
            box('at9-ell at9-subtle',a.model),statusOf(a)),
          mayPost(data)&&taskMember(data,a)&&h('button',{type:'button',className:'at9-at','aria-label':'点名 '+a.name,title:'点名 '+a.name,
            onClick:()=>act(()=>{mention(sid,data.team,a);if(right?.isFullscreen())hide?.()})},'@'))
        const quick=window||privateChat?[]:data.projects.filter(p=>!tasks.some(t=>t.thread===p.thread)).slice().reverse()
        const quickRows=all?quick:quick.slice(0,5)
        const chosen=quick.find(p=>p.run===selected)
        if(chosen&&!quickRows.includes(chosen))quickRows.unshift(chosen)
        const pinned=data.group?.filter(m=>m.pin&&!m.deleted)||[]
        const linked=options?.message&&data.group?.find(m=>m.key===options.message&&!m.deleted)
        const board=data.group&&!compose&&!mode&&h(React.Fragment,null,
          linked&&box('at18-board',h('b',null,linked.name+' · 引用的消息'),box('at18-anchor',messageText(linked)),h(GroupMenu,{sid,data,item:linked})),
          pinned.length>0&&box('at18-board',h('strong',null,'置顶消息'),
            ...pinned.map(m=>h('div',{key:m.key,className:'at9-row'},h('button',{type:'button',className:'at9-link at9-fill at9-ell',
              onClick:()=>openPanel(sid,{message:m.key})},m.name+' · '+messageText(m).slice(0,80)),h(GroupMenu,{sid,data,item:m})))),
          box('at9-subtle','插件负责提供能力，负责人负责思考和调度，成员负责执行和反馈。'),
          !data.groupDelegate&&box('at9-subtle','负责人委派未开启。可在智能体设置中启用「担任负责人时允许委派成员」。'),
          h(CallTree,{key:sid,sid,data,selected,select,nav}))
        return h('aside',{className:'at9 at9-side at10-space notranslate',lang:'zh-CN',translate:'no','aria-label':'团队工作区'},
          box('at9-sideTop',box('at9-row',h(Icon,{size:20}),h('h2',{className:'at9-ell at9-fill',title:data.name},data.name),
            h('button',{type:'button',title:'刷新团队','aria-label':'刷新团队',className:'at9-icon',onClick:()=>refresh(sid,true)},glyph('reset')),
            hide&&h('button',{type:'button',title:'收起团队面板','aria-label':'收起团队面板',className:'at9-icon',onClick:hide},glyph('right'))),
            h('div',{className:'at9-subtle at9-ell',title:data.workspace},directoryName(data)+' · '+routeLabel(data)),
            allowed&&box('at10-tabs',
              btn('团队会话',()=>go('team'),'at9-link at10-team'+(data.kind==='team'?' active':''),busy||data.kind==='team'),
              btn('私聊助手',()=>go('assistant'),'at9-link at10-assistant'+(privateChat?' active':''),busy||privateChat||data.assistantEnabled===false)),
            canCreate&&btn(compose?'收起表单':privateChat?'手动转为团队任务':'新任务',()=>{
              setCompose(!compose);setConfirm(null);showPanel('');report('')
            },'at9-primary at9-wide at10-new',busy),
            window&&t?.sourceSession&&btn('返回任务列表',()=>act(()=>navigate(t.sourceSession,{list:true})),'at9-action at9-wide at10-back',busy)),
          h('div',{className:'at9-scroll',ref:scroll},
            board,
            privateChat&&allowed&&speaker&&box('at9-person at13-person',face(speaker,32),
              box('at9-fill',box('at9-row',h('strong',{className:'at9-ell'},speaker.name),span('at9-role',speaker.id===data.leader?'负责人':'私聊助手')),
                h('div',{className:'at9-subtle at9-ell',title:speaker.model},[speaker.provider,speaker.model].filter(Boolean).join(' / ')))),
            canCreate&&!mode&&!compose&&h(AttentionCenter,{key:sid,native:true,
              sources:[{session:sid,bindingId:data.bindingId,unread:data.unread}],changed:()=>refresh(sid,true),open:res=>openResult(sid,data,res)}),
            privateChat&&canCreate&&box('at9-row at13-controls',
              h('button',{type:'button',className:'at9-action at13-plan',disabled:busy,'aria-expanded':mode==='plan',onClick:()=>showAssistant('plan')},
                mode==='plan'?'收起计划':plan?'查看助手计划':'读取助手计划'),
              h('button',{type:'button',className:'at9-action at13-overview',disabled:busy,'aria-expanded':mode==='overview',onClick:()=>showAssistant('overview')},
                mode==='overview'?'收起进度':'工作区进度')),
            privateChat&&canCreate&&!mode&&!compose&&planHelp(),
            issue&&box('at9-error',issue),
            data.denied&&box('at9-error',data.denied),
            privateChat&&data.assistantEnabled===false&&box('at9-error','私聊助手已停用，请在团队设置中重新选择。'),
            composeBox,planBox,overviewBox,
            window&&t&&h(WindowContent,{key:t.thread,sid,data,options,nav,busy,act,archive}),
            !window&&mode!=='overview'&&h(React.Fragment,null,
              h('h3',null,privateChat?'从私聊转交的任务':data.group?'独立任务':'本会话的任务',span('at9-count',items.length)),
              !items.length&&!compose&&!mode&&box('at9-empty',privateChat?'私聊内容仅留在这里。需要协作时，先确认摘要再交给团队。':
                '普通对话和点名保留在群里。点「新任务」另开会话。'),
              ...items.map(card),
              history.length>0&&btn((showArchive?'收起':'已归档')+' · '+history.length,()=>expand(!showArchive),'at9-link at10-history'),
              showArchive&&history.map(card)),
            !privateChat&&h(React.Fragment,null,h('h3',null,'团队成员',span('at9-count',data.members.length),
              canCreate&&data.health&&btn(probing?'检测中…':'测试响应',()=>setProbe(!probe),'at9-link at17-probe',busy)),
              probe&&canCreate&&box('at9-approval','用固定短消息测试已启用成员的模型，可能产生费用。1 分钟内复用结果，不会发送群消息或联系 QQ。',
                box('at9-links',btn('确认检测',checkTeam,'at9-primary at17-test',busy),btn('取消',()=>setProbe(false),'at9-link',busy))),
              ...data.members.map(person)),
            !data.group&&quick.length>0&&h('h3',null,'本会话的点名与委派',span('at9-count',quick.length)),
            ...(data.group?[]:quickRows).map(p=>h('div',{key:p.run,className:'at9-task'+(selected===p.run?' selected':'')},
              h('button',{type:'button',className:'at9-taskTitle','aria-expanded':selected===p.run,onClick:()=>select(selected===p.run?null:p.run)},
                span('at9-row',span('at9-state '+p.status,statusName(p.status)),span('at9-subtle at9-ell at9-fill',threadKind(p)+' · '+p.name),glyph('chev')),
                span('at9-title',p.title)),
              selected===p.run&&h(TaskView,{key:p.run,sid,data,project:p}))),
            !data.group&&quick.length>5&&btn(all?'收起历史':'全部 '+quick.length+' 项',()=>more(!all),'at9-link')),
          box('at9-sideFoot',
            window&&t&&btn('高级工作台',()=>openWork(sid,{thread:t.thread,routeSession:sid}),'at9-action at10-full'),
            window&&allowed&&btn('新任务',()=>act(()=>swap(data,'team',{compose:true})),'at9-link at10-new',busy),
            !window&&btn('团队设置',()=>openWork(sid,{settings:true}),'at9-link'),
            !window&&btn('工作区管理',()=>ctx.layout.selectPanel(panel+'-workspaces'),'at9-link at10-manageWorkspaces')))
      }
      const workDrafts=new Map()
      function TeamPane({sid,options,nav,hide}){
        useStyles()
        const {data,error}=useRoom(sid)
        const [compose,setCompose]=useState(!!options?.compose),[draft,write]=useState(workDrafts.get(sid)||'')
        const [approval,control]=useState(false),[busy,setBusy]=useState(false)
        const [issue,report]=useState(''),[selected,select]=useState(options?.run||null),[more,expand]=useState(false)
        const form=useRef(null),pending=useRef(null),mounted=useRef(true)
        useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
        useEffect(()=>{
          if(options?.compose){setCompose(true);requestAnimationFrame(()=>form.current?.focus())}
          if(options?.run){select(options.run);setCompose(false)}
        },[nav,options?.run,options?.compose])
        const act=fn=>{try{report('');fn()}catch(e){report(e.message)}}
        if(!data)return h('aside',{className:'at9 at9-side'},
          error?box('at9-error',error,btn('重试',()=>refresh(sid,true),'at9-link')):box('at9-subtle','正在读取团队…'))
        if(isWorkspace(data))return h(WorkspacePane,{key:JSON.stringify([sid,data.team,data.bindingId]),sid,data,options,nav,hide})
        const memberCount=data.members.length
        const list=data.projects.slice().sort((a,b)=>Number(currentRun(b.status))-Number(currentRun(a.status))||b.updated-a.updated)
        const active=list.filter(p=>currentRun(p.status)).length
        const show=selected?list.find(p=>p.run===selected):null
        const rows=more?list:list.slice(0,6)
        if(show&&!rows.includes(show))rows.unshift(show)
        const useApproval=!!(approval||data.approval)
        const submit=async()=>{
          if(!draft.trim()||busy||!data.canPost)return
          if(/^\s*[@＠]/.test(draft))return report('协作由负责人分工。点名一人请在原会话输入 @。')
          setBusy(true);report('')
          try{
            if(!pending.current||pending.current.text!==draft||pending.current.approval!==useApproval)
              pending.current={session:sid,mode:'work',text:draft,approval:useApproval,requestId:newMessageId()}
            const result=await api('sessionPost',pending.current)
            if(!result?.run||result.team!==data.team)throw Error('本次任务未能确认，请刷新后核对。')
            workDrafts.delete(sid);pending.current=null;refresh(sid,true)
            if(mounted.current){write('');control(false);setCompose(false);select(result.run)}
          }catch(e){if(mounted.current)report(e.message)}
          finally{if(mounted.current)setBusy(false)}
        }
        const toInput=member=>act(()=>{
          mention(sid,data.team,member)
          if(right?.isFullscreen())hide?.()
        })
        const person=a=>h('div',{key:a.id,className:'at9-person'},
          face(a,33),box('at9-fill',box('at9-row',h('strong',{className:'at9-ell'},a.name),
            span('at9-role at9-ell',dutyOf(a))),
            box('at9-subtle at9-ell',(a.enabled?statusName(a.state):data.canPost?'已停用':'仅查看')+' · '+a.model)),
          a.enabled&&data.canPost&&h('button',{type:'button',className:'at9-at',title:'点名 '+a.name,'aria-label':'点名 '+a.name,onClick:()=>toInput(a)},'@'))
        return h('aside',{className:'at9 at9-side notranslate',lang:'zh-CN',translate:'no','aria-label':'团队面板'},
          box('at9-sideTop',box('at9-row',h(Icon,{size:21}),h('h2',{className:'at9-ell at9-fill'},data.name),
            h('button',{type:'button',title:'刷新团队','aria-label':'刷新团队',className:'at9-icon',onClick:()=>refresh(sid,true)},glyph('reset')),
            hide&&h('button',{type:'button',title:'收起团队面板','aria-label':'收起团队面板',className:'at9-icon',onClick:hide},glyph('right'))),
            box('at9-subtle',memberCount+' 名成员 · '+active+' 项进行中'),
            data.canPost&&btn(compose?'收起要求':'发起协作',()=>{
              setCompose(!compose);report('');if(!compose)requestAnimationFrame(()=>form.current?.focus())
            },'at9-primary at9-wide',busy)),
          box('at9-scroll',
            !data.canPost&&box('at9-subtle','此会话只供查阅。请从左侧团队入口重新打开。'),
            compose&&data.canPost&&box('at9-form',
              h('label',null,'交给负责人分工',h('textarea',{ref:form,value:draft,rows:4,maxLength:16000,disabled:busy,
                placeholder:'描述目标、交付内容和限制…','aria-label':'协作要求',onChange:e=>{
                  const v=e.target.value;write(v);if(v)workDrafts.set(sid,v);else workDrafts.delete(sid)
                }})),
              box('at9-row',check('人工审批',useApproval,control,busy||data.approval),
                btn(busy?'提交中…':'创建任务',submit,'at9-primary at9-start',busy||!draft.trim()))),
            issue&&box('at9-error',issue),
            h('h3',null,'成员与分工',span('at9-count',memberCount)),
            ...data.members.map(person),
            h('h3',null,'本会话任务',span('at9-count',list.length)),
            !list.length&&box('at9-empty','在原会话 @ 成员，或发起协作。任务进度会显示在这里。'),
            ...rows.map(p=>h('div',{key:p.run,className:'at9-task'+(selected===p.run?' selected':'')},
              h('button',{type:'button',className:'at9-taskTitle','aria-expanded':selected===p.run,onClick:()=>select(selected===p.run?null:p.run)},
                span('at9-row',span('at9-state '+p.status,statusName(p.status)),span('at9-subtle at9-ell at9-fill',threadKind(p)+' · '+p.name),glyph('chev')),
                span('at9-title',p.title)),
              selected===p.run&&h(TaskView,{key:p.run,sid,data,project:p}))),
            list.length>6&&btn(more?'收起历史':'全部 '+list.length+' 项',()=>expand(!more),'at9-link')),
          box('at9-sideFoot',btn(data.legacy?'高级工作台与旧群聊':'高级工作台',()=>openWork(sid),'at9-action'),
            data.canPost&&btn('团队设置',()=>openWork(sid,{settings:true}),'at9-link')))
      }
      ctx.inject(['sidebarRightTabs','sidebarRight'],child=>{
        const service=child.sidebarRight
        child.effect(()=>{
          const off=child.sidebarRightTabs.register({id:sideId,kind:sideKind,title:()=>'团队面板'})
          right=service
          return ()=>{if(right===service)right=null;off()}
        },'teams.rightTab')
        function TeamTab({sid,useTabInfo}){
          const {tab}=useTabInfo()
          return h(TeamPane,{sid,key:sid,options:tab.navigation?.params,nav:tab.navigation?.revision,
            hide:()=>{if(service.mounted.getSnapshot()===sid)service.hide(tab.id)}})
        }
        child.slots.inject('sidebar.right.pane.tab',()=>child.slots.register({
          name:'sidebar.right.pane.tab',key:sideId,inject:sid=>({sid})
        },TeamTab))
        child.slots.inject('sidebar.right.pane.tab.title',()=>child.slots.register({
          name:'sidebar.right.pane.tab.title',key:sideId
        },()=>h(React.Fragment,null,h(Icon,{size:15}),' 团队面板')))
      })
    }
    return {
      inject:['slots','locale','layout','uiWorkspace'],
      apply(ctx){
        ctx.effect(()=>ctx.locale.register(ns,{zh:{title:'智能体与团队'},en:{title:'Agents and teams'}}),'teams.locale')
        const t=ctx.locale.bind(ns)
        ctx.inject(['inputTriggers','sessions','conversation','remote','remote.commands','uiConversation'],installNative)
        ctx.inject(['uiConversation','conversation','sessions','inputTriggers','remote','remote.commands'],installPictures)
        ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:panel,order:4,locale:ns,label:()=>t('title')},Icon))
        installTeamRoutes(ctx)
      }
    }
  }
})
