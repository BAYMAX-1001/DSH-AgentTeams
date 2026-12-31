// 每份文件独立经历读取、核验两步。失败时不发起该文件的下一步。
phase('逐份处理')
return await pipeline(args.files,
  async file=>await agent(file.read,{label:'读取 '+file.name})==='ok',
  async (ready,file)=>({
    file:file.name,
    verified:ready&&await agent(file.verify,{label:'复核 '+file.name})==='ok'
  })
)
