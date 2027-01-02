try {
window.__ModuleLoader__.load({
  id:'dsh-agent-teams-local',
  factory(require) {
    const React = require('react')
    const {createElement:h,useEffect,useState,useRef} = React
    const ns = 'local.agentteams', panel = 'local-agent-teams'
    const api = async (action,params={},signal) => {
      const resp = await fetch('/plugins/dsh-agent-teams-local/api',{method:'POST',
        headers:{'Content-Type':'application/json','X-Dsh-Teams':'1'},body:JSON.stringify({action,...params}),signal})
      const data = await resp.json().catch(() => ({}))
      if(!resp.ok||data.error)throw Object.assign(new Error(data.error||'无法连接团队服务（'+resp.status+'）'),{status:resp.status})
      return data
    }
    function downloadQa(name,text){
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));a.download=name
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    }
    // @part sessions/activity.js
    function Icon({size=18}) {
      return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round','aria-hidden':true},
        h('circle',{cx:9,cy:8,r:3.5}),h('path',{d:'M2 20v-1a6 6 0 0 1 6-5h2a6 6 0 0 1 6 5v1 M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 4 5'}))
    }
    const style = `
    // @part styles/management.css
    `
    // @part shared/model-portraits.mjs
    // @part shared/controls.js
    const progressStyle143=`
    // @part styles/session-progress.css
    `
    const workspaceStyle=`
    // @part styles/workspace.css
    `
    const attentionStyle=`
    // @part styles/automation.css
    `
    // @part manager/automation.js
    // @part manager/workspaces.js
    const channelStyle=`
    // @part styles/channels.css
    `
    // @part manager/channels.js
    // @part manager/agent-builder.js
    // @part manager/timings.mjs
    // @part manager/review.js
    // @part manager/panel.js
    // @part sessions/identity.js
    const nativeStyle=`
      // @part styles/rounds.css
      // @part styles/delivery.css
      // @part styles/worker-log.css
      // @part styles/followups.css
      // @part styles/contract.css
      // @part styles/inbox.css
      // @part styles/conversation.css
      // @part styles/task-card.css
      // @part styles/group-feed.css
      // @part styles/acceptance.css
      // @part styles/knowledge.css
      // @part styles/workflow.css
      // @part styles/call-tree.css
      // @part styles/timeline.css
      // @part styles/native.css
      // @part styles/composer.css
      // @part styles/layout.css
      // @part styles/team-pane.css
      // @part styles/settings-center.css
      // @part styles/external-workflows.css
      // @part styles/main-delivery.css
      // @part styles/task-window.css
      // @part styles/decision-controls.css
      // @part styles/answers.css
    `
    const changes=new EventTarget()
    let repositoryUi
    const sourceTitle56={session:'会话指定',workspace:'工作区默认',git:'工作区 Git',none:'未绑定'}
    const repositoryStyle=`
      // @part styles/repository.css
    `
    // @part projects/repository-editor.js
    // @part sessions/workspace-picker.js
    // @part shared/host.js
    // @part shared/decision-controls.js
    // @part media/image-input.js
    const inlineCSS=`
      // @part styles/pictures.css
    `
    // @part media/clipboard.js
    // @part media/pictures.js
    function installNative(ctx,enterNative,state){
      // Keep host slot failures local. Only advertise the panel after both
      // its tab and renderer register. Until then use the inline team pane.
      // @part sessions/room-store.js
      // @part composer/references.js
      // @part composer/target.js
      // @part composer/mention.js
      // @part sessions/navigation.js
      // @part workflow/message-links.js
      // @part chat/message-menu.js
      // @part chat/round-index.mjs
      // @part chat/reading.js
      // @part delivery/attachments.js
      // @part delivery/file-index.mjs
      // @part delivery/center.js
      // @part delivery/preview.js
      // @part acceptance/documents.js
      // @part delivery/file-menu.js
      // @part chat/summary.js
      // @part chat/delegation.js
      // @part chat/stage-results.js
      // @part chat/task-card.js
      // @part chat/group-feed.js
      // @part tasks/deadlines.js
      // @part tasks/alerts.js
      // @part delivery/acceptance.js
      // @part chat/change-receipt.js
      // @part chat/message-actions.js
      // @part media/native-copy.js
      // @part composer/mention-card.js
      // @part composer/member-picker.js
      // @part composer/task-bar.js
      // @part chat/receipts.js
      // @part chat/jump.js
      // @part chat/message-visibility.js
      // @part chat/display-mode.js
      // @part composer/target-picker.js
      // @part composer/main-delivery.js
      // @part chat/followups.js
      // @part chat/contract.js
      // @part chat/unread.js
      // @part chat/requirements.js
      // @part chat/rows.js
      // @part chat/leader-progress.js
      // @part composer/evidence-images.js
      // @part composer/recovery.js
      // @part composer/continue-plan.mjs
      // @part composer/member-approval.js
      // @part composer/approvals.js
      // @part composer/dock.js
      // @part tasks/controls.js
      // @part tasks/overview.js
      // @part projects/review.js
      // @part tasks/history.js
      // @part tasks/stage-controls.js
      // @part tasks/window.js
      // @part knowledge/library.js
      // @part workflow/layout.js
      // @part workflow/timing.mjs
      // @part workflow/timeline.js
      // @part workflow/graph.js
      // @part workflow/rounds.js
      // @part workflow/plan.js
      // @part panel/sections.js
      // @part workflow/dispatch.js
      // @part workflow/call-tree.js
      // @part panel/display-mode.js
      // @part panel/inbox-model.mjs
      // @part panel/leader-inbox.js
      // @part panel/settings-center.js
      // @part panel/external-workflows.js
      // @part panel/workspace.js
      // @part projects/repository.js
      // @part projects/resources.js
      // @part projects/metrics.mjs
      // @part acceptance/references.js
      // @part panel/usage.js
      // @part panel/team.js
      ctx.inject(['commandUi'],child=>child.effect(()=>child.commandUi?.register?.({
        name:'team-plan',label:()=>'制定计划',description:()=>'为新任务拟定分工草案，确认后再启动',
        available:({sessionId})=>!!planRoom144(sessionId),
        ui:{kind:'action',run({sessionId:sid}){
          const data=planRoom144(sid)
          if(data)requestAction143(sid,data,{create:true})
        }}
      }),'teams.plan'))
      ctx.inject(['uiSession'],child=>child.effect(()=>{
        pendingActions55=child.uiSession?.pendingInteractions
        fire('teamPendingSource144')
        return ()=>{pendingActions55=undefined;fire('teamPendingSource144')}
      },'teams.leaderApproval'))
      ctx.inject(['fileActions'],child=>child.effect(()=>{
        fileActions=child.fileActions
        return ()=>{fileActions=undefined}
      },'teams.fileActions'))
      ctx.inject(['remote.desktopFiles'],child=>child.effect(()=>{
        desktopFiles=child.remote.desktopFiles
        return ()=>{desktopFiles=undefined}
      },'teams.desktopFiles'))
      ctx.inject(['contextMenus'],child=>child.effect(()=>{
        const menus=child.contextMenus
        if(!menus?.register||!menus.open)return
        const off=menus.register({id:deliveryId,target:deliveryKind,order:10,
          observe:value=>deliveryTargets.has(value)?[deliveryTargets.get(value)]:[],
          resolve:value=>deliveryTargets.get(value)?.getSnapshot()||[]})
        deliveryMenus=menus
        return ()=>{deliveryMenus=undefined;off()}
      },'teams.deliveryMenu'))
      ctx.inject(['sidebarRightTabs','sidebarRight'],child=>{
        const service=child.sidebarRight
        if(!service?.mounted?.getSnapshot||typeof service.openTab!=='function'||typeof child.sidebarRightTabs?.register!=='function'){
          parts.tab=false
          return
        }
        child.effect(()=>{
          try{
            const off=child.sidebarRightTabs.register({id:sideId,kind:sideKind,title:()=>'团队面板'})
            right=service;parts.tab=true
            return ()=>{if(right===service)right=null;delete parts.tab;off?.()}
          }catch{parts.tab=false}
        },'teams.rightTab')
        child.effect(()=>{
          try{
            const off=child.sidebarRightTabs.register({id:deliveryId,kind:deliveryKind,title:()=>'交付文件'})
            parts.delivery=true
            return ()=>{delete parts.delivery;off?.()}
          }
          catch{parts.delivery=false}
        },'teams.deliveryTab')
        hostSlot(child,'filePane',{
          name:'sidebar.right.pane.tab',key:deliveryId,inject:sid=>({sid})
        },DeliveryTab)
        hostSlot(child,'fileTitle',{
          name:'sidebar.right.pane.tab.title',key:deliveryId
        },()=>h(React.Fragment,null,h(Icon,{size:15}),' 交付文件'))
        function TeamTab({sid,useTabInfo}){
          const {tab}=useTabInfo()
          return h(TeamPane,{sid,key:sid,options:tab.navigation?.params,nav:tab.navigation?.revision,
            hide:()=>{if(service.mounted.getSnapshot()===sid)service.hide(tab.id)}})
        }
        hostSlot(child,'pane',{
          name:'sidebar.right.pane.tab',key:sideId,inject:sid=>({sid})
        },TeamTab)
        hostSlot(child,'paneTitle',{
          name:'sidebar.right.pane.tab.title',key:sideId
        },()=>h(React.Fragment,null,h(Icon,{size:15}),' 团队面板'))
      })
    }
    return {
      inject:['slots','locale'],
      apply(ctx){
        // The manager must stay available even while DSH is composing the
        // workspace, or if an optional conversation integration fails.
        const key=Symbol.for('dsh.agent-teams-local.ui')
        if(window[key])return
        const state={version:'0.144.42',sidebar:false,settings:false,workspace:false,native:'waiting',pictures:'waiting',manager:false,parts:{}}
        ctx.effect(()=>{
          window[key]=state
          return ()=>{if(window[key]===state)delete window[key]}
        },'teams.ui-owner')
        const warn=(area,error)=>console.warn('[AgentTeams] '+area+' 加载失败',error)
        ctx.effect(()=>{
          let channel
          try{
            if(!window.BroadcastChannel)return
            channel=new window.BroadcastChannel('dsh-agent-teams-local:ui-check')
            channel.onmessage=({data})=>{if(data==='check')channel.postMessage({...state})}
          }catch{channel?.close();return}
          return ()=>channel.close()
        },'teams.ui-check')
        ctx.effect(()=>{
          try{return ctx.locale.register(ns,{zh:{title:'智能体与团队'},en:{title:'Agents and teams'}})}
          catch(error){warn('locale',error)}
        },'teams.locale')
        let t
        try{t=ctx.locale.bind(ns)}catch(error){warn('locale',error)}
        let navigation
        const workspace=()=>{
          if(!navigation)throw Error('DSH 工作区尚未就绪，请检查版本和工作区组件。')
          return navigation
        }
        const inflight=new Map()
        const enterNative=async(id,guard=()=>true)=>{
          const ui=workspace()
          let request=inflight.get(id)
          if(!request){
            request=api('openTeam',{id}).finally(()=>inflight.delete(id))
            inflight.set(id,request)
          }
          const {sessionId}=await request
          if(!sessionId)throw Error('没有找到这个团队的原生会话。')
          if(guard()){
            changes.dispatchEvent(new CustomEvent('entered',{detail:{session:sessionId}}))
            return ui.openSession(sessionId)
          }
        }
        // A slot may be injected later. Contain both synchronous and deferred failures.
        const register=(key,options,component)=>{
          if(state[key])return
          try{
            ctx.slots.inject(options.name,()=>{
              if(state[key])return
              try{
                const off=ctx.slots.register(options,component)
                state[key]=true
                return ()=>{state[key]=false;off?.()}
              }catch(error){warn(key,error)}
            })
          }catch(error){warn(key,error)}
        }
        installTeamRoutes(register,enterNative,workspace)
        register('rowStatus',{name:'sidebar.session.row.trailing',id:'local-team-status',order:10},TeamStatusBadge)
        register('rowDetails',{name:'sidebar.session.row.hover',id:'local-team-details',order:10},TeamStatusHover)
        register('followIcon',{name:'contextMenu.icon',key:'local-team-follow'},FollowIcon143)
        try{registerFollow143(ctx)}catch(error){warn('follow',error)}
        try{ctx.effect(blankRows56,'teams.blank-rows')}catch(error){warn('blankRows',error)}
        register('sidebar',{name:'sidebar.panellist',id:panel,order:4,locale:ns,label:()=>t?.('title')||'智能体与团队'},Icon)
        register('settings',{name:'settings.section',id:'message-channels',order:7.1,label:'消息渠道'},ChannelSessions)
        register('settingsIcon',{name:'settings.section.icon',id:'message-channels'},ChannelIcon)
        try{
          ctx.inject(['uiWorkspace'],child=>{
            child.effect(()=>{
              navigation=child.uiWorkspace
              repositoryUi=navigation
              state.workspace=true
              return ()=>{if(repositoryUi===navigation)repositoryUi=undefined;navigation=undefined;state.workspace=false}
            },'teams.navigation')
          })
        }catch(error){warn('workspace',error)}
        const attach=(part,needs,install)=>{
          try{
            ctx.inject(needs,child=>{
              try{
                install(child)
                child.effect(()=>{
                  state[part]='ready'
                  return ()=>{state[part]='waiting'}
                },'teams.'+part+'.ready')
              }catch(error){
                // Let the child scope dispose any partial registrations.
                state[part]='error'
                throw error
              }
            })
          }catch(error){
            state[part]='error'
            warn(part,error)
          }
        }
        attach('native',['uiWorkspace','layout','inputTriggers','sessions','conversation','remote','remote.commands','uiConversation'],child=>installNative(child,enterNative,state))
        attach('pictures',['uiConversation','conversation','sessions','inputTriggers','remote','remote.commands'],installPictures)
        attach('picker',['uiWorkspace','workspaces','sessions','conversation','remote','remote.agentPresets'],
          child=>child.effect(()=>linkTeamPicker(child),'teams.picker'))
      }
    }
  }
})
}catch(error){
  if(!String(error?.message).includes('duplicate factory registration for "dsh-agent-teams-local"'))throw error
  console.warn('[AgentTeams] 已跳过重复的前端模块，请检查 Web 插件配置。')
}
