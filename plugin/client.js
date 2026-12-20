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
    // A retry after a lost response must keep the same identity for the same message.
    function newMessageId(){
      if(globalThis.crypto?.randomUUID)return crypto.randomUUID()
      const bytes=globalThis.crypto?.getRandomValues(new Uint8Array(16))
      if(!bytes)throw Error('浏览器无法安全生成投递编号，请在本机或 HTTPS 打开 DSH。')
      bytes[6]=bytes[6]&15|64;bytes[8]=bytes[8]&63|128
      return [...bytes].map((x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('')
    }
    function Panel({open,openWorkspace,initialRoom,initialMember,initialMenu,close}) {
      const [data,setData]=useState({profiles:[],models:[],threads:[],peers:[]})
      const [view,setView]=useState('agent'),[draft,setDraft]=useState(null),[chat,setChat]=useState(null)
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
      const pendingDirect=useRef(null),nextRow=useRef(0)
      const workRef=useRef(null),revision=useRef(0),pageUpload=useRef(null)
      const inTeam=!draft&&!!(room||chat?.snapshot?.kind==='team'&&chat.origin!=='QQ')
      const closeSheet=()=>{setSheet(null);setReason('')}
      const resetWorkspace=()=>{
        closeSheet();setDrawer('');setSearch(null);setTab('all');setApprovalMemo('')
        setTreeRows([]);setBatchText('');setWorkers([]);setParallel(3);setTaskFilter('all');pendingDirect.current=null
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
      const reload=async()=>{const list=await api('list');setData(list);setReady(true);return list}
      const action=async fn=>{
        if(busy)return
        revision.current++
        setBusy(true);setError('')
        try{await fn()}catch(e){setError(e.message)}finally{revision.current++;setBusy(false)}
      }
      useEffect(()=>{action(async()=>{
        if(initialRoom){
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
            const token=revision.current,d=await api('detail',{id:chat.id})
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
            const d=await api('detail',{id:chat.id})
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
        const d=await api('detail',{id});reset();setRoom(null);setChat(d)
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
        if(special){setMode('work');setTreeRows([]);setWorkers([]);setBatchText('');setParallel(3)}
        setRecipient(null);setMenu(false);setText('');setImage(null);setFile(null)
        setChat(await api('detail',{id}))
        await reload()
      })
      const readAttachment=f=>new Promise((ok,fail)=>{
        const reader=new FileReader()
        reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=()=>fail(Error('文件读取失败'))
        reader.readAsDataURL(f)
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
        const body={id:chat.id,run:chat.run,slot:chat.waiting?.slot,round:chat.collab?.round,revision:chat.collab?.revision,...p}
        if(name==='direct'){
          const key=JSON.stringify([body.id,body.run,body.round,body.agent,body.text])
          if(pendingDirect.current?.key!==key)pendingDirect.current={key,id:newMessageId()}
          body.requestId=pendingDirect.current.id
        }
        try{await api(name,body)}
        catch(e){
          if(['control','direct','approve','rework','hold','retryNative'].includes(name)){
            try{setChat(await api('detail',{id:chat.id}))}catch{/* Preserve the original operation error. */}
          }
          throw e
        }
        if(name==='direct')pendingDirect.current=null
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
        const d=await api('detail',{id:chat.id});setChat(d)
        if(name==='memo'){setNote(null);setFeedback('项目记忆已保存')}
        if(name==='intervene')setFeedback('已记录补充，下个步骤将读取')
        await reload()
      })
      const power=(session,op)=>action(async()=>{
        await api('power',{session,op})
        if(room)setRoom(await api('team',{id:room.id}))
        else setChat(await api('detail',{id:chat.id}))
        setFeedback(op==='wake'?'会话已唤醒':'会话已休眠，收到任务时会自动唤醒。')
      })
      const uploadFile=(f,first=false)=>action(async()=>{
        if(!f)return
        if(f.size>6291456)throw Error('单个上传文件不能超过 6 MB')
        const data=await readAttachment(f)
        if(first){setFile({name:f.name,data});return}
        const result=await api('upload',{id:room?.thread||chat.id,file:{name:f.name,data}})
        if(room)setRoom(await api('team',{id:room.id}))
        else setChat(await api('detail',{id:chat.id}))
        setFeedback('已上传至 '+result.name)
      })
      const download=path=>action(async()=>{
        const file=await api('download',{id:room?.thread||chat.id,path})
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
            chat.resumable&&!chat.native?.canRetry&&row(btn('从未完成步骤恢复',()=>update('resume'),'border',busy),hint('请先检查上次失败步骤有无已执行的写入操作。'))),
          section('项目记忆与文件 · '+(chat.files?.length||0),
            field('项目记忆',input(note??chat.memory,setNote,'仅在这个任务中共享',12000,true)),
            row(btn('保存记忆',()=>update('memo',{text:note}),'border',busy||note===null),hint(feedback)),
            hint(chat.cwd),h('input',{type:'file',ref:uploads,hidden:true,onChange:e=>{uploadFile(e.target.files[0]);e.target.value=''}}),
            row(btn('上传到共享目录',()=>uploads.current.click(),'border',busy),hint('单个文件最大 6 MB，不覆盖同名文件。')),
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
              affected.length>0&&hint('所在团队：'+affected.map(p=>p.name).join('、'))),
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
          line(a.id?btn('删除'+label,()=>setConfirm(true),'danger',busy):hint('模型凭证由 DSH 管理'),btn('保存'+label,save,'primary',busy||!a.name.trim()||(team?!a.leader:(!info&&a.enabled)))))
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
        const collab=chat?.collab?.enabled?chat.collab:{}
        const working=currentRun(status),running=status==='running',adding=project&&['running','approval'].includes(status)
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
        const statusText=collab.paused&&running?(live.length?'暂停中':'已暂停'):room&&status==='done'?'空闲':
          running&&collab.enabled?'协作中':states[status]||status
        const ownPeers=messages.filter(m=>m.kind==='peer')
        const canWrite=!!profile&&!native&&!waiting&&status!=='recovering'&&!(room&&working)
        const toWhom=native||draftNative?[]:adding?people.filter(a=>collab.canMessage&&tasks.some(n=>n.agent===a.id&&n.claimed!==false)&&!tasks.some(n=>n.after?.includes(a.name)&&n.state!=='pending')):people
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
        const enterRoom=()=>profile&&openTeam(profile)
        const refresh=()=>action(async()=>{
          if(room)setRoom(await api('team',{id:room.id}))
          else if(chat.id)setChat(await api('detail',{id:chat.id}))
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
            return send(treeMode?{
              tree:treeRows.map(({agent,parent,text})=>({agent,parent,text:text.trim()})),limit:parallel
            }:{batch,workers,limit:parallel})
          }
          const at=/^\s*[@＠]/.test(draftValue)
          if(at&&selected&&adding&&tasks.some(n=>n.after?.includes(selected.name)&&n.state!=='pending'))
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
              profile&&workButton(blank?'填写任务':'发起任务','plus',newProject,'primary launch',busy),
              workButton('我的团队','team',()=>back('team'),'menu',busy),
              workButton('任务记录','history',()=>back('log'),'menu',busy),
              project&&profile&&workButton('团队群聊','chat',enterRoom,'menu',busy),
              box('navLabel spread','最近项目',iconButton('查看全部任务','search',()=>back('log'),'',busy)),
              history.length?history.slice(0,4).map(t=>historyItem(t)):box('navEmpty s12','发起任务后，项目会保存在这里。'),
              box('rule'),box('navLabel spread','团队成员  '+people.length,iconButton('成员与分工','team',()=>show('members'))),
              people.map(memberLine)),
            box('sideFoot',miniature(null),box('fill',h('strong',null,'我的工作区'),box('s12 ell',s.name)),
              iconButton('工作区与设置','settings',()=>show('settings'))))
        }
        function header(){
          return h('header',{className:'top spread'},
            box('row crumb fill',iconButton('展开导航','left',()=>toggle('side'),'revealSide'),
              project&&profile&&h('button',{className:'crumbGroup plain',title:'进入团队群聊',type:'button',onClick:enterRoom,disabled:busy},glyph('team'),span('ell',s.name)),
              project&&profile&&glyph('chev','sep'),h('h1',{title},title),
              statusText&&span('tag '+(muted?'hold':working?'':'end'),dot(muted?'pause':working?'':'idle'),statusText)),
            box('row actions',
              close?workButton('原会话','x',close,'linebtn',busy):workButton('返回','left',()=>back(view),'linebtn backAction',busy),
              collab.canPause&&workButton(collab.paused?'继续任务':'暂停任务',collab.paused?'play':'pause',()=>hold(),'linebtn',busy),
              working&&status!=='recovering'&&iconButton('停止任务','stop',()=>show('stop'),'dangerBtn',busy),
              item.resumable&&!native?.canRetry&&workButton('恢复任务','play',()=>show('resume'),'linebtn',busy),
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
              profile&&workButton(blank?'随任务附上':'上传文件','plus',()=>pageUpload.current?.click(),'subtle',busy))),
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
          const placeholder=draftNative?'总体要求（必填），说明交付物、格式和验收标准…':room?'输入 @ 点名成员，或与 '+leadName+' 对话…':adding?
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
            waiting?box('approvalBox',
              h('details',{open:true,key:waiting.slot},h('summary',null,waiting.title),h('pre',null,waiting.details)),
              input(approvalMemo,setApprovalMemo,'审批备注（可选）',3000),
              box('row',btn('批准',()=>onAction('approve',{yes:true,note:approvalMemo}),'primary',busy),
                btn('拒绝',()=>onAction('approve',{yes:false,note:approvalMemo}),'linebtn dangerBtn',busy),
                project&&!native&&btn('补充要求',()=>/^\s*[@＠]/.test(approvalMemo)?setError('审批期间不能点名，请在执行阶段发送。'):update('intervene',{text:approvalMemo}),'linebtn',busy||!approvalMemo.trim()))):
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
                  menu,setMenu,recipient,setRecipient,placeholder,maxLength:adding?4000:16000}),
                box('composeActions spread',
                  box('row',
                    toWhom.some(a=>a.enabled)&&iconButton('点名成员','at',()=>{setMenu(!menu);teamEditor.current?.focus()},'',busy),
                    !adding&&picker(docs,f=>uploadFile(f,true)),!adding&&iconButton('附加文件','clip',()=>docs.current?.click(),'',busy),
                    !draftNative&&!adding&&picker(files,attach,'image/png,image/jpeg,image/webp,image/gif'),
                    !draftNative&&!adding&&iconButton('附加图片','image',()=>files.current?.click(),'',busy),
                    selected&&span('leader ell','@'+selected.name)),
                  box('row',h('small',null,'Enter 发送，Shift + Enter 换行'),
                    h('button',{type:'button',className:'send primary',onClick:submit,disabled:busy||!draftValue.trim()||!!planIssue},
                      draftNative?'创建任务':adding&&!selected?'补充要求':'发送',glyph('send')))))))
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
            ...Object.entries(modes).map(([key,label],i)=>workButton(label,['grid','team','history','panel','chat'][i],()=>back(key),'menu',busy))))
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
                row(team?members.map(a=>h('span',{key:a.id,className:'at-tag'},a.name)):tag(p.model),!team&&p.channel==='qq'&&tag('QQ 机器人',true),!team&&modelOf(p)?.image&&tag('支持图片',true)),
                box('at-desc',p.role|| (team?'已保存成员与分工':'独立智能体')),
                unavailable&&hint(unavailable.name+(!unavailable.enabled?' 已停用':' 的模型不可用')),
                line(team&&btn('发起任务',()=>newChat(p),'border',busy||!!unavailable),btn(team?'进入团队':'独立对话',()=>team?openTeam(p):newChat(p),'primary',busy||(!team&&!!unavailable)),recent&&btn(recent.status==='approval'?'待审批 ›':recent.status==='running'?'查看进度 ›':'继续上次 ›',()=>resume(recent.id),'',busy)))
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
      .at-native-sender,.at-native-dock{display:flex;align-items:center;gap:8px;color:inherit;font:600 14px/1.4 system-ui;border:0;background:none;padding:0;margin:0 0 7px;text-align:left;overflow-wrap:anywhere}
      [data-chat-flow-kind="assistant-step"]:has(> .at-native-sender):not(:has(> [data-slot="conversation.chat.node"]:empty)){padding-inline-start:50px;position:relative}
      [data-chat-flow-kind="assistant-step"]:has(> [data-slot="conversation.chat.node"]:empty)>.at-native-sender{display:none}
      [data-chat-flow-kind="assistant-step"]>.at-native-sender{min-height:25px;position:relative}
      .at-native-sender span,.at-native-sender img{position:absolute;inset-inline-start:-50px;top:0}
      .at-native-sender span,.at-native-sender img{display:grid;place-items:center;width:38px;height:38px;border-radius:10px;font-size:24px;object-fit:cover;flex:none}
      .at-native-sender small,.at-native-dock small{font-size:12px;color:light-dark(#137964,#63d1ae);background:#15987916;padding:3px 7px;border-radius:5px}
      button.at-native-sender,.at-native-dock button{cursor:pointer}
      .at-native-dock{font-size:13px;flex-wrap:wrap;margin:6px 3px;font-weight:500}
      .at-native-dock button{display:flex;align-items:center;gap:5px;background:#15987910;border:1px solid #15987940;color:inherit;border-radius:9px;padding:5px 10px;font:inherit}
      .at-native-dock button:hover{background:#15987924}
      .at-native-room{width:min(1420px,96vw);height:min(880px,94dvh);padding:0;border-radius:18px;border:1px solid #8884;color:CanvasText;background:Canvas;margin:auto;overflow:hidden;box-shadow:0 12px 70px #0002}
      .at-native-room::backdrop{background:#12233855;backdrop-filter:blur(3px)}
    `
    const changes=new EventTarget()
    function installNative(ctx){
      const cache=new Map()
      const read=async session=>{
        const current=cache.get(session)
        if(current&&current.expires>Date.now())return current.data
        const data=await api('identity',{session})
        if(cache.size>=24)cache.delete(cache.keys().next().value)
        cache.set(session,{data,expires:Date.now()+(data.speaker?10000:800)})
        return data
      }
      const invalidate=()=>cache.clear()
      ctx.effect(()=>{changes.addEventListener('profiles',invalidate);return ()=>changes.removeEventListener('profiles',invalidate)})
      const claim=(session,team,member)=>({
        name:'agentteams-'+member.id,token:'@'+member.name+' ',hint:'向 '+member.name+' 发送群聊消息',attachments:true,
        async submit(args,actx,attachments){
          if(!args.trim())throw Error('请填写要交给 '+member.name+' 的消息')
          if(attachments.length>1||attachments.some(a=>a.type!=='image'))throw Error('点名可附一张图片。要发送文件，请使用团队群聊的「＋ 文件」。')
          const binding=ctx.sessions.binding(session)
          if(!binding||binding.ctx!==actx)throw Error('原会话已切换，请重新点名')
          const draft=ctx.conversation.input.for(actx).state.getSnapshot()
          if(draft.occurrences?.length)throw Error('请在团队群聊中附上原文件，原会话引用不会转发。')
          await api('teamchat',{id:team,text:args.trim(),target:member.id,targetName:member.name,image:attachments[0]})
          changes.dispatchEvent(new CustomEvent('open',{detail:{session,team}}))
          return {kind:'success'}
        }
      })
      const exact=(session,data,token)=>{
        const member=data?.members?.find(a=>'@'+a.name===token.trimEnd())
        return member?claim(session,data.team,member):undefined
      }
      const source={
        trigger:'@',name:'agentteams',order:-100,showGroupTitle:false,
        async candidates({sessionId},{query,signal,position,quoted}){
          if(position!=='leading'||quoted)return []
          const info=await read(sessionId).catch(()=>null)
          if(!info?.members||signal.aborted)return []
          return info.members.filter(a=>a.enabled&&a.name.toLowerCase().includes(query.toLowerCase())).map(a=>({
            name:a.name,section:'团队成员 · '+info.name,description:(a.isLeader?'负责人 · ':'')+a.model,
            icon:()=>face(a,22),value:JSON.stringify([info.team,a.id,a.name])
          }))
        },
        onPick({session,candidate}){
          const [team,id,name]=JSON.parse(candidate.value)
          return {claim:claim(session.sessionId,team,{id,name})}
        },
        matchSpace({sessionId},token){
          const picked=exact(sessionId,cache.get(sessionId)?.data,token)
          if(picked)return {claim:picked}
        },
        async matchClaim({sessionId},token){return exact(sessionId,await read(sessionId),token)}
      }
      ctx.effect(()=>ctx.inputTriggers.registerSource(source),'teams.mentions')
      function Dock({sid,input}){
        const root=useRef(null),dialog=useRef(null)
        const [info,update]=useState(null),[opened,show]=useState(null)
        const active=info?.sid===sid?info:null
        const team=active?.team
        const facade=()=>{
          const binding=ctx.sessions.binding(sid)
          return binding&&ctx.conversation.input.for(binding.ctx)
        }
        useEffect(()=>{
          let dead=false,timer
          const refresh=async()=>{
            const data=await read(sid).catch(()=>null)
            if(!dead&&data)update({...data,sid})
          }
          const display=e=>{if(e.detail.session===sid)show(e.detail)}
          refresh()
          timer=setTimeout(refresh,1700)
          changes.addEventListener('profiles',refresh)
          changes.addEventListener('open',display)
          return ()=>{dead=true;clearTimeout(timer);changes.removeEventListener('profiles',refresh);changes.removeEventListener('open',display)}
        },[sid])
        useEffect(()=>{
          if(!active?.speaker)return
          const host=root.current?.closest('[data-conversation-content]')
          if(!host||host.dataset.conversationSession!==sid)return
          return decorate(host,active.speaker,team?()=>show({session:sid,team,member:active.members.find(a=>a.id===active.speaker.id)}):null)
        },[active])
        useEffect(()=>{
          if(opened?.session===sid&&dialog.current&&!dialog.current.open)dialog.current.showModal()
        },[opened,sid,team])
        // Pasted mentions and Chinese punctuation bypass DSH's space picker.
        useEffect(()=>{
          if(!team||input.phase!=='plain'||input.occurrences?.length)return
          const draft=input.draft.trimStart()
          const member=addressed(draft,active.members)
          if(!member)return
          const end=member.name.length+1
          if(draft.length===end||active.members.some(a=>a.name!==member.name&&a.name.startsWith(draft.slice(1))))return
          facade()?.beginCommand(claim(sid,team,member),{start:input.draft.length-draft.length,end:input.draft.length-draft.length+end,draftRev:input.draftRev})
        },[active,input.draftRev,input.phase])
        if(!active?.speaker)return null
        const close=()=>show(null)
        const launch=fn=>id=>{close();return fn(id)}
        return h('div',{ref:root,className:'at-native-dock'},
          h('style',null,nativeStyle),face(active.speaker,25),active.speaker.name,
          active.speaker.isLeader&&h('small',null,'负责人'),
          team&&btn('团队群聊 · '+active.members.length,()=>show({session:sid,team})),
          team&&btn('@ 成员',()=>{
            const field=facade()
            if(field&&!input.draft&&input.phase==='plain'){field.setDraft('@');field.focus()}
            else show({session:sid,team,menu:true})
          }),
          team&&input.claim?.name?.startsWith('agentteams-')&&h('small',null,'发送到群聊 · '+input.claim.token),
          team&&opened?.session===sid&&opened.team===team&&h('dialog',{ref:dialog,className:'at-native-room','aria-label':active.name+'群聊',
            onCancel:e=>{e.preventDefault();close()},onClick:e=>{if(e.target===dialog.current)close()}},
            h(Panel,{close,initialRoom:team,initialMember:opened.member,initialMenu:opened.menu,
              open:launch(id=>ctx.uiWorkspace.openSession(id)),openWorkspace:launch(id=>ctx.uiWorkspace.openWorkspace(id))})))
      }
      ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({
        name:'conversation.input.dock',id:'local-agent-teams',order:-20,inject:sid=>({sid})
      },Dock))
    }
    return {
      inject:['slots','locale','layout','uiWorkspace'],
      apply(ctx){
        ctx.effect(()=>ctx.locale.register(ns,{zh:{title:'智能体与团队'},en:{title:'Agents and teams'}}),'teams.locale')
        const t=ctx.locale.bind(ns)
        ctx.inject(['inputTriggers','sessions','conversation'],installNative)
        ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:panel,order:4,locale:ns,label:()=>t('title')},Icon))
        ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:panel,locale:ns},()=>h(Panel,{open:id=>ctx.uiWorkspace.openSession(id),openWorkspace:id=>ctx.uiWorkspace.openWorkspace(id)})))
      }
    }
  }
})
