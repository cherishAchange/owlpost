// 只索引主动记录的检视。以来源版本分组，不把同题同答当成同一条消息。
const indexC=(()=>{
  const key=p=>JSON.stringify([p.url,p.id,p.hash]);
  const same=(a,b)=>key(a)===key(b);
  function rebuild(records){
    const byId=new Map();
    for(const row of records){
      if(!row.id || byId.has(row.id))throw Error('重复记录');
      if(!reviewC.conversation(row.from.url)||!reviewC.conversation(row.to.url))throw Error('无效地址');
      byId.set(row.id,row);
    }
    return records.map(row=>{
      let current=row;
      const seen=new Set([row.id]);
      while(current.parent!==null){
        const parent=byId.get(current.parent);
        if(!parent)throw Error('缺少父轮');
        if(seen.has(parent.id))throw Error('循环引用');
        if(!same(parent.to,current.from))throw Error('来源版本不符');
        seen.add(parent.id);
        current=parent;
      }
      return {...row,group:key(current.from),depth:seen.size,target:row.to,root:current.from};
    });
  }
  return {same,key,rebuild};
})();
