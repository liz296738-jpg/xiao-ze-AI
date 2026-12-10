// Parse math before Markdown escapes and emphasis can change TeX commands.
export function installMath(md, katex) {
  const pairs = [['$$','$$',true],['\\[','\\]',true],['\\(','\\)',false],['$','$',false]];
  const escaped = (text,pos) => {
    let n=0;
    while(pos>0 && text[--pos]==='\\') n++;
    return n%2===1;
  };
  function findEnd(text, start, delimiter, max, isDollar) {
    for(let i=start;i<max;i++){
      if(!text.startsWith(delimiter,i)||escaped(text,i)) continue;
      if(isDollar && (/\s/.test(text[i-1]||'') || /[0-9$]/.test(text[i+1]||''))) continue;
      return i;
    }
    return -1;
  }
  md.inline.ruler.before('escape','xz_math_inline',(state,silent)=>{
    const pos=state.pos;
    const pair=pairs.find(([open])=>state.src.startsWith(open,pos));
    if(!pair) return false;
    const [open,close,display]=pair;
    const start=pos+open.length;
    if(open==='$' && (!state.src[start] || /\s/.test(state.src[start]))) return false;
    const end=findEnd(state.src,start,close,state.posMax,open==='$');
    if(end<0||end===start) return false;
    const tex=state.src.slice(start,end);
    if(!tex.trim()||(!display&&tex.includes('\n'))||tex.length>12000) return false;
    if(!silent){
      const token=state.push(display?'xz_math_display':'xz_math_inline','',0);
      token.content=tex;
    }
    state.pos=end+close.length;
    return true;
  });
  md.block.ruler.before('paragraph','xz_math_block',(state,startLine,endLine,silent)=>{
    if(state.sCount[startLine]-state.blkIndent>=4) return false;
    const line=n=>state.src.slice(state.bMarks[n]+state.tShift[n],state.eMarks[n]);
    const first=line(startLine);
    const pair=pairs.slice(0,2).find(([open])=>first.startsWith(open));
    if(!pair) return false;
    const [open,close]=pair;
    let tex=first.slice(open.length);
    let n=startLine;
    // Require a standalone closing delimiter at the end of its line.
    for(;n<endLine;n++){
      if(n!==startLine){
        if(state.sCount[n]<state.blkIndent&&line(n).trim())return false;
        tex+='\n'+line(n);
      }
      const end=tex.trimEnd().length-close.length;
      if(end>=0&&tex.startsWith(close,end)&&!escaped(tex,end)){
        const content=tex.slice(0,end).trim();
        if(!content||content.length>12000)return false;
        if(silent)return true;
        const token=state.push('xz_math_block','',0);
        token.block=true;token.content=content;token.map=[startLine,n+1];
        state.line=n+1;
        return true;
      }
      if(tex.length>12000)return false;
    }
    return false;
  },{alt:['paragraph','reference','blockquote','list']});
  function renderMath(tex,display) {
    try {
      return katex.renderToString(tex,{
        displayMode:display,throwOnError:true,trust:false,strict:'ignore',
        maxExpand:500,maxSize:20,output:'htmlAndMathml',macros:{}
      });
    } catch {
      return '<span class="math-error" title="此公式存在语法错误，已保留原文">'+md.utils.escapeHtml(tex)+'</span>';
    }
  }
  md.renderer.rules.xz_math_inline=(tokens,i)=>'<span class="math-inline">'+renderMath(tokens[i].content,false)+'</span>';
  md.renderer.rules.xz_math_display=(tokens,i)=>'<span class="math-display">'+renderMath(tokens[i].content,true)+'</span>';
  md.renderer.rules.xz_math_block=(tokens,i)=>'<div class="math-display">'+renderMath(tokens[i].content,true)+'</div>\n';
}
