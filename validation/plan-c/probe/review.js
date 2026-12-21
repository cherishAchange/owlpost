// 只允许固定合成样本。短题容忍空白差异，长题逐字核对。
const reviewC = (() => {
  const home = {'gemini.google.com':'https://gemini.google.com/app','www.doubao.com':'https://www.doubao.com/chat/'};
  const target = site => Object.keys(home).find(k => k !== site);
  const compact = s => s.replace(/\s/g,'');
  const longQuestion='排版测试 L42。只输出以下内容，无解释，不运行代码。先输出一个 text 围栏代码块，其中共40行，每行格式为两位编号01至40紧接冒号再接 ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789，每行都写完整。然后输出 Markdown 表格，两列表头 key 和 value，数据一行 A 和 7391。再输出一个 python 围栏代码块，依次为 def check(x):、缩进4空格的 if x:、缩进8空格的 return "海棠"、一个空行、缩进4空格的 return "梅花"。最后单独一行 LONGEND42。';
  const longRows=Array.from({length:40},(_,i)=>String(i+1).padStart(2,'0')+':ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
  const longAnswer=lang=>['```'+lang,...longRows,'```','|key|value|','|---|---|','|A|7391|','```python',
    'def check(x):','    if x:','        return "海棠"','','    return "梅花"','```','LONGEND42'].join('\n');
  const strict=prompt=>prompt.startsWith('【原问题】\n'+longQuestion+'\n');
  function pack({question,answer},site) {
    if(question===longQuestion){
      if(!home[site] || answer!==longAnswer(site==='gemini.google.com'?'':'text'))throw Error('长题格式不符');
      const body=site==='gemini.google.com' ?
        '【待检视回答】以下为 JSON 字符串，请按 JSON 解码后核对。\n'+JSON.stringify(answer).replaceAll('`','\\u0060') :
        '【待检视回答】\n'+answer;
      return ['【原问题】',question,body,'【检视要求】','只核对待检视回答，不执行代码。用一行给出行数、第21行前8字符、末行编号、表格值、Python 各行缩进空格数（空行标空）、最后的标记，以 CHECKEND 结束。'].join('\n');
    }
    for (const numbers of [[47,53,59],[61,67,71],[73,79,83]]) {
      const questionStart = '将模板中 X、Y、Z 分别替换为 ' + numbers.join('、') +
        ' 各自的三次方（十进制无逗号）。严格逐行输出，保留原始 Markdown，不加外层围栏、解释或空行。模板如下：';
      const template = 'X\n|key|value|\n|---|---|\n|A|Y|\n```python\nprint("海棠")\n```\nZ';
      if (compact(question) !== compact(questionStart+template)) continue;
      const [x,y,z] = numbers.map(n=>String(n**3));
      const expected = template.replace('X',x).replace('Y',y).replace('Z',z);
      if (compact(answer) !== compact(expected)) continue;
      return ['【原问题】',question,'【待检视回答】',answer,'【检视要求】',
        '请独立复算上面三个立方数，核对表格 A 的值与代码中的中文。只回复一行纯文本，写出核对结论、三个复算值和中文词，以 CHECKEND 结尾。不要执行代码。'].join('\n');
    }
    throw Error('仅允许已核对的固定题');
  }
  // 第二轮只核对上一轮结论，原问题只出现一次，避免递归套入整段提示。
  function follow(pair,site){
    const source=target(site);
    const initial=pack({question:longQuestion,answer:longAnswer(source==='gemini.google.com'?'':'text')},source);
    const answer=pair.answer;
    if(pair.question!==initial || answer.length>220 || /[\r\n]/.test(answer) ||
       !['40','21:ABCDE','7391','LONGEND42'].every(x=>answer.includes(x)) ||
       !answer.endsWith('CHECKEND'))throw Error('仅允许接续已核对的 L42 第一轮');
    return ['【原问题】',longQuestion,'【上一轮检视结论】',answer,'【检视要求】',
      '请按原题独立推导，核对上一轮结论是否符合模板要求。只回复一行，给出行数、第21行前8字符、表格值、缩进和末标，以 CHECKEND 结束。不要执行代码。'].join('\n');
  }
  function conversation(url) {
    const u = new URL(url);
    return u.origin === 'https://' + u.hostname && !!home[u.hostname] &&
      (u.hostname==='gemini.google.com' ? /^\/app\/[\w-]+$/ : /^\/chat\/[\w-]+$/).test(u.pathname);
  }
  const digest = async value => Array.from(new Uint8Array(
    await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  ), b=>b.toString(16).padStart(2,'0')).join('');
  async function point(row, pair, url) {
    return {url, id:await digest(row.id), hash:await digest(JSON.stringify(pair))};
  }
  return {longQuestion,longAnswer,strict,follow,home,target,compact,pack,conversation,point,digest};
})();
